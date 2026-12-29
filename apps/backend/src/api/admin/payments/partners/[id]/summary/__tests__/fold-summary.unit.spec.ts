import { foldPartnerPaymentSummary } from "../fold-summary"

/**
 * Shaped on a real supplier position (figures changed): two older orders on
 * bills, two received orders never billed — which the ledger's `outstanding`
 * cannot see.
 */
const order = (id: string, date: string, extra: Record<string, any> = {}) => ({
  inventory_order_id: id,
  status: "Delivered",
  currency_code: "inr",
  order_date: date,
  payable_ceiling: 0,
  ordered_total: 0,
  receipts_total: 0,
  received_quantity: 0,
  claimed_total: 0,
  remaining: 0,
  amount: 0,
  payable: false,
  recorded_total: 0,
  ...extra,
})

describe("foldPartnerPaymentSummary", () => {
  it("shows received-but-unbilled orders as owed, beside what is left on bills", () => {
    const s = foldPartnerPaymentSummary({
      payouts: [
        { submission_id: "sep", status: "Draft", amount: 10000, settled_amount: 10000 },
        { submission_id: "oct", status: "Draft", amount: 20000, settled_amount: 15000 },
      ],
      items: [
        { id: "l1", submission_id: "sep", inventory_order_id: "SEP", amount: 10000 },
        { id: "l2", submission_id: "oct", inventory_order_id: "OCT", amount: 20000 },
      ],
      orders: [
        order("SEP", "2026-09-08", { payable_ceiling: 10500, ordered_total: 10000, receipts_total: 10000, claimed_total: 10500 }),
        order("OCT", "2026-10-16", { payable_ceiling: 20000, ordered_total: 19000, receipts_total: 19000, claimed_total: 20000 }),
        order("NOV", "2026-11-07", {
          payable_ceiling: 31500, ordered_total: 30000, receipts_total: 30000,
          remaining: 31500, billable_now: 31500, amount: 30000, payable: true,
        }),
        order("NOV25", "2026-11-25", {
          payable_ceiling: 4200.25, ordered_total: 4000, receipts_total: 4000,
          remaining: 4200.25, billable_now: 4200.25, amount: 4000, payable: true,
        }),
      ],
      ledger_outstanding: 5000,
    })

    const by = Object.fromEntries(s.inventory_orders.map((r) => [r.inventory_order_id, r]))
    expect(by.SEP).toMatchObject({ billed: 10000, paid: 10000, owed_now: 0, state: "paid" })
    expect(by.OCT).toMatchObject({ billed: 20000, paid: 15000, left_on_bills: 5000, state: "part_paid" })
    // Unbilled = what the payout screen offers (goods by receipts); a fully
    // received order may be billed up to its ceiling incl. tax.
    expect(by.NOV).toMatchObject({ billed: 0, unbilled: 30000, billable_up_to: 31500, owed_now: 30000, awaiting_receipt: 0, state: "unbilled" })
    expect(by.NOV25).toMatchObject({ unbilled: 4000, billable_up_to: 4200.25, state: "unbilled" })

    expect(s.totals.left_on_bills).toBe(5000)
    expect(s.totals.left_on_bills).toBe(s.totals.ledger_outstanding)
    expect(s.totals.unbilled).toBe(34000)
    expect(s.totals.unbilled_up_to).toBe(35700.25)
    expect(s.totals.owed_now).toBe(39000)
    // Oldest first.
    expect(s.inventory_orders.map((r) => r.inventory_order_id)).toEqual(["SEP", "OCT", "NOV", "NOV25"])
  })

  it("spreads one payout's money oldest order first, and credits after cash", () => {
    const s = foldPartnerPaymentSummary({
      payouts: [{ submission_id: "p", status: "Pending", amount: 300, settled_amount: 150, credited_amount: 50 }],
      items: [
        { id: "b", submission_id: "p", inventory_order_id: "NEW", amount: 100 },
        { id: "a", submission_id: "p", inventory_order_id: "OLD", amount: 200 },
      ],
      orders: [
        order("OLD", "2026-01-01", { claimed_total: 200 }),
        order("NEW", "2026-02-01", { claimed_total: 100 }),
      ],
    })
    const by = Object.fromEntries(s.inventory_orders.map((r) => [r.inventory_order_id, r]))
    expect(by.OLD).toMatchObject({ paid: 150, credited: 50, left_on_bills: 0, state: "paid" })
    expect(by.NEW).toMatchObject({ paid: 0, credited: 0, left_on_bills: 100, state: "unpaid" })
    expect(s.totals.left_on_bills).toBe(100)
  })

  it("counts a Paid payout in full and ignores a Rejected one", () => {
    const s = foldPartnerPaymentSummary({
      payouts: [
        { submission_id: "ok", status: "Paid", amount: 30000, settled_amount: 0 },
        { submission_id: "no", status: "Rejected", amount: 999 },
      ],
      items: [
        { id: "1", submission_id: "ok", inventory_order_id: "A", amount: 30000 },
        { id: "2", submission_id: "no", inventory_order_id: "A", amount: 999 },
      ],
      orders: [order("A", "2026-08-01")],
    })
    expect(s.inventory_orders[0]).toMatchObject({ billed: 30000, paid: 30000, state: "paid" })
  })

  it("keeps not-yet-counted goods out of owed, and bills only what arrived on a partial receipt", () => {
    const s = foldPartnerPaymentSummary({
      payouts: [],
      items: [],
      orders: [
        order("PENDING", "2026-12-01", { payable_ceiling: 5000, ordered_total: 5000, remaining: 5000, payable: false }),
        order("HALF", "2026-12-02", {
          payable_ceiling: 1050, ordered_total: 1000, receipts_total: 500,
          remaining: 1050, billable_now: 550, amount: 500, payable: true,
        }),
      ],
    })
    const by = Object.fromEntries(s.inventory_orders.map((r) => [r.inventory_order_id, r]))
    expect(by.PENDING).toMatchObject({ owed_now: 0, awaiting_receipt: 5000, state: "awaiting_receipt" })
    expect(by.HALF).toMatchObject({ unbilled: 500, billable_up_to: 550, awaiting_receipt: 500, owed_now: 500 })
    expect(s.totals.owed_now).toBe(500)
  })

  it("counts finished runs no payout bills yet as owed, beside billed work", () => {
    const s = foldPartnerPaymentSummary({
      payouts: [{ submission_id: "w", status: "Pending", amount: 1000, settled_amount: 400 }],
      items: [{ id: "d", submission_id: "w", source_type: "design", design_name: "Kurta", amount: 1000 }],
      orders: [],
      unbilled_runs: [
        { run_id: "run_1", label: "Shirt", amount: 2500 },
        { run_id: "run_0", label: "No price", amount: 0 },
      ],
      ledger_outstanding: 600,
    })
    expect(s.work).toHaveLength(2)
    expect(s.work[1]).toMatchObject({ run_id: "run_1", payout_id: null, unbilled: 2500, owed_now: 2500, state: "unbilled" })
    expect(s.totals.left_on_bills).toBe(600)
    expect(s.totals.unbilled).toBe(2500)
    expect(s.totals.owed_now).toBe(3100)
  })

  it("lists work lines (designs/runs) and keeps a payout's unlined gap so totals match the ledger", () => {
    const s = foldPartnerPaymentSummary({
      payouts: [{ submission_id: "w", status: "Pending", amount: 1200, settled_amount: 1000 }],
      items: [{ id: "d", submission_id: "w", source_type: "design", design_name: "Kurta", amount: 1000 }],
      orders: [],
      ledger_outstanding: 200,
    })
    expect(s.work).toHaveLength(2)
    expect(s.work[0]).toMatchObject({ label: "Kurta", paid: 1000, state: "paid" })
    expect(s.work[1]).toMatchObject({ kind: "unlined", billed: 200, owed_now: 200 })
    expect(s.totals.left_on_bills).toBe(200)
  })
})
