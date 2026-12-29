/**
 * Where a library file is used, and deleting it (#3116) — through the real
 * routes. A photo reaches a page in ways the library does not record: the
 * older per-design photo route, a product form, the store's theme and pages.
 * None of those may be deleted from the library in silence, and none of
 * another partner's may be named or get in the way.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/partner-media-uses.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { makeShellPartner } from "../helpers/shell-partner"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { MEDIA_MODULE } from "../../src/modules/media"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { WEBSITE_MODULE } from "../../src/modules/website"

jest.setTimeout(180_000)
process.env.PARTNER_MEDIA_URL_BASES = "https://cdn.test/partners/"

const ok = { validateStatus: () => true }
const urlOf = (name: string) => `https://cdn.test/partners/${name}`

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("where a library file is used", () => {
    type P = Awaited<ReturnType<typeof makeShellPartner>>
    let A: P
    let B: P

    beforeEach(async () => {
      A = await makeShellPartner(api, getContainer(), { hero: { title: "Shop A" } })
      B = await makeShellPartner(api, getContainer(), { hero: { title: "Shop B" } })
    })

    const as = (p: P) => ({ headers: p.partnerHeaders, ...ok })
    const file = async (p: P, name: string) => {
      const r = await api.post(
        "/partners/media",
        { url: urlOf(name), name, mime_type: "image/jpeg", size: 1234 },
        as(p)
      )
      expect(r.status).toBe(201)
      return r.data.media_file.id as string
    }
    const uses = async (p: P, id: string) => {
      const r = await api.get(`/partners/media/${id}`, as(p))
      expect(r.status).toBe(200)
      return r.data.uses.map((u: any) => [u.type, u.name, u.attached])
    }
    const del = (p: P, id: string, query = "") => api.delete(`/partners/media/${id}${query}`, as(p))
    const newDesign = async (p: P, name: string) =>
      (await api.post("/partners/designs", { name, design_type: "Original" }, as(p))).data.design.id as string

    it("a photo put on a design by the older route is found, and deleting it takes a clear yes", async () => {
      const id = await file(A, "stole.jpg")
      expect(await uses(A, id)).toEqual([])
      const designId = await newDesign(A, "Indigo stole")
      const old = await api.post(
        `/partners/designs/${designId}/media/attach`,
        { media_files: [{ url: urlOf("stole.jpg"), isThumbnail: true }] },
        as(A)
      )
      expect(old.status).toBe(200)

      expect(await uses(A, id)).toEqual([["design", "Indigo stole", false]])
      const refused = await del(A, id)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toContain('design "Indigo stole"')
      expect((await del(A, id, "?even_if_used=1")).status).toBe(400)
      expect((await api.get(`/partners/media/${id}`, as(A))).status).toBe(200)

      expect((await del(A, id, "?even_if_used=true")).status).toBe(200)
      expect((await api.get(`/partners/media/${id}`, as(A))).status).toBe(404)
      // The design keeps its photo.
      const design = await (getContainer().resolve(DESIGN_MODULE) as any).retrieveDesign(designId)
      expect((design.media_files ?? []).map((m: any) => m.url)).toContain(urlOf("stole.jpg"))
    })

    it("a file attached from the library is still never deleted, whatever is sent", async () => {
      const id = await file(A, "lib.jpg")
      const designId = await newDesign(A, "Kantha top")
      expect(
        (await api.post(`/partners/media/${id}/attach`, { target_type: "design", target_id: designId }, as(A))).status
      ).toBe(201)
      expect(await uses(A, id)).toEqual([["design", "Kantha top", true]])
      const refused = await del(A, id, "?even_if_used=true")
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/design "Kantha top"\. Detach it first/)
    })

    it("the store's live theme, its saved draft and its pages count; a longer file name does not", async () => {
      const websites: any = getContainer().resolve(WEBSITE_MODULE)
      const live = await file(A, "live.jpg")
      const draft = await file(A, "draft.jpg")
      const block = await file(A, "block.jpg")
      const near = await file(A, "live")
      await websites.updateWebsites({
        selector: { id: A.websiteId },
        data: { theme: { hero: { title: "Shop A", background_image_url: urlOf("live.jpg") } } },
      })
      // A draft the shop does not show yet: publishing it would.
      await websites.createWebsiteShellVersions({
        website_id: A.websiteId,
        version: 2,
        based_on: 1,
        status: "draft",
        ops: { list: [] },
        author: "partner",
        source: "ops",
        doc: { regions: { home: [{ id: "hero", settings: { background_image_url: urlOf("draft.jpg") } }] } },
      })
      const page = await websites.createPages({
        website_id: A.websiteId,
        title: "Our weavers",
        slug: "our-weavers",
        content: "",
        page_type: "Custom",
        status: "Published",
        last_modified: new Date(),
      })
      await websites.createBlocks({
        page_id: page.id,
        name: "Hero",
        type: "Hero",
        content: { image: urlOf("block.jpg") },
      })

      expect(await uses(A, live)).toEqual([["storefront", "store design", false]])
      expect(await uses(A, draft)).toEqual([["storefront", "store design", false]])
      expect(await uses(A, block)).toEqual([["storefront", "Our weavers", false]])
      expect(await uses(A, near)).toEqual([])
      const refused = await del(A, live)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toContain("your online store")
    })

    it("a product in the partner's own store counts, a product outside it does not", async () => {
      const id = await file(A, "product.jpg")
      const currency = "usd"
      const store = await api.post(
        "/partners/stores",
        {
          store: { name: "Loom A", supported_currencies: [{ currency_code: currency, is_default: true }] },
          sales_channel: { name: "Loom A channel", description: "Default" },
          region: { name: "Region A", currency_code: currency, countries: ["us"] },
          location: {
            name: "Warehouse",
            address: { address_1: "1 Main St", city: "NY", postal_code: "10001", country_code: "US" },
          },
        },
        as(A)
      )
      expect(store.status).toBeLessThan(300)
      const products: any = getContainer().resolve(Modules.PRODUCT)
      // Not in A's store: someone else's product with the same address.
      await products.createProducts({ title: "Elsewhere", images: [{ url: urlOf("product.jpg") }] })
      expect(await uses(A, id)).toEqual([])

      const made = await api.post(
        `/partners/stores/${store.data.store.id}/products`,
        {
          title: "Handloom towel",
          status: "draft",
          options: [{ title: "Color", values: ["Red"] }],
          variants: [{ title: "Red", options: { Color: "Red" }, prices: [{ amount: 15, currency_code: currency }] }],
        },
        as(A)
      )
      expect(made.status).toBeLessThan(300)
      await products.updateProducts(made.data.product.id, { images: [{ url: urlOf("product.jpg") }] })
      expect(await uses(A, id)).toEqual([["product", "Handloom towel", false]])
    })

    it("another partner showing the same address neither blocks the delete nor is named", async () => {
      const id = await file(A, "shared-address.jpg")
      const bDesign = await newDesign(B, "B secret design")
      expect(
        (
          await api.post(
            `/partners/designs/${bDesign}/media/attach`,
            { media_files: [{ url: urlOf("shared-address.jpg") }] },
            as(B)
          )
        ).status
      ).toBe(200)
      await (getContainer().resolve(WEBSITE_MODULE) as any).updateWebsites({
        selector: { id: B.websiteId },
        data: { theme: { hero: { background_image_url: urlOf("shared-address.jpg") } } },
      })
      expect(await uses(A, id)).toEqual([])

      // Once B's design is A's to work on, A is told about it.
      await (getContainer().resolve(ContainerRegistrationKeys.LINK) as any).create({
        [DESIGN_MODULE]: { design_id: bDesign },
        [PARTNER_MODULE]: { partner_id: A.partnerId },
      })
      expect(await uses(A, id)).toEqual([["design", "B secret design", false]])

      // B cannot see, attach, move or delete A's file, forced or not.
      expect((await api.get(`/partners/media/${id}`, as(B))).status).toBe(404)
      expect((await del(B, id, "?even_if_used=true")).status).toBe(404)
      expect((await api.post(`/partners/media/${id}/move`, { folder_id: null }, as(B))).status).toBe(404)
      expect(
        (await api.post(`/partners/media/${id}/attach`, { target_type: "design", target_id: bDesign }, as(B))).status
      ).toBe(404)
    })

    it("the maker of a run is told about a photo on its design; so is the producer", async () => {
      const designs: any = getContainer().resolve(DESIGN_MODULE)
      const runs: any = getContainer().resolve(PRODUCTION_RUNS_MODULE)
      const design = await designs.createDesigns({
        name: "House shawl",
        description: "A run's design",
        design_type: "Original",
        media_files: [{ url: urlOf("run.jpg") }],
      })
      const makers = await file(A, "run.jpg")
      const producers = await file(B, "run.jpg")
      expect([await uses(A, makers), await uses(B, producers)]).toEqual([[], []])
      await runs.createProductionRuns({
        design_id: design.id,
        partner_id: A.partnerId,
        quantity: 5,
        snapshot: {},
        captured_at: new Date(),
        metadata: { producer_partner_id: B.partnerId },
      })
      expect(await uses(A, makers)).toEqual([["design", "House shawl", false]])
      expect(await uses(B, producers)).toEqual([["design", "House shawl", false]])
    })
  })

  describe("moving folders", () => {
    it("renames and moves a folder with everything inside, never into itself or someone else's", async () => {
      const A = await makeShellPartner(api, getContainer())
      const B = await makeShellPartner(api, getContainer())
      const h = { headers: A.partnerHeaders, ...ok }
      const make = async (name: string, parent?: string, headers = A.partnerHeaders) =>
        (await api.post("/partners/media-folders", { name, parent_folder_id: parent }, { headers })).data.folder.id as string
      const tops = await make("Tops")
      const dec = await make("Dec", tops)
      const raw = await make("Raw", dec)
      const bags = await make("Bags")
      const theirs = await make("B only", undefined, B.partnerHeaders)
      const change = (id: string, body: any) => api.post(`/partners/media-folders/${id}`, body, h)
      const paths = async () =>
        Object.fromEntries((await api.get("/partners/media-folders", h)).data.folders.map((f: any) => [f.id, f.path]))

      const renamed = await change(tops, { name: "Blouses" })
      expect(renamed.data.folder).toMatchObject({ id: tops, name: "Blouses", path: "/Blouses" })
      expect((await change(dec, { parent_folder_id: bags })).data.folder).toMatchObject({
        path: "/Bags/Dec",
        level: 1,
        parent_folder_id: bags,
      })
      const good = { [tops]: "/Blouses", [bags]: "/Bags", [dec]: "/Bags/Dec", [raw]: "/Bags/Dec/Raw" }
      expect(await paths()).toEqual(good)

      expect((await change(bags, { parent_folder_id: raw })).status).toBe(400)
      expect((await change(bags, { parent_folder_id: bags })).status).toBe(400)
      expect((await change(bags, { parent_folder_id: theirs })).status).toBe(404)
      expect((await change(bags, { name: "   " })).status).toBe(400)
      expect((await change(bags, { partner_id: B.partnerId })).status).toBe(400)
      expect((await change(theirs, { parent_folder_id: null })).status).toBe(404)
      expect(await paths()).toEqual(good)

      expect((await change(dec, { parent_folder_id: null })).data.folder.path).toBe("/Dec")
      const row = await (getContainer().resolve(MEDIA_MODULE) as any).retrieveFolder(raw)
      expect(row).toMatchObject({ path: "/Dec/Raw", level: 1, partner_id: A.partnerId })
    })
  })
})
