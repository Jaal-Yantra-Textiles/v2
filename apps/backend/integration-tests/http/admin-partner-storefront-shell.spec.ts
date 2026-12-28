import FormData from "form-data"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { makeShellPartner, shellVersionRows } from "../helpers/shell-partner"

/**
 * Staff restyle a partner's store through the shell (#3033): read it, save a
 * draft (author admin), switch it to the shell drawing, publish with a reason,
 * read the history and undo. Same core as the partner's own routes.
 */
jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Admin partner store shell", () => {
    let admin: { headers: Record<string, string> }
    let p: Awaited<ReturnType<typeof makeShellPartner>>
    const base = () => `/admin/partners/${p.partnerId}/storefront/shell`
    const publicTheme = async () => (await api.get(`/web/website/${p.domain}`)).data.theme

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      p = await makeShellPartner(api, getContainer(), { colors: { primary: "#5b3462" }, hero: { title: "Old title" } })
    })

    it("reads the store, the catalogue and the styles without writing", async () => {
      const shell = await api.get(base(), admin)
      expect(shell.status).toBe(200)
      expect(shell.data).toMatchObject({
        partner: { id: p.partnerId },
        website: { id: p.websiteId, domain: p.domain },
        latest_version: 1,
        published_version: 1,
        drawing: "classic",
        draft: null,
        stored: false,
      })
      const catalogue = await api.get(`${base()}/catalogue?elements=hero`, admin)
      expect(catalogue.data.catalogue).toBeTruthy()
      const styles = await api.get(`${base()}/styles`, admin)
      expect(Object.keys(styles.data.styles.operations).sort()).toEqual(["set_drawing", "set_style"])
      expect(await shellVersionRows(getContainer(), p.websiteId)).toHaveLength(0)
    })

    it("saves a draft as admin, publishes it with a reason, then undoes it", async () => {
      const saved = await api.post(
        `${base()}/ops`,
        {
          based_on: 1,
          note: "warm palette, shell drawing",
          ops: [
            { op: "update_settings", id: "hero", set: { title: "Future is woven by hand" } },
            { op: "set_style", set: { "palette.background": "#f7f4ef", "palette.text": "#1f1a1c", "header.sticky": true } },
            { op: "set_drawing", drawing: "shell" },
          ],
        },
        admin
      )
      expect(saved.status).toBe(200)
      expect(saved.data).toMatchObject({ saved: true, latest_version: 2, published_version: 1 })

      const rows = await shellVersionRows(getContainer(), p.websiteId)
      expect(rows.map((r: any) => [r.version, r.status, r.author])).toEqual([
        [1, "published", "admin"],
        [2, "draft", "admin"],
      ])
      // A draft never reaches the shop.
      expect((await publicTheme()).hero.title).toBe("Old title")

      const published = await api.post(`${base()}/publish`, { version: 2, reason: "founder asked to restyle" }, admin)
      expect(published.status).toBe(200)
      expect(published.data.published_version).toBe(2)
      const theme = await publicTheme()
      expect(theme.hero.title).toBe("Future is woven by hand")
      expect(theme.shell.styles).toMatchObject({ drawing: "shell", values: { header: { sticky: true } } })
      expect((await api.get(base(), admin)).data.drawing).toBe("shell")

      const versions = await api.get(`${base()}/versions`, admin)
      expect(versions.data.count).toBe(2)
      expect(versions.data.published_version).toBe(2)
      const one = await api.get(`${base()}/versions/1`, admin)
      expect(one.data.version.version).toBe(1)

      const restored = await api.post(`${base()}/versions/1/restore`, { based_on: 2 }, admin)
      expect(restored.status).toBe(200)
      expect(restored.data).toMatchObject({ saved: true, latest_version: 3, published_version: 2 })
      const last = (await shellVersionRows(getContainer(), p.websiteId)).pop()
      expect([last.version, last.author, last.status]).toEqual([3, "admin", "draft"])
      // Undo is a draft: the shop keeps version 2 until published.
      expect((await publicTheme()).hero.title).toBe("Future is woven by hand")
    })

    describe("store media", () => {
      const upload = (files: Array<{ name: string; type: string; body?: string }>, headers = admin) => {
        const form = new FormData()
        for (const f of files) form.append("files", Buffer.from(f.body ?? "picture bytes", "utf-8"), { filename: f.name, contentType: f.type })
        return api
          .post(`${base()}/media`, form, { ...headers, headers: { ...headers.headers, ...form.getHeaders() } })
          .catch((e: any) => e.response)
      }
      const heroPicture = (url: string, headers = admin) =>
        api
          .post(`${base()}/ops`, { based_on: 1, ops: [{ op: "update_settings", id: "hero", set: { background_image_url: url } }] }, headers)
          .catch((e: any) => e.response)

      it("staff add a picture to the partner's store media, and only then may the store use it", async () => {
        const before = await heroPicture("https://example.com/not-in-this-store.jpg")
        expect(before.status).toBe(422)
        expect(before.data.errors.map((e: any) => e.code)).toEqual(["unknown_media"])

        const res = await upload([{ name: "home-banner.jpg", type: "image/jpeg" }])
        expect(res.status).toBe(201)
        expect(res.data.media).toHaveLength(1)
        const url = res.data.media[0].url as string
        expect(url).toBeTruthy()
        expect(res.data.media[0].source).toBe("library")

        // listed for staff and for the partner themselves
        const listed = await api.get(`${base()}/media?source=library`, admin)
        expect(listed.data.media.map((m: any) => m.url)).toContain(url)
        const theirs = await api.get("/partners/storefront/shell/media?source=library", { headers: p.partnerHeaders })
        expect(theirs.data.media.map((m: any) => m.url)).toContain(url)

        const saved = await heroPicture(url)
        expect(saved.status).toBe(200)
      })

      it("a picture added for one partner is not usable in another partner's store", async () => {
        const res = await upload([{ name: "mine.png", type: "image/png" }])
        const url = res.data.media[0].url as string
        const other = await makeShellPartner(api, getContainer(), { hero: { title: "Other" } })
        const listed = await api.get(`/admin/partners/${other.partnerId}/storefront/shell/media`, admin)
        expect(listed.data.media.map((m: any) => m.url)).not.toContain(url)
        const used = await api
          .post(`/admin/partners/${other.partnerId}/storefront/shell/ops`, { based_on: 1, ops: [{ op: "update_settings", id: "hero", set: { background_image_url: url } }] }, admin)
          .catch((e: any) => e.response)
        expect(used.status).toBe(422)
      })

      it("refuses what is not a web image, an empty upload, and stores nothing", async () => {
        const svg = await upload([{ name: "ok.jpg", type: "image/jpeg" }, { name: "logo.svg", type: "image/svg+xml", body: "<svg onload=alert(1)>" }])
        expect(svg.status).toBe(400)
        expect(svg.data.message).toMatch(/logo\.svg/)
        const html = await upload([{ name: "page.jpg", type: "text/html" }])
        expect(html.status).toBe(400)
        // a request with no file in it at all
        const none = await api.post(`${base()}/media`, {}, admin).catch((e: any) => e.response)
        expect(none.status).toBe(400)
        expect(none.data.message).toMatch(/No files/)
        const listed = await api.get(`${base()}/media?source=library`, admin)
        expect(listed.data.media).toHaveLength(0)
      })

      it("is staff only, and 404s on a partner that does not exist", async () => {
        const asPartner = await upload([{ name: "a.jpg", type: "image/jpeg" }], { headers: p.partnerHeaders } as any)
        expect(asPartner.status).toBe(401)
        const anon = await api.get(`${base()}/media`).catch((e: any) => e.response)
        expect(anon.status).toBe(401)
        const form = new FormData()
        form.append("files", Buffer.from("x"), { filename: "a.jpg", contentType: "image/jpeg" })
        const ghost = await api
          .post("/admin/partners/partner_does_not_exist/storefront/shell/media", form, { ...admin, headers: { ...admin.headers, ...form.getHeaders() } })
          .catch((e: any) => e.response)
        expect(ghost.status).toBe(404)
      })

      it("import from an address: https only, never an internal host, and nothing is stored on refusal", async () => {
        const bad = [
          { url: "http://example.com/a.jpg" },
          { url: "https://169.254.169.254/latest/meta-data/x.jpg" },
          { url: "https://127.0.0.1/a.jpg" },
          { url: "https://10.0.0.5/a.jpg" },
          { url: "https://[::1]/a.jpg" },
          { url: "https://user:pass@example.com/a.jpg" },
          { url: "file:///etc/passwd" },
          { url: "not a url" },
          {},
          { url: "https://example.com/a.jpg", folder: "x" },
        ]
        for (const body of bad) {
          const res = await api.post(`${base()}/media/import`, body, admin).catch((e: any) => e.response)
          expect([400, 422]).toContain(res.status)
        }
        const asPartner = await api
          .post(`${base()}/media/import`, { url: "https://example.com/a.jpg" }, { headers: p.partnerHeaders })
          .catch((e: any) => e.response)
        expect(asPartner.status).toBe(401)
        const listed = await api.get(`${base()}/media?source=library`, admin)
        expect(listed.data.media).toHaveLength(0)
      })
    })
  })
})
