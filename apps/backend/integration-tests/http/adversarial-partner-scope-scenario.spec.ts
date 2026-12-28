/**
 * ADVERSARIAL — partner-scoped APIs merged 2026-12-27/28: partner media (#3113)
 * and partner inventory (#3118).
 *
 * Each test asserts what SHOULD happen. A test that showed a real bug is kept as
 * an `it.todo("BUG: …")` naming the file:line, so the suite stays green until
 * the fix lands and the fixer turns it back on.
 *
 * Setup with no route of its own is marked "setup:".
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/adversarial-partner-scope-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { PARTNER_MODULE } from "../../src/modules/partner"

jest.setTimeout(240_000)

const PASSWORD = "supersecret"
const ok = { validateStatus: () => true }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  async function createPartner(label: string) {
    const unique = Date.now() + Math.random().toString(36).slice(2, 6)
    const email = `adv-${label}-${unique}@jyt.test`
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    let login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    const res = await api.post(
      "/partners",
      { name: `Adv ${label} ${unique}`, handle: `adv-${label}-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${login.data.token}` } }
    )
    expect(res.status).toBe(200)
    login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    return { id: res.data.partner.id as string, headers: { Authorization: `Bearer ${login.data.token}` } }
  }

  const fileBody = (url: string, name = "shot.jpg") => ({ url, name, mime_type: "image/jpeg", size: 100 })

  describe("adversarial: partner media", () => {
    it.todo(
      "BUG: detach strips a URL off the design even while another live attachment (the owner's) uses it — an assigned partner files a record with the owner's image URL, attaches, detaches → owner's image and thumbnail gone. src/lib/partner-media.ts:185 (called from src/workflows/media/partner-media-attachment.ts:90)"
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("an assigned partner detaching THEIR copy of a URL does not strip the owner's image off the design", async () => {
      const owner = await createPartner("owner")
      const assignee = await createPartner("assignee")
      const url = "https://cdn.test/partners/owner-front.jpg"

      const design = await api.post("/partners/designs", { name: "Owner design", design_type: "Original" }, { headers: owner.headers })
      const designId = design.data.design.id
      const mine = await api.post("/partners/media", fileBody(url, "owner-front.jpg"), { headers: owner.headers })
      expect((await api.post(`/partners/media/${mine.data.media_file.id}/attach`, { target_type: "design", target_id: designId, is_thumbnail: true }, { headers: owner.headers })).status).toBe(201)

      // setup: the design is assigned to the second partner.
      await (getContainer().resolve(ContainerRegistrationKeys.LINK) as any).create({
        [DESIGN_MODULE]: { design_id: designId },
        [PARTNER_MODULE]: { partner_id: assignee.id },
      })
      // The assignee files a record pointing at the SAME address (any string is accepted), attaches it, detaches it.
      const copy = await api.post("/partners/media", fileBody(url, "copy.jpg"), { headers: assignee.headers })
      expect(copy.status).toBe(201)
      expect((await api.post(`/partners/media/${copy.data.media_file.id}/attach`, { target_type: "design", target_id: designId }, { headers: assignee.headers })).status).toBe(201)
      expect((await api.post(`/partners/media/${copy.data.media_file.id}/detach`, { target_type: "design", target_id: designId }, { headers: assignee.headers })).status).toBe(200)

      // The owner's attachment is still live, so the image must still be on the design.
      const row = await (getContainer().resolve(DESIGN_MODULE) as any).retrieveDesign(designId)
      const urls = (row.media_files ?? []).map((m: any) => m.url)
      // eslint-disable-next-line no-console
      console.log(`[adversarial] design media after assignee detach: ${JSON.stringify(urls)} thumb=${row.thumbnail_url}`)
      expect(urls).toContain(url)
      expect(row.thumbnail_url).toBe(url)
    })

    it.todo(
      'BUG: POST /partners/media takes any string as url — javascript:, data: and /etc/passwd are filed (201) and can go onto designs/products. src/api/partners/media/validators.ts:22'
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("a media address must be a web address: javascript:, data: and relative paths are refused", async () => {
      const p = await createPartner("scheme")
      for (const url of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "/etc/passwd"]) {
        const r = await api.post("/partners/media", fileBody(url), { headers: p.headers, ...ok })
        expect([url, r.status]).toEqual([url, 400])
      }
    })
  })

  describe("adversarial: partner inventory", () => {
    // setup: a warehouse linked to the partner.
    async function linkWarehouse(partnerId: string, name: string) {
      const container = getContainer()
      const sl: any = container.resolve(Modules.STOCK_LOCATION)
      const wh = await sl.createStockLocations({ name, address: { address_1: "1 Mill Road", city: "Panipat", country_code: "in" } })
      await (container.resolve(ContainerRegistrationKeys.LINK) as any).create([
        { [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: wh.id } },
      ])
      return wh.id as string
    }

    it.todo(
      "BUG: a maker can rename AND delete the stock item behind JYT's product variant when its only level is at the maker's warehouse (drop-ship shape) — 'exclusive' looks at levels only, not variant links. src/lib/partner-inventory-scope.ts:126; src/api/partners/inventory/items/[id]/route.ts:27,39"
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("a maker cannot delete or rename the stock item behind someone else's product just because it is stocked only at their warehouse", async () => {
      const maker = await createPartner("dsmaker")
      const wh = await linkWarehouse(maker.id, "Maker Jaipur")
      const container = getContainer()

      // setup: a product of JYT's (not the maker's) whose variant's stock item sits
      // only at the maker's warehouse — the drop-ship shape (#3096).
      const products: any = container.resolve(Modules.PRODUCT)
      const [product] = await products.createProducts([
        { title: `JYT kurta ${Date.now()}`, options: [{ title: "Size", values: ["M"] }], variants: [{ title: "M", options: { Size: "M" } }] },
      ])
      const variantId = product.variants[0].id
      const inv: any = container.resolve(Modules.INVENTORY)
      const [item] = await inv.createInventoryItems([{ sku: `JYT-KURTA-${Date.now()}`, title: "JYT kurta M" }])
      await inv.createInventoryLevels([{ inventory_item_id: item.id, location_id: wh, stocked_quantity: 5 }])
      await (container.resolve(ContainerRegistrationKeys.LINK) as any).create({
        [Modules.PRODUCT]: { variant_id: variantId },
        [Modules.INVENTORY]: { inventory_item_id: item.id },
      })

      const h = { headers: maker.headers, ...ok }
      // Seeing and counting their own stock of it is fine.
      expect((await api.get(`/partners/inventory/items/${item.id}`, h)).status).toBe(200)

      const rename = await api.post(`/partners/inventory/items/${item.id}`, { title: "hijacked" }, h)
      const del = await api.delete(`/partners/inventory/items/${item.id}`, h)
      const after = await inv.listInventoryItems({ id: item.id })
      // eslint-disable-next-line no-console
      console.log(`[adversarial] rename → ${rename.status}, delete → ${del.status}, item left: ${after.length}, title: ${after[0]?.title}`)
      expect(rename.status).toBeGreaterThanOrEqual(400)
      expect(del.status).toBeGreaterThanOrEqual(400)
      expect(after).toHaveLength(1)
      expect(after[0].title).toBe("JYT kurta M")
    })
  })
})
