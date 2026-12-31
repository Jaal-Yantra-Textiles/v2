import { asValue } from "awilix"
import { ContainerRegistrationKeys, createMedusaContainer } from "@medusajs/framework/utils"

const cancelPending = jest.fn(async () => true)
jest.mock("../../../lib/payments/cancel-open-bill-payment", () => ({
  ...jest.requireActual("../../../lib/payments/cancel-open-bill-payment"),
  cancelPendingBillPayment: (...a: any[]) => (cancelPending as any)(...a),
}))

import { DESIGN_INQUIRY_MODULE } from "../../../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { withdrawEstimateAcceptanceWorkflow } from "../withdraw-estimate-acceptance"

/**
 * Withdrawing an accepted, unpaid estimate: when a later record change fails,
 * the job, the bill and the acceptance go back — and no pay link was
 * cancelled, because the outside calls come only after every record change.
 */
function world(failReopen: boolean) {
  const sql: { text: string; args: any[] }[] = []
  const calls: Record<string, any[]> = {}
  const log = (k: string, v: any) => (calls[k] ??= []).push(v)
  const acceptedAt = new Date("2026-12-20T10:00:00Z")
  // This job was paid for on its own: every read for fabric on its bill finds none.
  const noRows: any = new Proxy({}, {
    get: (_t, key) =>
      key === "then" ? (resolve: (rows: any[]) => void) => resolve([]) : () => noRows,
  })
  const pg = {
    transaction: jest.fn(async (work: (trx: any) => Promise<unknown>) => work(() => noRows)),
    raw: jest.fn(async (text: string, args: any[]) => {
      sql.push({ text, args })
      return { rows: /returning id/.test(text) ? [{ id: args[0] }] : [] }
    }),
  }
  const inquiries = {
    listDesignInquiries: jest.fn(async () => [
      { id: "dinq_1", status: "accepted", responses: [{ id: "dinqr_1", accepted_at: acceptedAt, production_run_id: null }] },
    ]),
    updateDesignInquiryResponses: jest.fn(async (row: any) => log("response", row)),
    updateDesignInquiries: jest.fn(async (row: any) => {
      log("inquiry", row)
      if (failReopen && row.status === "open") throw new Error("inquiry write failed")
    }),
  }
  const bills = {
    listPurchaseBillJobs: jest.fn(async () => [
      { id: "pbjob_1", status: "awaiting_payment", bill_id: "pbill_1", bill: { id: "pbill_1", status: "awaiting_payment", payments: [{ id: "pbpay_1", status: "pending", payu_invoice: null }] } },
    ]),
    updatePurchaseBills: jest.fn(async (row: any) => log("bill", row)),
    listPurchaseBillPayments: jest.fn(async () => []),
  }
  const container = createMedusaContainer()
  container.register({
    [ContainerRegistrationKeys.PG_CONNECTION]: asValue(pg),
    [ContainerRegistrationKeys.LOGGER]: asValue({ info() {}, warn() {}, error() {} }),
    [DESIGN_INQUIRY_MODULE]: asValue(inquiries),
    [ORDER_INVENTORY_MODULE]: asValue(bills),
  })
  return { container, sql, calls, acceptedAt, fabricChecked: pg.transaction }
}

const input = { producer_partner_id: "prt_p", design_id: "des_1", inquiry_id: "dinq_1" }

describe("withdrawEstimateAcceptanceWorkflow", () => {
  beforeEach(() => cancelPending.mockClear())

  it("withdraws fully, cancelling the pending pay link last", async () => {
    const w = world(false)
    const out: any = await withdrawEstimateAcceptanceWorkflow(w.container).run({ input, throwOnError: false })
    expect(out.errors ?? []).toEqual([])
    expect(w.calls.bill).toEqual([{ id: "pbill_1", status: "cancelled" }])
    expect(w.fabricChecked).toHaveBeenCalledTimes(1)
    expect(cancelPending).toHaveBeenCalledTimes(1)
  })

  it("a failed record change puts the job, bill and acceptance back and cancels no pay link", async () => {
    const w = world(true)
    const out: any = await withdrawEstimateAcceptanceWorkflow(w.container).run({ input, throwOnError: false })
    expect(out.errors.map((e: any) => e.error?.message)).toEqual(["inquiry write failed"])
    expect(w.sql.some((q) => /set status = 'awaiting_payment'/.test(q.text) && q.args[0] === "pbjob_1")).toBe(true)
    expect(w.calls.bill).toEqual([
      { id: "pbill_1", status: "cancelled" },
      { id: "pbill_1", status: "awaiting_payment" },
    ])
    expect(w.calls.response).toEqual([
      { id: "dinqr_1", accepted_at: null, production_run_id: null },
      { id: "dinqr_1", accepted_at: w.acceptedAt.toISOString(), production_run_id: null },
    ])
    expect(cancelPending).not.toHaveBeenCalled()
  })
})
