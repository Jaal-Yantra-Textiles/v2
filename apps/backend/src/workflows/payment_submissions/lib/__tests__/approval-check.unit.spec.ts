import { buildApprovalCheck } from "../approval-check"

/** Shapes and figures copied from live orders (read 2026-12-29). */
const DEVNATHLOOM = "inv_order_01FAKE00120000000000000012"
const TANGALIYA = "inv_order_01FAKE00280000000000000028"

const orderline = (id: string, quantity: number, price: number, received: number) => ({
  id,
  quantity,
  price,
  extra_cost: null,
  line_fulfillments: received ? [{ quantity_delta: received }] : [],
})
/** ₹88,885 ordered, ₹25,620 of it arrived. */
const devnathloom = (over: any = {}): any => ({
  total_price: 88885,
  payment_terms: "on_receipt",
  orderlines: [orderline("a", 61, 420, 61), orderline("b", 100, 632.65, 0)],
  internal_payments: [],
  ...over,
})
/** A ₹9,800 sample, fully received and paid in March, never claimed. */
const tangaliya = (over: any = {}): any => ({
  total_price: "9800",
  is_sample: true,
  orderlines: [orderline("a", 1, 3800, 1), orderline("b", 3, 2000, 3)],
  internal_payments: [{ id: "pay_1", amount: "9800", status: "Completed" }],
  ...over,
})

const check = (
  lines: Array<[string, number]>,
  orders: Record<string, any>,
  over: Partial<Parameters<typeof buildApprovalCheck>[0]> & { status?: string; extraItems?: any[] } = {}
) =>
  buildApprovalCheck({
    submission: {
      status: over.status ?? "Pending",
      currency: "inr",
      total_amount: lines.reduce((sum, [, amount]) => sum + amount, 0),
      items: [
        ...lines.map(([inventory_order_id, amount]) => ({ inventory_order_id, amount: String(amount) })),
        ...(over.extraItems ?? []),
      ],
    },
    orders: new Map(Object.entries(orders)),
    claims: over.claims ?? new Map(),
    paidForOthers: over.paidForOthers ?? new Map(),
    paidForThis: over.paidForThis ?? new Set(),
    amount_override: over.amount_override,
  })!

const codes = (result: { warnings: { code: string }[] }) => result.warnings.map((w) => w.code)

