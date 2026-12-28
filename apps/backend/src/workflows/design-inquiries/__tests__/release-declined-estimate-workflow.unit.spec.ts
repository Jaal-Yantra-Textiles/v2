import { asValue } from "awilix"
import { ContainerRegistrationKeys, createMedusaContainer } from "@medusajs/framework/utils"

const cascade = jest.fn(async () => {
  throw new Error("cascade blew up")
})
jest.mock("../../production-runs/lib/cancel-production-run-cascade", () => ({
  cancelProductionRunCascade: (...a: any[]) => (cascade as any)(...a),
}))

import { DESIGN_INQUIRY_MODULE } from "../../../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { releaseDeclinedEstimateRunWorkflow } from "../release-declined-estimate-run"

/**
 * A maker declines a paid job: release, reopen, credit — then the run
 * cascade. When the cascade fails, nothing is left half done: the acceptance
 * (with its original time), the request status, the job, the credit and the
 * bill status all go back.
 */
function world(releaseWins = true) {
  const sql: { text: string; args: any[] }[] = []
  const calls: Record<string, any[]> = {}
  const log = (k: string, v: any) => (calls[k] ??= []).push(v)
  const pg = {
    raw: jest.fn(async (text: string, args: any[]) => {
      sql.push({ text, args })
      if (/returning id/.test(text)) return { rows: releaseWins ? [{ id: args[1] }] : [] }
      return { rows: [] }
    }),
  }
  const inquiries = {
    retrieveDesignInquiry: jest.fn(async () => ({ id: "dinq_1", status: "accepted" })),
    updateDesignInquiries: jest.fn(async (row: any) => log("inquiry", row)),
  }
  const bills = {
    retrievePurchaseBillJob: jest.fn(async () => ({ id: "pbjob_1", status: "sent", bill_id: "pbill_1", amount: 4800 })),
    retrievePurchaseBill: jest.fn(async () => ({ id: "pbill_1", status: "paid", total: 4800, payments: [], adjustments: [] })),
    updatePurchaseBillJobs: jest.fn(async (row: any) => log("job", row)),
    createPurchaseBillAdjustments: jest.fn(async (row: any) => ({ id: "adj_1", ...row })),
    deletePurchaseBillAdjustments: jest.fn(async (id: string) => log("deleteAdjustment", id)),
    updatePurchaseBills: jest.fn(async (row: any) => log("bill", row)),
  }
  const container = createMedusaContainer()
  container.register({
    [ContainerRegistrationKeys.PG_CONNECTION]: asValue(pg),
    [ContainerRegistrationKeys.LOGGER]: asValue({ info() {}, warn() {}, error() {} }),
    [DESIGN_INQUIRY_MODULE]: asValue(inquiries),
    [ORDER_INVENTORY_MODULE]: asValue(bills),
  })
  return { container, sql, calls }
}

const acceptedAt = "2026-12-20T10:00:00.000Z"
const input = {
  run_id: "run_m",
  cascade_run_id: "run_p",
  response_id: "dinqr_1",
  response_metadata: { note: "kept" },
  accepted_at: acceptedAt,
  inquiry_id: "dinq_1",
  job_id: "pbjob_1",
}

describe("releaseDeclinedEstimateRunWorkflow", () => {
  beforeEach(() => cascade.mockClear())

  it("a failed run cascade puts the acceptance, request, job, credit and bill back", async () => {
    const w = world()
    const out: any = await releaseDeclinedEstimateRunWorkflow(w.container).run({ input, throwOnError: false })
    expect(out.errors.map((e: any) => e.error?.message)).toEqual(["cascade blew up"])

    const restore = w.sql.find((q) => /production_run_id = \?, metadata/.test(q.text))
    expect(restore?.args).toEqual([acceptedAt, "run_m", JSON.stringify({ note: "kept" }), "dinqr_1"])
    expect(w.calls.inquiry).toEqual([
      { id: "dinq_1", status: "open" },
      { id: "dinq_1", status: "accepted" },
    ])
    expect(w.calls.job).toEqual([
      { id: "pbjob_1", status: "cancelled" },
      { id: "pbjob_1", status: "sent" },
    ])
    expect(w.calls.deleteAdjustment).toEqual(["adj_1"])
    expect(w.calls.bill.at(-1)).toEqual({ id: "pbill_1", status: "paid" })
  })

  it("an acceptance already released (a second decline) changes nothing and cancels nothing", async () => {
    const w = world(false)
    const out: any = await releaseDeclinedEstimateRunWorkflow(w.container).run({ input, throwOnError: false })
    expect(out.errors ?? []).toEqual([])
    expect(out.result.released).toBe(false)
    expect(w.calls.inquiry).toBeUndefined()
    expect(w.calls.job).toBeUndefined()
    expect(cascade).not.toHaveBeenCalled()
  })
})
