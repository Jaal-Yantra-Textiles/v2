/**
 * Partner-sent addresses must be files in our own storage (#3131 follow-up).
 *
 * #3136 closed this on POST /partners/media. These partner writes still took
 * any string, and each one is later opened or rendered by someone else:
 *   - POST /partners/designs/:id/media/attach        (the design's images)
 *   - POST /partners/production-runs/:id/media/attach (mirrored onto the design)
 *   - PUT  /partners/storefront/website/theme         (the store's images)
 *   - POST /partners/payment-submissions  documents   (staff open them to pay)
 *   - POST /partners/inventory-orders/:id/submit-payment attachments
 *
 * A NEW address must be under our storage. One already saved on the record is
 * kept, so re-sending or picking a staff-added image as thumbnail still works,
 * and an old theme with an outside image still saves. A theme image may also
 * be a path on the store's own site ("/favicon.ico").
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/partner-url-own-storage.spec.ts
 */
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"

jest.setTimeout(180_000)

// Our storage in this suite: the upload routes would return addresses here.
process.env.PARTNER_MEDIA_URL_BASES = "https://cdn.test/partners/"

const PASSWORD = "supersecret"
const ok = { validateStatus: () => true }
const GOOD = "https://cdn.test/partners/shot.jpg"

/** Addresses that must never be stored. */
const BAD = [
  "javascript:alert(1)",
  "data:image/png;base64,AAAA",
  "/etc/passwd",
  "uploads/2025/09/19/file.jpg",
  "https://evil.test/partners/shot.jpg",
  "https://cdn.test.evil.test/partners/shot.jpg",
  "http://cdn.test/partners/shot.jpg",
  "https://cdn.test@evil.test/partners/shot.jpg",
]