describe("buildApprovalCheck (#1712)", () => {
  it("warns that ₹25,670 is over the ₹25,620 allowed, and asks for a confirm", () => {
    const result = check([[DEVNATHLOOM, 25670]], { [DEVNATHLOOM]: devnathloom() })
    expect(result.orders[0]).toMatchObject({ claimed: 25670, allowed: 25620, order_total: 88885, recorded_paid: 0 })
    expect(codes(result)).toEqual(["over_limit"])
    expect(result.warnings[0].message).toContain(
      `${DEVNATHLOOM}: This claim is ₹25,670, but at most ₹25,620 can be billed now (₹50 over).`
    )
    expect(result.needs_confirmation).toBe(true)
  })

  it("warns that a ₹9,800 claim is on an order already paid ₹9,800, without calling it over", () => {
    const result = check([[TANGALIYA, 9800]], { [TANGALIYA]: tangaliya() })
    expect(result.orders[0]).toMatchObject({ claimed: 9800, allowed: 9800, recorded_paid: 9800, recorded_pending: 0 })
    expect(codes(result)).toEqual(["already_paid"])
    expect(result.warnings[0].message).toContain("Payments of ₹9,800 are already recorded on this order, which cover this whole claim")
    expect(result.needs_confirmation).toBe(false)
  })

  it("says part when payments cover part, and that they are not completed when they are not", () => {
    const result = check([[TANGALIYA, 9800]], {
      [TANGALIYA]: tangaliya({
        internal_payments: [
          { id: "pay_1", amount: 1000, status: "Completed" },
          { id: "pay_2", amount: 500, status: "Pending" },
          { id: "pay_3", amount: 7000, status: "Cancelled" },
        ],
      }),
    })
    expect(result.orders[0]).toMatchObject({ recorded_paid: 1500, recorded_pending: 500 })
    expect(result.warnings[0].message).toContain("₹1,500 are already recorded on this order, which cover part of this claim of ₹9,800")
    expect(result.warnings[0].message).toContain("₹500 of the order's payments is not completed yet")
  })

  it("says nothing on a clean claim, but still shows the figures", () => {
    const result = check([[DEVNATHLOOM, 25620]], { [DEVNATHLOOM]: devnathloom() })
    expect(result.orders[0]).toMatchObject({ claimed: 25620, allowed: 25620, recorded_paid: 0 })
    expect(result.warnings).toEqual([])
    expect(result.needs_confirmation).toBe(false)
  })

  it("weighs two orders separately, adding up lines on the same order", () => {
    const result = check(
      [[DEVNATHLOOM, 25000], [TANGALIYA, 9800], [DEVNATHLOOM, 670]],
      { [DEVNATHLOOM]: devnathloom(), [TANGALIYA]: tangaliya() }
    )
    expect(result.orders.map((o) => [o.claimed, o.warnings.map((w) => w.code)])).toEqual([
      [25670, ["over_limit"]],
      [9800, ["already_paid"]],
    ])
    expect(result.warnings.map((w) => w.message.split(":")[0])).toEqual([DEVNATHLOOM, TANGALIYA])
  })

  it("counts what other live claims hold, and says so", () => {
    const claims = new Map([[DEVNATHLOOM, { claimed_total: 25000, claims: [] }]])
    const result = check([[DEVNATHLOOM, 700]], { [DEVNATHLOOM]: devnathloom() }, { claims })
    expect(result.orders[0]).toMatchObject({ claimed_elsewhere: 25000, allowed: 620 })
    expect(result.warnings[0].message).toContain("Other claims already hold ₹25,000")
    expect(check([[DEVNATHLOOM, 620]], { [DEVNATHLOOM]: devnathloom() }, { claims }).warnings).toEqual([])
  })

  it("shows a payment that belongs to another claim, and does not warn about it", () => {
    const paidForOthers = new Map([["pay_1", Infinity]])
    const result = check([[TANGALIYA, 100]], { [TANGALIYA]: tangaliya() }, { paidForOthers })
    expect(result.orders[0]).toMatchObject({ recorded_paid: 9800, recorded_for_other_claims: 9800 })
    expect(result.warnings).toEqual([])
    // Only the stated share is theirs.
    const shared = check([[TANGALIYA, 9800]], { [TANGALIYA]: tangaliya() }, { paidForOthers: new Map([["pay_1", 6000]]) })
    expect(shared.warnings[0].message).toContain("₹3,800 are already recorded")
  })

  it("an approved or paid claim shows its figures, never asks, and is not warned about its own payment", () => {
    for (const status of ["Approved", "Paid"]) {
      const over = check([[DEVNATHLOOM, 25670]], { [DEVNATHLOOM]: devnathloom() }, { status })
      expect(codes(over)).toEqual(["over_limit"])
      expect(over.needs_confirmation).toBe(false)

      const own = { status, paidForThis: new Set(["pay_1"]) }
      expect(check([[TANGALIYA, 9800]], { [TANGALIYA]: tangaliya() }, own).warnings).toEqual([])
      // Money nobody linked to it is still worth a look.
      expect(codes(check([[TANGALIYA, 9800]], { [TANGALIYA]: tangaliya() }, { status }))).toEqual(["already_paid"])
    }
    // Before approval, a payment linked to the claim means it is already paid.
    expect(codes(check([[TANGALIYA, 9800]], { [TANGALIYA]: tangaliya() }, { paidForThis: new Set(["pay_1"]) }))).toEqual(["already_paid"])
  })

  it("checks the amount the reviewer typed", () => {
    const orders = { [DEVNATHLOOM]: devnathloom(), [TANGALIYA]: tangaliya({ internal_payments: [] }) }
    expect(check([[DEVNATHLOOM, 25670]], orders, { amount_override: 25620 }).needs_confirmation).toBe(false)
    expect(check([[DEVNATHLOOM, 25000]], orders, { amount_override: 25620.01 }).needs_confirmation).toBe(true)
    // Across two orders a typed amount cannot be split, only compared.
    const two: Array<[string, number]> = [[DEVNATHLOOM, 25620], [TANGALIYA, 9800]]
    const more = check(two, orders, { amount_override: 36000 })
    expect(codes(more)).toEqual(["pays_more_than_claim"])
    expect(more.warnings[0].message).toContain("₹36,000, is ₹580 more")
    expect(more.needs_confirmation).toBe(true)
    expect(check(two, orders, { amount_override: 100 }).warnings).toEqual([])
  })

  it("respects a stated paid-ahead note, and an order with no price", () => {
    const line = { inventory_order_id: DEVNATHLOOM, amount: 60000, cost_breakdown: { paid_ahead: true } }
    expect(check([], { [DEVNATHLOOM]: devnathloom() }, { extraItems: [line] }).warnings).toEqual([])
    const unpriced = check([[DEVNATHLOOM, 500]], { [DEVNATHLOOM]: devnathloom({ total_price: null }) })
    expect(unpriced.orders[0].allowed).toBeNull()
    expect(unpriced.warnings).toEqual([])
  })

  it("has nothing to say about a claim with no goods, or a rejected one", () => {
    expect(check([], {}, { extraItems: [{ design_id: "d", amount: 5 }] })).toBeNull()
    expect(check([[DEVNATHLOOM, 25670]], { [DEVNATHLOOM]: devnathloom() }, { status: "Rejected" })).toBeNull()
  })
})
