/**
 * The metres in a design's estimated price are ONE piece's, also when the
 * maker logged the whole run's. Invented figures: cloth at 100 a metre.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/design-cost-metres-per-piece
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { estimateDesignCostWorkflow } from "../../src/workflows/designs/estimate-design-cost"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let admin: any
  let cloth: string

  beforeEach(async () => {
    const container = getContainer()
    await createAdminUser(container)
    admin = await getAuthHeaders(api as any)
    cloth = (await api.post("/admin/inventory-items", { title: "Plain cloth" }, admin)).data.inventory_item.id
    const rm = await (container.resolve("raw_materials") as any).createRawMaterials({
      name: "Plain cloth",
      composition: "100% test fibre",
      unit_of_measure: "Meter",
      unit_cost: 100,
    })
    await (container.resolve(ContainerRegistrationKeys.LINK) as any).create({
      [Modules.INVENTORY]: { inventory_item_id: cloth },
      raw_materials: { raw_materials_id: rm.id },
    })
  })

  const design = async (planned: number | null) => {
    const id = (
      await api.post("/admin/designs", { name: "Metres shirt", description: "A shirt", design_type: "Original", status: "Conceptual", priority: "High" }, admin)
    ).data.design.id as string
    if (planned) await api.post(`/admin/designs/${id}/inventory`, { inventoryItems: [{ inventoryId: cloth, plannedQuantity: planned }] }, admin)
    return id
  }
  const run = async (design_id: string, quantity: number) =>
    (
      await (getContainer().resolve("production_runs") as any).createProductionRuns({
        design_id,
        quantity,
        produced_quantity: quantity,
        status: "completed",
        run_type: "production",
        snapshot: {},
        captured_at: new Date(),
      })
    ).id as string
  const log = (design_id: string, quantity: number, quantity_basis: "total" | "per_piece" | null, production_run_id: string | null) =>
    (getContainer().resolve("consumption_log") as any).createConsumptionLogs({
      design_id,
      production_run_id,
      inventory_item_id: cloth,
      quantity,
      quantity_basis,
      unit_of_measure: "Meter",
      consumption_type: "production",
      consumed_by: "partner",
      consumed_at: new Date(),
      is_committed: true,
    })
  const estimate = async (design_id: string) => (await estimateDesignCostWorkflow(getContainer()).run({ input: { design_id } })).result
  const audit = async (design_id: string) =>
    (await api.post("/admin/ops/maintenance-jobs/audit-design-cost-metres/run", { dry_run: false, params: { design_id } }, admin)).data

  it("prices one piece of a run logged as a total, and not two runs added up", async () => {
    const id = await design(1.5)
    await log(id, 15, "total", await run(id, 10))
    let out = await estimate(id)
    expect(out.breakdown.materials[0].quantity).toBe(1.5)
    expect(out).toMatchObject({ material_cost: 150, total_estimated: 195 })
    await log(id, 1.5, "total", await run(id, 1))
    out = await estimate(id)
    expect(out.breakdown.materials[0].quantity).toBe(1.5)
  })

  it("keeps the planned metres when a log cannot be read, and never calls that exact", async () => {
    const id = await design(2)
    await log(id, 9, null, null)
    let out = await estimate(id)
    expect(out.breakdown.materials[0]).toMatchObject({ quantity: 2, quantity_unsure: true })
    expect(out.confidence).not.toBe("exact")
    // 2 m "in total" for four shirts: never half a metre each without a word.
    const low = await design(2)
    await log(low, 2, "total", await run(low, 4))
    out = await estimate(low)
    expect(out.breakdown.materials[0]).toMatchObject({ quantity: 2, quantity_unsure: true })
    // Nothing planned: the logged figure as before, marked.
    const none = await design(null)
    await log(none, 3, null, null)
    out = await estimate(none)
    expect(out.breakdown.materials[0]).toMatchObject({ quantity: 3, quantity_unsure: true })
  })

  it("reports the price before and now, and changes nothing", async () => {
    const id = await design(1.5)
    await log(id, 15, "total", await run(id, 10))
    const before = (await api.get(`/admin/designs/${id}`, admin)).data.design
    const report = await audit(id)
    expect(report.result?.applied ?? report.applied).toBe(false)
    const [change] = report.result?.changes ?? report.changes
    expect(change).toMatchObject({ entity: "design", id, before: 1950, after: 195 })
    expect(change.note).toMatch(/15 → 1.5 for one piece/)
    const after = (await api.get(`/admin/designs/${id}`, admin)).data.design
    expect([after.estimated_cost, after.material_cost, after.updated_at]).toEqual([before.estimated_cost, before.material_cost, before.updated_at])

    const fine = await design(2)
    await log(fine, 2, "per_piece", await run(fine, 4))
    const none = await audit(fine)
    expect(none.result?.changes ?? none.changes).toHaveLength(0)
  })
})
