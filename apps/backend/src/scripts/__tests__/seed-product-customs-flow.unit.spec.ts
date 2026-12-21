// The run_maintenance_job op imports the registry by its BUILT name
// (`registry.js`), which exists only after a build. Point that name at the
// source so the real op can run here.
jest.mock(
  "../../api/admin/ops/maintenance-jobs/registry.js",
  () => jest.requireActual("../../api/admin/ops/maintenance-jobs/registry"),
  { virtual: true }
)

import { getMaintenanceJob } from "../../api/admin/ops/maintenance-jobs/registry"
import {
  fillProductCustomsFactsJob,
  installProductCustomsFlowsJob,
} from "../../api/admin/ops/maintenance-jobs/fill-product-customs-facts-job"
import { operationRegistry } from "../../modules/visual_flows/operations"
import { config as eventTriggerConfig } from "../../subscribers/visual-flow-event-trigger"
import seedProductCustomsFlow, {
  BACKFILL_FLOW_DEF,
  CUSTOMS_JOB_ID,
  EVENT_FLOW_DEF,
  PRODUCT_CUSTOMS_FLOW_DEFS,
} from "../seed-product-customs-flow"

/**
 * The flows are wired by STRING: operation types, the job id, the event names.
 * A typo in any of them is a flow that looks right in the editor and does
 * nothing. Pin them, and pin that merging installs nothing that runs.
 */
