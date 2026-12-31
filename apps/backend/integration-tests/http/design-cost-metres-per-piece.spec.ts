/**
 * The metres in a design's estimated price are ONE piece's, also when the
 * maker logged the whole run's. Invented figures: cloth at 100 a metre.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/design-cost-metres-per-piece
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import sampleRunCompleted from "../../src/subscribers/sample-run-completed"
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

  it("keeps the metres used today when a log is in doubt, and never calls that exact", async () => {
    const id = await design(2)
    await log(id, 9, null, null)
    let out = await estimate(id)
    expect(out.breakdown.materials[0]).toMatchObject({ quantity: 9, quantity_unsure: true })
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

  describe("the price kept from a sample run of two", () => {
    const sample = async (design_id: string, over: any = {}) => {
      const id = await run(design_id, 2)
      await (getContainer().resolve("production_runs") as any).updateProductionRuns({ id, run_type: "sample", ...over })
      return id
    }
    const complete = async (design_id: string, runId: string) => {
      await sampleRunCompleted({ event: { data: { id: runId } }, container: getContainer() } as any)
      return (await api.get(`/admin/designs/${design_id}`, admin)).data.design
    }

    it("is for one of them: metres, power and what the maker charged", async () => {
      const id = await design(2)
      const runId = await sample(id, { partner_cost_estimate: 800, cost_type: "total" })
      await log(id, 3, "total", runId)
      await log(id, 1, "total", runId)
      await (getContainer().resolve("consumption_log") as any).createConsumptionLogs({
        design_id: id,
        production_run_id: runId,
        quantity: 10,
        quantity_basis: "total",
        unit_cost: 8,
        unit_of_measure: "kWh",
        consumption_type: "energy_electricity",
        consumed_by: "partner",
        consumed_at: new Date(),
        is_committed: true,
      })
      const saved = await complete(id, runId)
      // 2 m at 100, 400 of the 800, 40 of the 80.
      expect([saved.material_cost, saved.production_cost, saved.estimated_cost].map(Number)).toEqual([200, 400, 640])
      expect(saved.cost_breakdown).toMatchObject({ pieces: 2, energy_cost_total: 40 })
      expect(await estimate(id)).toMatchObject({ total_estimated: 640, confidence: "exact" })
      expect((await audit(id)).result?.changes ?? (await audit(id)).changes).toHaveLength(0)
    })

    it("takes a price per piece and a figure per piece as they are", async () => {
      const id = await design(2)
      const runId = await sample(id, { partner_cost_estimate: 400, cost_type: "per_unit" })
      await log(id, 2, "per_piece", runId)
      expect(Number((await complete(id, runId)).estimated_cost)).toBe(600)
    })

    it("is not called exact when a log does not say what it measured", async () => {
      const id = await design(2)
      const runId = await sample(id, { partner_cost_estimate: 800, cost_type: "total" })
      await log(id, 4, null, runId)
      expect(Number((await complete(id, runId)).material_cost)).toBe(400)
      expect((await estimate(id)).confidence).toBe("estimated")
    })

    it("is listed when it was saved before this", async () => {
      const id = await design(2)
      const runId = await sample(id)
      await log(id, 4, "total", runId)
      await (getContainer().resolve("design") as any).updateDesigns({
        id,
        estimated_cost: 520,
        material_cost: 400,
        production_cost: 120,
        cost_breakdown: { source: "sample_consumption", production_run_id: runId, items: [] },
      })
      const report = await audit(id)
      const [change] = report.result?.changes ?? report.changes
      expect(change).toMatchObject({ id, field: "estimated_cost", before: 520, after: null })
      expect(change.note).toMatch(/sample run of 2 pieces/)
    })
  })

  it("does not price on a plan of 1 instead of what was logged, and lists it to look at", async () => {
    const id = await design(1)
    await log(id, 2.5, null, await run(id, 2))
    const out = await estimate(id)
    expect(out.breakdown.materials[0]).toMatchObject({ quantity: 2.5, quantity_unsure: true })
    const report = await audit(id)
    const [change] = report.result?.changes ?? report.changes
    expect(change.before).toBe(change.after)
    expect(change.note).toMatch(/stays 2.5 .*does not say what it measures.*The plan of 1 may be a default/)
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
