import { asValue } from "awilix"
import { ContainerRegistrationKeys, createMedusaContainer, Modules } from "@medusajs/framework/utils"

import { runJobShare } from "../../../lib/estimate-job-share"
import { DESIGN_INQUIRY_MODULE } from "../../../modules/design_inquiry"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { PARTNER_MODULE } from "../../../modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import { ESTIMATE_RUN_SOURCE } from "../estimate-job-constants"
import { splitJobForSwap, swapEstimateMakerWorkflow } from "../swap-estimate-maker"

describe("splitJobForSwap — the stalled maker is paid for what they made, the rest moves at the same rate", () => {
  it("splits 6 pieces, 2 made, ₹4,080 agreed", () => {
    expect(splitJobForSwap({ quantity: 6, made: 2, agreed_total: 4080 })).toEqual({
      made: 2,
      remaining: 4,
      old_amount: 1360,
      new_amount: 2720,
      unit_rate: 680,
    })
  })
  it("adds up to the agreed total even when it does not divide evenly", () => {
    const s = splitJobForSwap({ quantity: 7, made: 3, agreed_total: 1000 })
    expect(s.old_amount + s.new_amount).toBeCloseTo(1000, 2)
  })
  it("none made: everything moves; more than ordered is capped", () => {
    expect(splitJobForSwap({ quantity: 6, made: 0, agreed_total: 600 })).toMatchObject({ remaining: 6, old_amount: 0, new_amount: 600 })
    expect(splitJobForSwap({ quantity: 6, made: 9, agreed_total: 600 })).toMatchObject({ made: 6, remaining: 0 })
  })
})

describe("runJobShare — what part of the job a run covers", () => {
  it("is the run's quantity over the job's; 1 for an unswapped run or unknown sizes", () => {
    expect(runJobShare({ quantity: 2 }, { quantity: 6 })).toBeCloseTo(1 / 3)
    expect(runJobShare({ quantity: 6 }, { quantity: 6 })).toBe(1)
    expect(runJobShare({ quantity: null }, { quantity: 6 })).toBe(1)
    expect(runJobShare({ quantity: 9 }, { quantity: 6 })).toBe(1)
  })
})

/**
 * When the last step fails, the swap leaves nothing behind: the old run is
 * restored exactly, the new run deleted.
 */
describe("swapEstimateMakerWorkflow compensation", () => {
  function world(opts: { failResponse?: boolean } = {}) {
    const calls: Record<string, any[]> = {}
    const log = (k: string, v: any) => (calls[k] ??= []).push(v)
    const old = {
      id: "run_a",
      partner_id: "prt_a",
      parent_run_id: "run_p",
      design_id: "des_1",
      status: "in_progress",
      quantity: 6,
      produced_quantity: 2,
      partner_cost_estimate: 4080,
      cancelled_reason: null,
      updated_at: new Date(Date.now() - 11 * 86400000),
      metadata: { source: ESTIMATE_RUN_SOURCE, purchase_bill_job_id: "pbjob_1", producer_partner_id: "prt_p", design_inquiry_response_id: "dinqr_1" },
    }
    const runs = {
      retrieveProductionRun: jest.fn(async (id: string) => (id === "run_a" ? old : { id, partner_id: "prt_p", sub_partner_id: "prt_a", depends_on_run_ids: [] })),
      listProductionRuns: jest.fn(async () => []),
      updateProductionRuns: jest.fn(async (row: any) => log("runUpdate", row)),
      createProductionRuns: jest.fn(async (row: any) => ({ id: "run_b", ...row })),
      deleteProductionRuns: jest.fn(async (id: string) => log("runDelete", id)),
    }
    const bills = {
      retrievePurchaseBillJob: jest.fn(async () => ({ id: "pbjob_1", status: "sent", production_run_id: "run_a", maker_partner_id: "prt_a", quantity: 6 })),
      updatePurchaseBillJobs: jest.fn(async (row: any) => {
        if (!opts.failResponse) throw new Error("job write failed")
        log("jobUpdate", row)
      }),
    }
    const container = createMedusaContainer()
    container.register({
      [ContainerRegistrationKeys.LOGGER]: asValue({ info() {}, warn() {}, error() {} }),
      [ContainerRegistrationKeys.PG_CONNECTION]: asValue({ raw: async () => ({ rows: [] }) }),
      [PRODUCTION_RUNS_MODULE]: asValue(runs),
      [ORDER_INVENTORY_MODULE]: asValue(bills),
      [DESIGN_INQUIRY_MODULE]: asValue({
        updateDesignInquiryResponses: async () => {
          if (opts.failResponse) throw new Error("response write failed")
          return null
        },
      }),
      [FULLFILLED_ORDERS_MODULE]: asValue({ listGoodsTransfers: async () => [] }),
      [PARTNER_MODULE]: asValue({ retrievePartner: async (id: string) => ({ id, status: "active" }) }),
      [Modules.LOCKING]: asValue({
        acquire: async () => undefined,
        release: async () => true,
        execute: async (_k: any, fn: any) => fn(),
      }),
    })
    return { container, calls }
  }

  it("a failed re-point restores the old run exactly and deletes the new one", async () => {
    const w = world()
    const out: any = await swapEstimateMakerWorkflow(w.container).run({
      input: { run_id: "run_a", new_maker_id: "prt_b", actor_type: "admin", actor_id: "u_1", reason: "stalled" },
      throwOnError: false,
    })
    expect(out.errors.map((e: any) => e.error?.message)).toContain("job write failed")
    expect(w.calls.runDelete).toEqual(["run_b"])
    // shrunk to 2 at ₹1,360, then put back to 6 at ₹4,080 in progress
    expect(w.calls.runUpdate[0]).toMatchObject({ id: "run_a", quantity: 2, partner_cost_estimate: 1360 })
    expect(w.calls.runUpdate.at(-1)).toMatchObject({ id: "run_a", quantity: 6, partner_cost_estimate: 4080, status: "in_progress", cancelled_reason: null })
  })

  it("the re-point failing half-way puts the job back on the old run AND the old maker", async () => {
    const w = world({ failResponse: true })
    const out: any = await swapEstimateMakerWorkflow(w.container).run({
      input: { run_id: "run_a", new_maker_id: "prt_b", actor_type: "admin", actor_id: "u_1", reason: "stalled" },
      throwOnError: false,
    })
    expect(out.errors.map((e: any) => e.error?.message)).toContain("response write failed")
    // moved to the new maker first, then restored
    expect(w.calls.jobUpdate[0]).toMatchObject({ id: "pbjob_1", production_run_id: "run_b", maker_partner_id: "prt_b" })
    expect(w.calls.jobUpdate.at(-1)).toEqual({ id: "pbjob_1", production_run_id: "run_a", maker_partner_id: "prt_a" })
    expect(w.calls.runDelete).toEqual(["run_b"])
  })
})