describe("seed-product-customs-flow", () => {
  it("both flows are seeded INACTIVE", () => {
    expect(PRODUCT_CUSTOMS_FLOW_DEFS.map((d) => d.status)).toEqual(["inactive", "inactive"])
  })

  it("the event flow listens to events the trigger subscriber actually delivers", () => {
    expect(EVENT_FLOW_DEF.trigger_type).toBe("event")
    const delivered = eventTriggerConfig.event as string[]
    for (const event of EVENT_FLOW_DEF.trigger_config.event_types) {
      expect(delivered).toContain(event)
    }
  })

  it("every node is a registered operation and runs the registered job", () => {
    for (const def of PRODUCT_CUSTOMS_FLOW_DEFS) {
      for (const op of def.operations) {
        expect([op.operation_type, operationRegistry.has(op.operation_type)]).toEqual([op.operation_type, true])
      }
      const inspect = def.operations.find((o) => o.operation_key === "inspect")!
      expect(inspect.operation_type).toBe("run_maintenance_job")
      expect((inspect.options as any).job_id).toBe(CUSTOMS_JOB_ID)
    }
    expect(getMaintenanceJob(CUSTOMS_JOB_ID)).toBe(fillProductCustomsFactsJob)
    expect(getMaintenanceJob("install-product-customs-flows")).toBe(installProductCustomsFlowsJob)
  })

  it("the event flow inspects the product in the event and branches on proposals", () => {
    const byKey = Object.fromEntries(EVENT_FLOW_DEF.operations.map((o) => [o.operation_key, o]))
    expect((byKey.inspect.options as any).params.product_id).toBe("{{ $trigger.payload.id }}")
    expect((byKey.needs_review.options as any).filter_rule).toEqual({ "inspect.proposed": { _gt: 0 } })
    expect(EVENT_FLOW_DEF.connections.map((c) => `${c.source_id}-${c.source_handle}->${c.target_id}`)).toEqual([
      "trigger-default->inspect",
      "inspect-default->needs_review",
      "needs_review-success->notify_review",
      "needs_review-failure->log_result",
    ])
  })

  it("the backfill flow is an hourly schedule over a bounded batch, with no product id", () => {
    expect(BACKFILL_FLOW_DEF.trigger_type).toBe("schedule")
    expect(BACKFILL_FLOW_DEF.trigger_config.cron).toBe("15 * * * *")
    const inspect = BACKFILL_FLOW_DEF.operations[0].options as any
    expect(inspect.params).toEqual({ limit: 40 })
    expect(inspect.dry_run).toBe(false)
  })

  it("canvas edges and connection rows agree, and node options match operation options", () => {
    for (const def of PRODUCT_CUSTOMS_FLOW_DEFS) {
      expect(def.connections.map((c) => `${c.source_id}->${c.target_id}`)).toEqual(
        def.canvas_state.edges.map((e) => `${e.source}->${e.target}`)
      )
      for (const op of def.operations) {
        const node = def.canvas_state.nodes.find((n) => n.id === op.operation_key)!
        expect((node.data as any).options).toBe(op.options)
      }
    }
  })

  const fakeService = (existing: Record<string, any>) => {
    const createCompleteFlow = jest.fn(async ({ flow }: any) => ({ id: `vflow_${flow.name.length}` }))
    const container = {
      resolve: () => ({
        listVisualFlows: async ({ name }: any) => (existing[name] ? [existing[name]] : []),
        createCompleteFlow,
      }),
    }
    return { container, createCompleteFlow }
  }

  it("is idempotent: creates what is missing, never a second copy", async () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {})
    const fresh = fakeService({})
    await seedProductCustomsFlow({ container: fresh.container })
    expect(fresh.createCompleteFlow).toHaveBeenCalledTimes(2)
    expect(fresh.createCompleteFlow.mock.calls.map((c) => c[0].flow.status)).toEqual(["inactive", "inactive"])

    const half = fakeService({ [EVENT_FLOW_DEF.name]: { id: "vflow_x", status: "active" } })
    await seedProductCustomsFlow({ container: half.container })
    expect(half.createCompleteFlow.mock.calls.map((c) => c[0].flow.name)).toEqual([BACKFILL_FLOW_DEF.name])
    log.mockRestore()
  })

  it("the install job previews without creating and skips flows that exist", async () => {
    const fresh = fakeService({})
    const preview = await installProductCustomsFlowsJob.run(fresh.container, { dry_run: true, params: {} })
    expect(fresh.createCompleteFlow).not.toHaveBeenCalled()
    expect(preview.changes).toHaveLength(2)
    expect(preview.applied).toBe(false)

    const both = fakeService({
      [EVENT_FLOW_DEF.name]: { id: "a", status: "inactive" },
      [BACKFILL_FLOW_DEF.name]: { id: "b", status: "inactive" },
    })
    const again = await installProductCustomsFlowsJob.run(both.container, { dry_run: false, params: {} })
    expect(both.createCompleteFlow).not.toHaveBeenCalled()
    expect(again.changes).toEqual([])
  })

  it("the flow's own nodes, run by the real operations, reach the job in preview and branch on proposals", async () => {
    // What the engine does for one event: run `inspect`, then `needs_review`.
    const product = { id: "prod_1", title: "Cotton Dhurrie", material: "Cotton", partners: [], variants: [] }
    const container = {
      resolve: () => ({
        graph: async ({ entity }: any) => ({ data: entity === "product" ? [product] : [] }),
        listSocialPlatforms: async () => [],
      }),
    } as any
    const dataChain: any = { $trigger: { payload: { id: "prod_1", dry_run: true } } }
    const ctx = { container, dataChain, flowId: "f", executionId: "e", operationId: "o", operationKey: "inspect" }
    const byKey = Object.fromEntries(EVENT_FLOW_DEF.operations.map((o) => [o.operation_key, o]))

    const inspect = await operationRegistry.get("run_maintenance_job")!.execute(byKey.inspect.options, ctx)
    expect(inspect.error).toBeUndefined()
    expect(inspect.data).toMatchObject({ job_id: CUSTOMS_JOB_ID, dry_run: true, inspected: 1, proposed: 1, written: 0 })
    dataChain.inspect = inspect.data

    const branch = await operationRegistry.get("condition")!.execute(byKey.needs_review.options, ctx)
    expect(branch.data._branch).toBe("success") // → notify_review

    dataChain.inspect = { ...inspect.data, proposed: 0 }
    const quiet = await operationRegistry.get("condition")!.execute(byKey.needs_review.options, ctx)
    expect(quiet.data._branch).toBe("failure") // → log_result
  })

  it("the job tolerates the blanks a flow passes when the trigger has no such field", async () => {
    // A schedule or an event without limit/cursor interpolates to undefined / "".
    const container = {
      resolve: () => ({ graph: async () => ({ data: [] }), listSocialPlatforms: async () => [] }),
    }
    const out = await fillProductCustomsFactsJob.run(container, {
      dry_run: true,
      params: { product_id: "prod_missing", limit: undefined, cursor: "", use_ai: "false" },
    })
    expect(out.summary).toMatch(/0 product\(s\) inspected/)
    await expect(
      fillProductCustomsFactsJob.run(container, { dry_run: true, params: { limit: "many" } })
    ).rejects.toThrow(/Invalid params/)
  })
})