async function createPartner(api: any, label: string) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `purl-${label}-${unique}@jyt.test`
  await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
  let login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  const res = await api.post(
    "/partners",
    {
      name: `PUrl ${label} ${unique}`,
      handle: `purl-${label}-${unique}`,
      admin: { email, first_name: "Test", last_name: "Partner" },
    },
    { headers: { Authorization: `Bearer ${login.data.token}` } }
  )
  expect(res.status).toBe(200)
  login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  return { id: res.data.partner.id as string, headers: { Authorization: `Bearer ${login.data.token}` } }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("partner addresses must be in our storage", () => {
    let P: { id: string; headers: Record<string, string> }

    beforeEach(async () => {
      P = await createPartner(api, "p")
    })

    it("design media attach: refuses outside addresses, takes ours, keeps one already on the design", async () => {
      const h = { headers: P.headers, ...ok }
      const created = await api.post("/partners/designs", { name: "Url design", design_type: "Original" }, h)
      expect(created.status).toBeLessThan(300)
      const designId = created.data.design.id
      const designs = getContainer().resolve(DESIGN_MODULE) as any

      for (const url of BAD) {
        const res = await api.post(`/partners/designs/${designId}/media/attach`, { media_files: [{ url }] }, h)
        expect({ url, status: res.status }).toEqual({ url, status: 400 })
      }
      // A thumbnail smuggled through metadata is refused too.
      const meta = await api.post(
        `/partners/designs/${designId}/media/attach`,
        { media_files: [{ url: GOOD }], metadata: { thumbnail: "javascript:alert(1)" } },
        h
      )
      expect(meta.status).toBe(400)
      let row = await designs.retrieveDesign(designId)
      expect(row.media_files ?? []).toEqual([])

      // Ours is taken.
      const good = await api.post(`/partners/designs/${designId}/media/attach`, { media_files: [{ url: GOOD }] }, h)
      expect(good.status).toBe(200)

      // Staff put an outside image on the design; the partner may re-send it as thumbnail.
      const staffUrl = "https://images.staff.test/reference.jpg"
      row = await designs.retrieveDesign(designId)
      await designs.updateDesigns({ id: designId, media_files: [...(row.media_files ?? []), { url: staffUrl }] })
      const thumb = await api.post(
        `/partners/designs/${designId}/media/attach`,
        { media_files: [{ url: staffUrl, isThumbnail: true }] },
        h
      )
      expect(thumb.status).toBe(200)
      row = await designs.retrieveDesign(designId)
      const urls = (row.media_files ?? []).map((m: any) => m.url)
      expect(urls).toEqual(expect.arrayContaining([GOOD, staffUrl]))
      expect(urls.some((u: string) => BAD.includes(u))).toBe(false)
    })

    it("run media attach: refuses outside addresses, takes ours", async () => {
      const h = { headers: P.headers, ...ok }
      const designs = getContainer().resolve(DESIGN_MODULE) as any
      const runs = getContainer().resolve(PRODUCTION_RUNS_MODULE) as any
      const design = await designs.createDesigns({ name: `Run url ${Date.now()}`, description: "url test", status: "In_Development" })
      const run = await runs.createProductionRuns({
        design_id: design.id,
        partner_id: P.id,
        status: "in_progress",
        run_type: "production",
        quantity: 3,
        snapshot: {},
        captured_at: new Date(),
      })

      for (const url of BAD) {
        const res = await api.post(`/partners/production-runs/${run.id}/media/attach`, { media_files: [{ url }] }, h)
        expect({ url, status: res.status }).toEqual({ url, status: 400 })
      }
      expect((await designs.retrieveDesign(design.id)).media_files ?? []).toEqual([])

      const good = await api.post(`/partners/production-runs/${run.id}/media/attach`, { media_files: [{ url: GOOD }] }, h)
      expect(good.status).toBe(200)
      expect(((await designs.retrieveDesign(design.id)).media_files ?? []).map((m: any) => m.url)).toEqual([GOOD])
    })

    it("theme: refuses outside image addresses, takes ours and own-site paths, keeps an image already saved", async () => {
      const container = getContainer()
      const unique = Date.now()
      const domain = `purl-${unique}.test.com`
      const website = await (container.resolve("websites") as any).createWebsites({
        domain,
        name: `PUrl site ${unique}`,
        // An old theme with an outside image, saved before this rule.
        theme: { branding: { logo_url: "https://old-host.test/logo.png" } },
      })
      await (container.resolve("partner") as any).updatePartners({
        selector: { id: P.id },
        data: { storefront_domain: domain, website_id: website.id },
      })
      const put = (body: any) => api.put("/partners/storefront/website/theme", body, { headers: P.headers, ...ok })

      for (const url of [...BAD.filter((u) => !u.startsWith("/")), "//evil.test/x.jpg"]) {
        const res = await put({ hero: { background_image_url: url } })
        expect({ url, status: res.status }).toEqual({ url, status: 400 })
      }
      // Nested in a section card, too.
      const nested = await put({ home_sections: { lookbook: { items: [{ image_url: "https://evil.test/a.jpg" }] } } })
      expect(nested.status).toBe(400)

      const good = await put({
        branding: { logo_url: "https://old-host.test/logo.png", favicon_url: "/favicon.ico" },
        hero: { background_image_url: GOOD },
        home_sections: { lookbook: { items: [{ image_url: GOOD }, { image_url: "" }] } },
      })
      expect(good.status).toBe(200)
      const theme = (await api.get("/partners/storefront/website/theme", { headers: P.headers })).data.theme
      expect(theme.hero.background_image_url).toBe(GOOD)
      expect(theme.branding.logo_url).toBe("https://old-host.test/logo.png")
      expect(theme.branding.favicon_url).toBe("/favicon.ico")
    })

    it("payment documents and receipts: refuses outside addresses", async () => {
      const h = { headers: P.headers, ...ok }

      for (const url of BAD) {
        const res = await api.post("/partners/payment-submissions", { design_ids: ["d_x"], documents: [{ url }] }, h)
        expect({ url, status: res.status }).toEqual({ url, status: 400 })
        expect(JSON.stringify(res.data)).toMatch(/our storage/)
      }
      // Ours gets past the address check (it then fails on the made-up design, not the url).
      const good = await api.post("/partners/payment-submissions", { design_ids: ["d_x"], documents: [{ url: GOOD }] }, h)
      expect(JSON.stringify(good.data)).not.toMatch(/our storage/)

      for (const url of BAD) {
        const res = await api.post(
          "/partners/inventory-orders/inv_x/submit-payment",
          { amount: 100, attachments: [{ file_id: "f1", url }] },
          h
        )
        expect({ url, status: res.status }).toEqual({ url, status: 400 })
        expect(JSON.stringify(res.data)).toMatch(/our storage/)
      }
      const goodReceipt = await api.post(
        "/partners/inventory-orders/inv_x/submit-payment",
        { amount: 100, attachments: [{ file_id: "f1", url: GOOD }] },
        h
      )
      expect(JSON.stringify(goodReceipt.data)).not.toMatch(/our storage/)
    })
  })
})
