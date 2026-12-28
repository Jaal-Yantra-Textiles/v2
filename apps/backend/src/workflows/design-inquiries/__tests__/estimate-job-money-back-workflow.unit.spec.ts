import { asValue } from "awilix"
import { ContainerRegistrationKeys, createMedusaContainer, Modules } from "@medusajs/framework/utils"

jest.mock("../../inventory_orders/purchase-bill", () => ({
  cancelOpenBillPayment: jest.fn(async () => null),
}))

import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../../modules/payment_submissions"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import { TASKS_MODULE } from "../../../modules/tasks"
import { estimateJobMoneyBackWorkflow, runMoneyBack } from "../estimate-job-quality-check"

/**
 * The third failed check as a workflow: when a step after the record changes
 * fails, every change is put back — the job reopens, the stock returns, the
 * check row and the credit go, the task and bill get their old status, the
 * maker's payout is no longer rejected.
 */
function world(opts: { failRefundRead?: boolean; claimWins?: boolean } = {}) {
  const sql: { text: string; args: any[] }[] = []
  const calls: Record<string, any[]> = {}
  const log = (k: string, v: any) => (calls[k] ??= []).push(v)

  const pg = {
    raw: jest.fn(async (text: string, args: any[]) => {
      sql.push({ text, args })
      if (/status = 'cancelled'/.test(text) && /returning id/.test(text)) {
        return { rows: opts.claimWins === false ? [] : [{ id: args[0] }] }
      }
      return { rows: [] }
    }),
  }
  const bills = {
    createPurchaseBillJobChecks: jest.fn(async (row: any) => ({ id: "chk_1", ...row })),
    deletePurchaseBillJobChecks: jest.fn(async (id: string) => log("deleteCheck", id)),
    createPurchaseBillAdjustments: jest.fn(async (row: any) => ({ id: "adj_1", ...row })),
    deletePurchaseBillAdjustments: jest.fn(async (id: string) => log("deleteAdjustment", id)),
    retrievePurchaseBill: jest.fn(async (_id: string, cfg?: any) => {
      if (cfg?.relations && opts.failRefundRead && (calls.refundRead ??= []).push(1) > 1) {
        throw new Error("database went away")
      }
      return { id: "pbill_1", status: "paid", total: 4800, payments: [{ status: "captured", amount: 4800 }], adjustments: [] }
    }),
    updatePurchaseBills: jest.fn(async (row: any) => log("billStatus", row)),
  }
  const inventory = {
    listInventoryLevels: jest.fn(async () => [{ stocked_quantity: 6, reserved_quantity: 0 }]),
    adjustInventory: jest.fn(async (item: string, loc: string, qty: number) => log("adjust", [item, loc, qty])),
  }
  const runs = {
    retrieveProductionRun: jest.fn(async () => ({
      id: "run_1",
      design_id: "des_1",
      stocked_lines: [{ inventory_item_id: "iitem_1", location_id: "sloc_m", quantity: 6 }],
    })),
  }
  const tasks = {
    retrieveTask: jest.fn(async () => ({ id: "task_1", status: "pending" })),
    updateTasks: jest.fn(async (row: any) => log("task", row)),
  }
  const payouts = {
    listPaymentSubmissionItems: jest.fn(async () => [
      { production_run_ids: ["run_1"], submission: { id: "psub_1", status: "Pending", rejection_reason: null } },
    ]),
    updatePaymentSubmissions: jest.fn(async (row: any) => log("payout", row)),
  }

  const container = createMedusaContainer()
  container.register({
    [ContainerRegistrationKeys.PG_CONNECTION]: asValue(pg),
    [ContainerRegistrationKeys.LOGGER]: asValue({ info() {}, warn() {}, error() {} }),
    [ORDER_INVENTORY_MODULE]: asValue(bills),
    [Modules.INVENTORY]: asValue(inventory),
    [PRODUCTION_RUNS_MODULE]: asValue(runs),
    [TASKS_MODULE]: asValue(tasks),
    [PAYMENT_SUBMISSIONS_MODULE]: asValue(payouts),
  })
  return { container, sql, calls }
}

const input = {
  job_id: "pbjob_1",
  task_id: "task_1",
  bill_id: "pbill_1",
  run_id: "run_1",
  amount: 4800,
  notes: "Seams open",
  photos: null,
  decided_by: "prt_1",
  decided_by_type: "partner" as const,
}

describe("estimateJobMoneyBackWorkflow", () => {
  it("does every record change when nothing fails", async () => {
    const w = world()
    const { result } = await estimateJobMoneyBackWorkflow(w.container).run({ input })
    expect(result.rejected).toEqual(["psub_1"])
    expect(w.calls.adjust).toEqual([["iitem_1", "sloc_m", -6]])
    expect(w.calls.payout).toEqual([expect.objectContaining({ id: "psub_1", status: "Rejected" })])
    expect(w.calls.deleteCheck).toBeUndefined()
    expect(w.calls.deleteAdjustment).toBeUndefined()
  })

  it("a failure after the record changes puts every one of them back", async () => {
    const w = world({ failRefundRead: true })
    const { errors } = await runMoneyBack(w.container, input)
    expect(errors.map((e) => e.message)).toEqual([expect.stringMatching(/database went away/)])

    // job reopened: the conditional reverse of the claim
    const reopen = w.sql.find((q) => /status = 'sent'/.test(q.text))
    expect(reopen?.args).toEqual(["task_1", "pbjob_1"])
    // stock back: -6 then +6
    expect(w.calls.adjust).toEqual([
      ["iitem_1", "sloc_m", -6],
      ["iitem_1", "sloc_m", 6],
    ])
    expect(w.calls.deleteCheck).toEqual(["chk_1"])
    expect(w.calls.deleteAdjustment).toEqual(["adj_1"])
    // task: cancelled, then its old status
    expect(w.calls.task.at(-1)).toEqual({ id: "task_1", status: "pending" })
    // bill: its old status
    expect(w.calls.billStatus?.at(-1)).toEqual({ id: "pbill_1", status: "paid" })
    // payout: rejected, then back to Pending with no reason
    expect(w.calls.payout).toEqual([
      expect.objectContaining({ id: "psub_1", status: "Rejected" }),
      { id: "psub_1", status: "Pending", rejection_reason: null },
    ])
  })

  it("a lost claim (someone decided first) changes nothing at all", async () => {
    const w = world({ claimWins: false })
    const { errors } = await runMoneyBack(w.container, input)
    expect(errors[0]).toMatchObject({ type: "not_allowed", message: expect.stringMatching(/no open quality check/) })
    expect(w.sql.some((q) => /status = 'sent'/.test(q.text))).toBe(false)
    expect(w.calls.adjust).toBeUndefined()
    expect(w.calls.payout).toBeUndefined()
  })
})
