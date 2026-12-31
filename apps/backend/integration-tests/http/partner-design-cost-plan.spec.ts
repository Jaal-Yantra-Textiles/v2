/**
 * What one piece costs (founder, 2026-12-30) and the price for whole packs,
 * through the real routes: what the plan says is what "Take from JYT" bills,
 * and nobody but the design's owner reads it.
 */
import { Modules } from "@medusajs/framework/utils"
import { type ClubbedWorld, answer, clubbedWorld } from "../helpers/clubbed-design"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

// No payment provider is ever called from here.
jest.mock("../../src/api/admin/lib/create-payu-link", () => ({
  ...jest.requireActual("../../src/api/admin/lib/create-payu-link"),
  createPayuLink: jest.fn(async (i: any) => ({ success: true, link: "https://pay.example/x", invoiceNumber: i?.invoiceNumber ?? "x" })),
}))

jest.setTimeout(240000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("the cost plan of a design", () => {
    let w: ClubbedWorld
    beforeEach(async () => {
      w = await clubbedWorld({ api, container: getContainer() })
    })

    const plan = async (designId: string, query = "") => (await api.get(`/partners/designs/${designId}/cost-plan${query}`, w.rina.headers)).data.cost_plan
    const put = (designId: string, inventory_item_id: string, planned_quantity?: number) =>
      api.post(`/partners/designs/${designId}/materials`, { inventory_item_id, ...(planned_quantity ? { planned_quantity } : {}) }, w.rina.headers)
    const patch = (designId: string, item: string, body: any, who = w.rina) =>
      answer(api.patch(`/partners/designs/${designId}/inventory/${item}`, body, who.headers))
    const rawId = async (item: string) =>
      (await getContainer().resolve("query").graph({ entity: "inventory_item", fields: ["raw_materials.id"], filters: { id: item } })).data[0].raw_materials.id
    const supply = async (item: string, body?: any, headers = w.admin) => {
      const url = `/admin/inventory-items/${item}/rawmaterials/${await rawId(item)}/supply`
      return answer(body ? api.post(url, body, headers) : api.get(url, headers))
    }
    const pack = { size: 12, discount_percent: 10, from_supplier: true }
    const fabricOf = (p: any, id: string) => p.fabrics.find((f: any) => f.inventory_item_id === id)

    it("the metres, the choice and the maker make one price, and taking the fabric is billed at that price", async () => {
      const d = await w.design(w.rina, "Shirt")
      await put(d, w.mulmul)
      await put(d, w.silk, 1)
      const asked = await w.estimate(w.rina, d, w.neem)

      let p = await plan(d)
      expect(p.pieces).toBe(8)
      expect(p.missing.map((m: any) => m.what)).toEqual(["fabric_choice"])
      expect(fabricOf(p, w.mulmul)).toMatchObject({ problem: "metres", amount: null, counted: false })
      // The weaver gave the silk no price: said, not guessed.
      expect(fabricOf(p, w.silk)).toMatchObject({ problem: "price", amount: null })

      expect((await patch(d, w.mulmul, { plannedQuantity: 2, inPiece: true })).status).toBe(200)
      p = await plan(d)
      // 16 m × 400 = 6,400 + 640 + 352 = 7,392; 8 × 1,000 making.
      expect(p).toMatchObject({ total: 15392, per_piece: 1924, complete: true })
      const before = fabricOf(p, w.mulmul)
      expect(before.buy).toMatchObject({ quantity: 16, amount: 7392, action: "take" })
      expect(p.work[0].makers[0]).toMatchObject({ response_id: asked.responseId, kind: "firm", counted: true })

      const line = await w.jytFabric(w.rina, d, before.buy.quantity, { location_id: before.offer.location_id })
      expect(line.amount).toBe(before.buy.amount)
      p = await plan(d)
      expect(p).toMatchObject({ total: 15392, per_piece: 1924 })
      expect(fabricOf(p, w.mulmul)).toMatchObject({ bought: { quantity: 16, amount: 7392 }, buy: null })
      // Taking it neither changes the metres for one piece nor the tick.
      expect(fabricOf(p, w.mulmul)).toMatchObject({ per_piece: 2, counted: true })

      // Its price going up later does not touch what was taken; only more pieces pay it.
      const rm = await rawId(w.mulmul)
      await api.put(`/admin/inventory-items/${w.mulmul}/rawmaterials/${rm}`, { rawMaterialData: { unit_cost: 800 } }, w.admin)
      expect((await plan(d)).total).toBe(15392)
      expect(fabricOf(await plan(d, "?pieces=10"), w.mulmul)).toMatchObject({ amount: 7392 + 3696, buy: { quantity: 4 } })
    })

    it("fabric bought from a weaver counts at what was asked for it", async () => {
      const d = await w.design(w.rina, "Scarf")
      await put(d, w.silk, 0.6)
      await w.estimate(w.rina, d, w.neem)
      await w.buySilk(w.rina, 4.8, { design_id: d })
      const p = await plan(d)
      expect(fabricOf(p, w.silk)).toMatchObject({ bought: { quantity: 4.8, amount: 4800 }, buy: null, counted: true })
      expect(p).toMatchObject({ total: 12800, per_piece: 1600, complete: true })
    })

    it("only the owner reads it: not the maker who priced it, not another producer, not a stranger", async () => {
      const d = await w.design(w.rina, "Private")
      await put(d, w.mulmul, 2)
      const asked = await w.estimate(w.rina, d, w.neem)
      const other = await w.producer("Other")
      const read = (headers?: any) => answer(api.get(`/partners/designs/${d}/cost-plan`, headers))
      for (const who of [w.neem, w.loom, other]) {
        const res = await read(who.headers)
        expect([403, 404, 400]).toContain(res.status)
        expect(JSON.stringify(res.data)).not.toMatch(/per_piece|unit_price/)
      }
      expect((await read({})).status).toBe(401)
      // Given the job, the maker still cannot.
      const took = await w.accept(w.rina, d, asked)
      await w.payBill(took.data.bill.id)
      expect([403, 404, 400]).toContain((await read(w.neem.headers)).status)
      expect((await patch(d, w.mulmul, { inPiece: false }, w.neem)).status).toBeGreaterThanOrEqual(400)
      expect((await plan(d)).work[0].makers[0].kind).toBe("accepted")
    })

    it("refuses a silly number of pieces", async () => {
      const d = await w.design(w.rina, "Pieces")
      for (const q of ["0", "-1", "1.5", "abc", "1e9"]) {
        expect((await answer(api.get(`/partners/designs/${d}/cost-plan?pieces=${q}`, w.rina.headers))).status).toBe(400)
      }
      expect(await plan(d)).toMatchObject({ pieces: null, total: null, complete: false })
    })

    it("own work typed before stays, shows beside the maker, and goes only when taken off", async () => {
      const d = await w.design(w.rina, "Own")
      await put(d, w.mulmul, 2)
      const recalc = (body: any) => api.post(`/partners/designs/${d}/recalculate-cost`, body, w.rina.headers)
      await recalc({ production_cost: 150 })
      expect((await plan(d, "?pieces=8")).own_work).toEqual({ per_piece: 150, currency_code: "inr" })
      await recalc({})
      await w.estimate(w.rina, d, w.neem)
      expect(await plan(d)).toMatchObject({ total: 7392 + 8000 + 1200, own_work: { per_piece: 150 } })
      await recalc({ production_cost: null })
      expect((await plan(d)).own_work).toBeNull()
    })

    it("staff say who makes a fabric and its pack price; a producer sees the name and the price, never whose discount it is", async () => {
      const d = await w.design(w.rina, "Named")
      await put(d, w.mulmul, 2.5)
      await w.estimate(w.rina, d, w.neem)
      expect(fabricOf(await plan(d), w.mulmul).made_by).toBeNull()

      for (const bad of [{}, { pack: { size: 12, discount_percent: 10 } }, { pack: { ...pack, size: 0 } }, { pack: { ...pack, discount_percent: 60 } }, { pack: { ...pack, price: 1 } }, { unit_cost: 5 }]) {
        expect((await supply(w.mulmul, bad)).status).toBe(400)
      }
      expect((await supply(w.mulmul, { supplier_partner_id: "nobody" })).status).toBe(404)
      expect((await supply(w.mulmul, { pack }, w.rina.headers as any)).status).toBe(401)

      expect((await supply(w.mulmul, { supplier_partner_id: w.loom.id, pack })).data.supply).toMatchObject({
        supplier: { id: w.loom.id }, pack: { ...pack, unit_cost: 360 },
      })
      // Changing one leaves the other; a new maker replaces the old.
      expect((await supply(w.mulmul, { supplier_partner_id: w.neem.id })).data.supply).toMatchObject({ supplier: { id: w.neem.id }, pack })
      expect((await supply(w.mulmul, { supplier_partner_id: w.loom.id })).data.supply.supplier.id).toBe(w.loom.id)
      expect((await supply(w.mulmul, { supplier_partner_id: w.neem.id })).status).toBe(200)
      expect((await supply(w.mulmul)).data.supply.supplier.id).toBe(w.neem.id)

      const p = await plan(d)
      const f = fabricOf(p, w.mulmul)
      expect(f.made_by).toBe(w.neem.name)
      expect(f.buy).toMatchObject({ quantity: 20, amount: 9240 })
      expect(f.whole_packs).toMatchObject({ packs: 2, quantity: 24, left_over: 4, amount: 9979, saves: -739, in_stock: true })
      const seen = [p, (await api.get(`/partners/designs/${d}`, w.rina.headers)).data, (await api.get(`/partners/designs/${d}/inventory`, w.rina.headers)).data,
        (await api.get("/partners/purchases/jyt-materials", w.rina.headers)).data]
      expect(JSON.stringify(seen)).not.toMatch(/from_supplier|pack_discount_from/)

      expect((await supply(w.mulmul, { supplier_partner_id: null, pack: null })).data.supply).toMatchObject({ supplier: null, pack: null })
      expect(fabricOf(await plan(d), w.mulmul)).toMatchObject({ made_by: null, whole_packs: null })
    })

    it("whole packs are billed at the pack price, cut lengths at the normal one, and neither comes from the browser", async () => {
      await supply(w.mulmul, { pack })
      const d = await w.design(w.rina, "Packs")
      const cut = await w.jytFabric(w.rina, d, 20)
      expect(cut).toMatchObject({ unit_cost: 400, amount: 9240, pack: null })
      const packs = await w.jytFabric(w.rina, d, 24)
      expect(packs).toMatchObject({ unit_cost: 360, cost_amount: 8640, fee_amount: 864, amount: 9979, pack: { size: 12, discount_percent: 10, list_unit_cost: 400 } })
      // A price or a discount sent along changes nothing.
      const cheeky = await answer(
        api.post(`/partners/designs/${d}/jyt-materials`, { inventory_item_id: w.mulmul, quantity: 5, unit_cost: 1, pack: { size: 5, discount_percent: 50 } }, w.rina.headers)
      )
      if (cheeky.status < 300) expect(cheeky.data.material.unit_cost).toBe(400)

      const rows = (await api.get(`/admin/purchase-bill-materials?design_id=${d}`, w.admin)).data.materials
      expect(rows.find((r: any) => r.id === packs.id).supplier_pack_discount).toBe(960)
      expect(rows.find((r: any) => r.id === cut.id).supplier_pack_discount).toBeNull()

      // Taking the pack price away later does not touch what was sold.
      await supply(w.mulmul, { pack: null })
      expect((await w.bills.retrievePurchaseBillMaterial(packs.id)).unit_cost).toBe(360)
    })

    it("everything left of a pack that came short is a whole pack; a length cut from it is not", async () => {
      const inventory: any = getContainer().resolve(Modules.INVENTORY)
      const [level] = await inventory.listInventoryLevels({ inventory_item_id: w.mulmul, location_id: w.jytHome })
      await inventory.updateInventoryLevels([{ id: level.id, inventory_item_id: w.mulmul, location_id: w.jytHome, stocked_quantity: 11.8 }])
      await supply(w.mulmul, { pack })
      const d = await w.design(w.rina, "Short")
      const cut = await w.jytFabric(w.rina, d, 4)
      expect(cut.unit_cost).toBe(400)
      // 7.8 m is left of it now: all of it, and still not a pack.
      expect((await w.jytFabric(w.rina, d, 7.8)).unit_cost).toBe(400)

      await inventory.updateInventoryLevels([{ id: level.id, inventory_item_id: w.mulmul, location_id: w.jytHome, stocked_quantity: 23.6 }])
      expect((await w.jytFabric(w.rina, await w.design(w.rina, "Whole"), 11.8)).unit_cost).toBe(360)
    })
  })
})
