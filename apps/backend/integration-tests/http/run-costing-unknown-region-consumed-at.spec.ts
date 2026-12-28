/**
 * Three costing rules through the real routes (#1965, #1975, #1620).
 *
 *  - a run whose material is in its bill of materials but was never logged has
 *    NO per-piece cost, not a confident one with the material missing;
 *  - a labour rate created for one state prices work at a location in that
 *    state and nothing else;
 *  - a log entered late carries the date the material was used, and an old
 *    purchase cannot overwrite a newer unit cost.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120000)

setupSharedTestSuite(() => {
  describe("Run costing — unknown material, regional rates, real consumption dates", () => {
    const { api, getContainer } = getSharedTestEnv()
    let admin: any

    const DAY = 86400000
    const ok = { validateStatus: () => true }

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
    })

    const makeItem = async (title: string) =>
      (await api.post("/admin/inventory-items", { title }, admin)).data.inventory_item.id as string

    const makeLocation = async (name: string, province?: string) =>
      (
        await api.post(
          "/admin/stock-locations",
          { name, address: { address_1: "1 Loom Lane", city: "Town", country_code: "in", ...(province ? { province } : {}) } },
          admin
        )
      ).data.stock_location.id as string

    const makeDesign = async (name: string) =>
      (
        await api.post(
          "/admin/designs",
          { name, description: "costing", design_type: "Original", status: "Approved", priority: "Medium" },
          admin
        )
      ).data.design.id as string

    const makeRun = async (designId: string, quantity = 1) =>
      (await api.post("/admin/production-runs", { design_id: designId, quantity }, admin)).data.production_run.id as string

    const summary = async (runId: string) =>
      (await api.get(`/admin/production-runs/${runId}/cost-summary`, admin)).data.cost_summary

    const logRun = (runId: string, body: Record<string, any>) =>
      api.post(`/admin/production-runs/${runId}/consumption-logs`, body, { ...admin, ...ok })

    it("#1965: material in the bill of materials but never logged ⇒ no per-piece cost", async () => {
      const cloth = await makeItem(`Tangaliya ${Date.now()}`)
      const loc = await makeLocation(`Costing WH ${Date.now()}`)
      const designId = await makeDesign(`Flowy Skirt ${Date.now()}`)
      const link = await api.post(
        `/admin/designs/${designId}/inventory`,
        { inventoryItems: [{ inventoryId: cloth, plannedQuantity: 1, locationId: loc }] },
        { ...admin, ...ok }
      )
      expect([200, 201]).toContain(link.status)
      const runId = await makeRun(designId)

      expect((await logRun(runId, { inventoryItemId: cloth, consumptionType: "labor", quantity: 20, unitCost: 250, unitOfMeasure: "Hour" })).status).toBe(201)
      expect((await logRun(runId, { inventoryItemId: cloth, consumptionType: "energy_electricity", quantity: 30, unitCost: 9.5, unitOfMeasure: "kWh" })).status).toBe(201)

      const before = await summary(runId)
      expect(before.material.total).toBeNull()
      expect(before.material.expected).toBe(true)
      expect(before.unknown).toEqual(["material"])
      expect(before.grand_total).toBe(5285)
      expect(before.known_cost_per_unit).toBe(5285)
      expect(before.cost_per_unit).toBeNull()

      // Recording the cloth makes it a whole figure.
      expect((await logRun(runId, { inventoryItemId: cloth, consumptionType: "production", quantity: 1, unitCost: 3800, unitOfMeasure: "Meter" })).status).toBe(201)
      const after = await summary(runId)
      expect(after.material.total).toBe(3800)
      expect(after.unknown).toEqual([])
      expect(after.cost_per_unit).toBe(9085)
    })

    it("#1975: a state's labour rate prices work in that state only", async () => {
      const general = await api.post(
        "/admin/energy-rates",
        { name: "Skilled — General", energyType: "labor", unitOfMeasure: "Hour", ratePerUnit: 250, currency: "inr", effectiveFrom: new Date(Date.now() - 400 * DAY).toISOString(), region: "India - General", isActive: true },
        { ...admin, ...ok }
      )
      expect([200, 201]).toContain(general.status)
      // Newer than the general rate: under the old rule it became THE rate.
      const odisha = await api.post(
        "/admin/energy-rates",
        { name: "Skilled — Odisha", energyType: "labor", unitOfMeasure: "Hour", ratePerUnit: 71.5, currency: "inr", effectiveFrom: new Date(Date.now() - 10 * DAY).toISOString(), region: "Odisha", isActive: true },
        { ...admin, ...ok }
      )
      expect([200, 201]).toContain(odisha.status)

      const item = await makeItem(`Labour anchor ${Date.now()}`)
      const od = await makeLocation(`Odisha unit ${Date.now()}`, "Odisha")
      const ks = await makeLocation(`Kashmir unit ${Date.now()}`, "Jammu and Kashmir")
      const designId = await makeDesign(`Two-state ${Date.now()}`)

      const nowhere = await makeRun(designId)
      expect((await logRun(nowhere, { inventoryItemId: item, consumptionType: "labor", quantity: 10, unitOfMeasure: "Hour" })).status).toBe(201)
      const a = await summary(nowhere)
      expect(a.labor.total).toBe(2500)
      expect(a.labor.rate_per_hour).toBe(250)

      const both = await makeRun(designId)
      expect((await logRun(both, { inventoryItemId: item, consumptionType: "labor", quantity: 10, unitOfMeasure: "Hour", locationId: ks })).status).toBe(201)
      expect((await logRun(both, { inventoryItemId: item, consumptionType: "labor", quantity: 10, unitOfMeasure: "Hour", locationId: od })).status).toBe(201)
      const b = await summary(both)
      expect(b.labor.total).toBe(10 * 250 + 10 * 71.5)
      expect(b.labor.rate_per_hour).toBeNull()
    })

    it("#1620: a late entry keeps its real date and cannot overwrite a newer unit cost", async () => {
      const container = getContainer()
      const rawMaterialService = container.resolve("raw_materials") as any
      const remoteLink = container.resolve(ContainerRegistrationKeys.LINK) as any

      const cloth = await makeItem(`Kala cotton ${Date.now()}`)
      const rm = await rawMaterialService.createRawMaterials({
        name: "Kala cotton", description: "x", composition: "100% Cotton", unit_of_measure: "Meter", status: "Active",
      })
      await remoteLink.create([{ [Modules.INVENTORY]: { inventory_item_id: cloth }, raw_materials: { raw_materials_id: rm.id } }])
      const designId = await makeDesign(`Late entry ${Date.now()}`)
      const cost = async () => Number((await rawMaterialService.retrieveRawMaterial(rm.id)).unit_cost)
      const commit = (runId: string) =>
        api.post(`/admin/production-runs/${runId}/consumption-logs/commit`, { commitAll: true }, { ...admin, ...ok })

      // A purchase used last month, recorded and committed: the current price.
      const recent = await makeRun(designId)
      const lastMonth = new Date(Date.now() - 30 * DAY).toISOString()
      const r1 = await logRun(recent, { inventoryItemId: cloth, consumptionType: "production", quantity: 3, unitCost: 500, unitOfMeasure: "Meter", consumedAt: lastMonth })
      expect(r1.status).toBe(201)
      expect(new Date(r1.data.consumption_log.consumed_at).toISOString()).toBe(lastMonth)
      expect((await commit(recent)).status).toBe(200)
      expect(await cost()).toBe(500)

      // Typed in today, used five months ago at the old price.
      const old = await makeRun(designId)
      const july = new Date(Date.now() - 150 * DAY).toISOString()
      const r2 = await logRun(old, { inventoryItemId: cloth, consumptionType: "production", quantity: 3, unitCost: 300, unitOfMeasure: "Meter", consumedAt: july })
      expect(r2.status).toBe(201)
      expect(new Date(r2.data.consumption_log.consumed_at).toISOString()).toBe(july)
      expect((await commit(old)).status).toBe(200)
      expect(await cost()).toBe(500) // not 300

      // Live capture (no date) is the newest fact and does set the cost.
      const live = await makeRun(designId)
      const r3 = await logRun(live, { inventoryItemId: cloth, consumptionType: "production", quantity: 1, unitCost: 520, unitOfMeasure: "Meter" })
      expect(r3.status).toBe(201)
      expect(Math.abs(new Date(r3.data.consumption_log.consumed_at).getTime() - Date.now())).toBeLessThan(60000)
      expect((await commit(live)).status).toBe(200)
      expect(await cost()).toBe(520)

      // A maker's line with no price takes the material's own cost (₹520).
      const unpriced = await makeRun(designId)
      expect((await logRun(unpriced, { inventoryItemId: cloth, consumptionType: "production", quantity: 2, unitOfMeasure: "Meter" })).status).toBe(201)
      const cs = await summary(unpriced)
      expect(cs.material.total).toBe(1040)
      expect(cs.material.items[0].cost_source).toBe("raw_material")
      expect(cs.unknown).toEqual([])

      // A future date is refused, and so is a non-date.
      const future = await logRun(live, { inventoryItemId: cloth, consumptionType: "production", quantity: 1, unitCost: 1, consumedAt: new Date(Date.now() + 2 * DAY).toISOString() })
      expect(future.status).toBe(400)
      const junk = await logRun(live, { inventoryItemId: cloth, consumptionType: "production", quantity: 1, unitCost: 1, consumedAt: "last tuesday" })
      expect(junk.status).toBe(400)
    })
  })
})
