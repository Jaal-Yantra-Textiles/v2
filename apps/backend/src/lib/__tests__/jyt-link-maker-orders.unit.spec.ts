import {
  cancelMakerOrder,
  chargeShippedMakerOrder,
  depositPosition,
  linkDeposit,
  listMakerItems,
  makerOrderStatus,
  placeMakerOrder,
  priceMakerLines,
  recordDepositEntry,
  type DepositEntryRow,
  type LinkPaymentForFunding,
  type MakerItemRow,
  type MakerOrderDeps,
  type MakerOrderRow,
} from "../jyt-link-maker-orders"

const SILA = { partner_id: "ptr_sila", audience: "sila-api.example.com", api_url: "https://sila-api.example.com" }
const OTHER = { partner_id: "ptr_other", audience: "other-api.example.com", api_url: "https://other-api.example.com" }

const TO = { name: "Buyer", phone: "9000000002", address_1: "2 Road", city: "Pune", state: "MH", pincode: "411001" }

const ITEMS: MakerItemRow[] = [
  { id: "lmi_quilt", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_a", title: "Quilt", unit_price: 2000, courier_estimate: 200, status: "active" },
  { id: "lmi_scarf", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_a", title: "Scarf", unit_price: 500, status: "active" },
  { id: "lmi_bag", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_b", title: "Bag", unit_price: 800, status: "active" },
  { id: "lmi_paused", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_a", title: "Rug", unit_price: 900, status: "paused" },
  { id: "lmi_theirs", partner_id: "ptr_other", maker_partner_id: "ptr_maker_a", title: "Their shawl", unit_price: 100, status: "active" },
]

// Everything above the "seller pays the maker directly" block is about orders JYT pays for.
for (const item of ITEMS) item.paid_by = "jyt"
ITEMS.push(
  { id: "lmi_direct", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_c", title: "Direct shawl", unit_price: 1500, status: "active" },
  { id: "lmi_direct_2", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_c", title: "Direct stole", unit_price: 700, paid_by: "partner", status: "active" }
)

const matches = (row: any, filters: Record<string, unknown>) =>
  Object.entries(filters).every(([k, v]) => (Array.isArray(v) ? v.includes(row[k]) : row[k] === v))

function harness(opts: { creditLimit?: number } = {}) {
  const orders: MakerOrderRow[] = []
  const entries: DepositEntryRow[] = []
  const payments: LinkPaymentForFunding[] = [
    { txnid: "tx_jyt", partner_id: "ptr_sila", status: "captured", merchant: "jyt", amount: 3000, verified_amount: 3000 },
    { txnid: "tx_small", partner_id: "ptr_sila", status: "captured", merchant: "jyt", amount: 1000 },
    { txnid: "tx_pending", partner_id: "ptr_sila", status: "pending", merchant: "jyt", amount: 3000 },
    { txnid: "tx_own", partner_id: "ptr_sila", status: "captured", merchant: "partner", amount: 3000 },
    { txnid: "tx_theirs", partner_id: "ptr_other", status: "captured", merchant: "jyt", amount: 3000 },
  ]
  let tick = 0
  const deps: MakerOrderDeps = {
    items: { list: jest.fn(async (f: any) => ITEMS.filter((i) => matches(i, f))) },
    orders: {
      list: jest.fn(async (f: any) => orders.filter((o) => matches(o, f))),
      create: jest.fn(async (row: any) => {
        const r = { ...row, id: `lmo_${orders.length + 1}`, created_at: new Date(2026, 11, 26, 0, 0, ++tick) }
        orders.push(r)
        return r
      }),
      update: jest.fn(async (id: string, patch: any) => Object.assign(orders.find((o) => o.id === id)!, patch)),
    },
    entries: {
      list: jest.fn(async (f: any) => entries.filter((e) => matches(e, f))),
      create: jest.fn(async (row: any) => {
        const e = { ...row, id: `lde_${entries.length + 1}` }
        entries.push(e)
        return e
      }),
    },
    payment: jest.fn(async (partnerId: string, txnid: string) =>
      payments.find((p) => p.partner_id === partnerId && p.txnid === txnid) ?? null
    ),
    creditLimit: jest.fn(async () => opts.creditLimit ?? 0),
    lock: async (_key, fn) => fn(),
    env: {},
  }
  const pay = (amount: number, partnerId = "ptr_sila") =>
    recordDepositEntry(deps, partnerId, { kind: "deposit", amount, reason: "Bank transfer" })
  return { deps, orders, entries, pay }
}

const QUILT = { reference_id: "order_1", display_ref: "#1001", to: TO, lines: [{ item_id: "lmi_quilt", quantity: 1 }] }

describe("maker orders: prices come from the agreement on JYT", () => {
  it("prices lines from the agreement and holds one courier estimate per maker", () => {
    const groups = priceMakerLines("ptr_sila", ITEMS, [
      { item_id: "lmi_quilt", quantity: 2 },
      { item_id: "lmi_scarf", quantity: 1 },
      { item_id: "lmi_bag", quantity: 3 },
    ])
    const a = groups.find((g) => g.maker_partner_id === "ptr_maker_a")!
    const b = groups.find((g) => g.maker_partner_id === "ptr_maker_b")!
    expect(a).toMatchObject({ maker_pay: 4500, courier_estimate: 200, need: 4700 })
    expect(b).toMatchObject({ maker_pay: 2400, courier_estimate: 150, need: 2550 })
  })

  it("a price sent by the instance is never read", async () => {
    const h = harness()
    await h.pay(5000)
    const out = await placeMakerOrder(h.deps, SILA, {
      ...QUILT,
      lines: [{ item_id: "lmi_quilt", quantity: 1, unit_price: 1, amount: 1 } as any],
    })
    expect(out.orders[0]).toMatchObject({ maker_pay: 2000, needs: 2200 })
  })

  it("refuses another partner's agreement the same way as one that does not exist", async () => {
    const h = harness()
    await h.pay(5000)
    await expect(
      placeMakerOrder(h.deps, SILA, { ...QUILT, lines: [{ item_id: "lmi_theirs", quantity: 1 }] })
    ).rejects.toThrow("lmi_theirs is not one of your maker items.")
    await expect(
      placeMakerOrder(h.deps, SILA, { ...QUILT, lines: [{ item_id: "lmi_nope", quantity: 1 }] })
    ).rejects.toThrow("lmi_nope is not one of your maker items.")
    expect(h.orders).toHaveLength(0)
  })

  it("refuses a paused agreement", async () => {
    const h = harness()
    await h.pay(5000)
    await expect(
      placeMakerOrder(h.deps, SILA, { ...QUILT, lines: [{ item_id: "lmi_paused", quantity: 1 }] })
    ).rejects.toThrow(/paused/)
  })
})

describe("maker orders: paid, or it does not ship", () => {
  it("with no deposit the order waits and holds nothing", async () => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, QUILT)
    expect(out.orders[0]).toMatchObject({ status: "awaiting_funds", held_amount: 0, released_at: null })
    expect(out.deposit).toMatchObject({ balance: 0, held: 0, available: 0 })
  })

  it("a deposit that covers maker pay + courier releases it and holds the amount", async () => {
    const h = harness()
    await h.pay(2200)
    const out = await placeMakerOrder(h.deps, SILA, QUILT)
    expect(out.orders[0]).toMatchObject({ status: "released", held_amount: 2200 })
    expect(out.deposit).toMatchObject({ balance: 2200, held: 2200, available: 0 })
  })

  it("one rupee short is still short", async () => {
    const h = harness()
    await h.pay(2199)
    const out = await placeMakerOrder(h.deps, SILA, QUILT)
    expect(out.orders[0].status).toBe("awaiting_funds")
  })

  it("money held for one order cannot release a second", async () => {
    const h = harness()
    await h.pay(3000)
    await placeMakerOrder(h.deps, SILA, QUILT)
    const second = await placeMakerOrder(h.deps, SILA, { ...QUILT, reference_id: "order_2" })
    expect(second.orders[0].status).toBe("awaiting_funds")
    expect(second.deposit).toMatchObject({ balance: 3000, held: 2200, available: 800 })
  })

  it("a credit limit lets an order through below a zero balance", async () => {
    const h = harness({ creditLimit: 2500 })
    const out = await placeMakerOrder(h.deps, SILA, QUILT)
    expect(out.orders[0].status).toBe("released")
    expect(out.deposit).toMatchObject({ balance: 0, credit_limit: 2500, held: 2200, available: 300 })
  })

  it("recording a deposit releases waiting orders, oldest first, as far as the money goes", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, QUILT)
    await placeMakerOrder(h.deps, SILA, { ...QUILT, reference_id: "order_2" })
    const out = await h.pay(2500)
    expect(out.released.map((o) => o.reference_id)).toEqual(["order_1"])
    expect(h.orders.map((o) => o.status)).toEqual(["released", "awaiting_funds"])
    expect(out.deposit.available).toBe(300)
  })

  it("one partner's deposit never releases another partner's order", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, QUILT)
    await h.pay(9999, "ptr_other")
    expect(h.orders[0].status).toBe("awaiting_funds")
    expect((await linkDeposit(h.deps, SILA)).deposit.balance).toBe(0)
  })

  it("a deposit entry needs a reason and a deposit cannot be negative", async () => {
    const h = harness()
    await expect(recordDepositEntry(h.deps, "ptr_sila", { kind: "deposit", amount: 100, reason: " " })).rejects.toThrow(/what this money is for/)
    await expect(recordDepositEntry(h.deps, "ptr_sila", { kind: "deposit", amount: -100, reason: "x" })).rejects.toThrow(/adds money/)
    expect(h.entries).toHaveLength(0)
  })
})

describe("maker orders: a repeat send changes nothing", () => {
  it("the same order sent twice is one row and one hold", async () => {
    const h = harness()
    await h.pay(5000)
    await placeMakerOrder(h.deps, SILA, QUILT)
    const again = await placeMakerOrder(h.deps, SILA, QUILT)
    expect(h.orders).toHaveLength(1)
    expect(again.deposit).toMatchObject({ held: 2200, available: 2800 })
  })

  it("a waiting order re-sent after money arrived is released", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, QUILT)
    h.entries.push({ id: "lde_x", partner_id: "ptr_sila", kind: "deposit", amount: 2200, reason: "transfer" })
    const again = await placeMakerOrder(h.deps, SILA, QUILT)
    expect(again.orders[0].status).toBe("released")
  })

  it("lines for two makers become two rows, each funded on its own", async () => {
    const h = harness()
    await h.pay(2300)
    const out = await placeMakerOrder(h.deps, SILA, {
      ...QUILT,
      lines: [{ item_id: "lmi_quilt", quantity: 1 }, { item_id: "lmi_bag", quantity: 1 }],
    })
    expect(out.orders.map((o) => [o.maker_partner_id, o.status])).toEqual([
      ["ptr_maker_a", "released"],
      ["ptr_maker_b", "awaiting_funds"],
    ])
  })

  it("an edit before the maker accepts re-prices and re-holds, reusing its own hold", async () => {
    const h = harness()
    await h.pay(4200)
    await placeMakerOrder(h.deps, SILA, QUILT)
    const out = await placeMakerOrder(h.deps, SILA, { ...QUILT, lines: [{ item_id: "lmi_quilt", quantity: 2 }] })
    expect(out.orders[0]).toMatchObject({ status: "released", maker_pay: 4000, held_amount: 4200 })
    expect(out.deposit.available).toBe(0)
  })

  it("an edit the deposit cannot cover sends the order back to waiting and frees its hold", async () => {
    const h = harness()
    await h.pay(2200)
    await placeMakerOrder(h.deps, SILA, QUILT)
    const out = await placeMakerOrder(h.deps, SILA, { ...QUILT, lines: [{ item_id: "lmi_quilt", quantity: 3 }] })
    expect(out.orders[0]).toMatchObject({ status: "awaiting_funds", held_amount: 0, released_at: null })
    expect(out.deposit.available).toBe(2200)
  })

  it("after the maker accepts, a changed order is refused and nothing is written", async () => {
    const h = harness()
    await h.pay(9000)
    await placeMakerOrder(h.deps, SILA, QUILT)
    h.orders[0].status = "accepted"
    await expect(
      placeMakerOrder(h.deps, SILA, { ...QUILT, lines: [{ item_id: "lmi_quilt", quantity: 2 }] })
    ).rejects.toThrow(/already accepted/)
    expect(h.orders[0]).toMatchObject({ status: "accepted", maker_pay: 2000, held_amount: 2200 })
    // The unchanged order re-sent is still fine.
    const same = await placeMakerOrder(h.deps, SILA, QUILT)
    expect(same.orders[0].status).toBe("accepted")
  })

  it("a maker dropped from the order is cancelled, unless they already accepted", async () => {
    const h = harness()
    await h.pay(9000)
    const both = { ...QUILT, lines: [{ item_id: "lmi_quilt", quantity: 1 }, { item_id: "lmi_bag", quantity: 1 }] }
    await placeMakerOrder(h.deps, SILA, both)
    await placeMakerOrder(h.deps, SILA, QUILT)
    const bag = h.orders.find((o) => o.maker_partner_id === "ptr_maker_b")!
    expect(bag).toMatchObject({ status: "canceled", held_amount: 0 })

    const h2 = harness()
    await h2.pay(9000)
    await placeMakerOrder(h2.deps, SILA, both)
    h2.orders.find((o) => o.maker_partner_id === "ptr_maker_b")!.status = "accepted"
    await expect(placeMakerOrder(h2.deps, SILA, QUILT)).rejects.toThrow(/can no longer be removed/)
  })

  it("a cancelled order cannot be sent again", async () => {
    const h = harness()
    await h.pay(9000)
    await placeMakerOrder(h.deps, SILA, QUILT)
    await cancelMakerOrder(h.deps, SILA, "order_1")
    await expect(placeMakerOrder(h.deps, SILA, QUILT)).rejects.toThrow(/cancelled/)
  })
})

describe("maker orders: cancel", () => {
  it("frees the hold and lets a waiting order through", async () => {
    const h = harness()
    await h.pay(2200)
    await placeMakerOrder(h.deps, SILA, QUILT)
    await placeMakerOrder(h.deps, SILA, { ...QUILT, reference_id: "order_2" })
    const out = await cancelMakerOrder(h.deps, SILA, "order_1")
    expect(out.orders[0]).toMatchObject({ canceled: true, status: "canceled", held_amount: 0 })
    expect(h.orders[1].status).toBe("released")
  })

  it("a parcel with a label is not cancelled and keeps its hold", async () => {
    const h = harness()
    await h.pay(2200)
    await placeMakerOrder(h.deps, SILA, QUILT)
    h.orders[0].status = "label_booked"
    const out = await cancelMakerOrder(h.deps, SILA, "order_1")
    expect(out.orders[0]).toMatchObject({ canceled: false, status: "label_booked", held_amount: 2200 })
    expect(out.orders[0].reason).toMatch(/already booked/)
  })

  it("another partner's order reads as not found, for status and for cancel", async () => {
    const h = harness()
    await h.pay(2200)
    await placeMakerOrder(h.deps, SILA, QUILT)
    await expect(makerOrderStatus(h.deps, OTHER, "order_1")).rejects.toThrow(/No maker order/)
    await expect(cancelMakerOrder(h.deps, OTHER, "order_1")).rejects.toThrow(/No maker order/)
    expect(h.orders[0].status).toBe("released")
  })
})

describe("maker orders: charged once, when the parcel ships", () => {
  it("takes maker pay + the real courier cost and clears the hold", async () => {
    const h = harness()
    await h.pay(2200)
    await placeMakerOrder(h.deps, SILA, QUILT)
    h.orders[0].status = "label_booked"
    const out = await chargeShippedMakerOrder(h.deps, h.orders[0], { courierCost: 120 })
    expect(out.charged).toBe(true)
    expect(h.orders[0]).toMatchObject({ status: "shipped", held_amount: 0, charged_amount: 2120 })
    expect((await linkDeposit(h.deps, SILA)).deposit).toMatchObject({ balance: 80, held: 0, available: 80 })
  })

  it("with no known courier cost it takes the estimate that was held", async () => {
    const h = harness()
    await h.pay(2200)
    await placeMakerOrder(h.deps, SILA, QUILT)
    await chargeShippedMakerOrder(h.deps, h.orders[0])
    expect(h.orders[0].charged_amount).toBe(2200)
  })

  it("a second call charges nothing", async () => {
    const h = harness()
    await h.pay(2200)
    await placeMakerOrder(h.deps, SILA, QUILT)
    await chargeShippedMakerOrder(h.deps, h.orders[0])
    const again = await chargeShippedMakerOrder(h.deps, h.orders[0])
    expect(again.charged).toBe(false)
    expect(h.entries.filter((e) => e.kind === "charge")).toHaveLength(1)
  })

  it("an order still waiting for funds cannot be charged", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, QUILT)
    await expect(chargeShippedMakerOrder(h.deps, h.orders[0])).rejects.toThrow(/awaiting funds/)
    expect(h.entries).toHaveLength(0)
  })
})

describe("maker orders: what an instance can read", () => {
  it("lists only its own agreements", async () => {
    const h = harness()
    const out = await listMakerItems(h.deps, SILA)
    expect(out.items.map((i) => [i.id, i.paid_by])).toEqual([
      ["lmi_quilt", "jyt"],
      ["lmi_scarf", "jyt"],
      ["lmi_bag", "jyt"],
      ["lmi_paused", "jyt"],
      ["lmi_direct", "partner"],
      ["lmi_direct_2", "partner"],
    ])
  })

  it("depositPosition counts holds only for orders the maker has and has not shipped", () => {
    const p = depositPosition(
      [{ amount: 1000 }, { amount: -300 }],
      [
        { status: "released", held_amount: 100 },
        { status: "accepted", held_amount: 50 },
        { status: "label_booked", held_amount: 25 },
        { status: "awaiting_funds", held_amount: 999 },
        { status: "shipped", held_amount: 999 },
        { status: "canceled", held_amount: 999 },
      ],
      200
    )
    expect(p).toEqual({ currency_code: "inr", balance: 700, held: 175, credit_limit: 200, available: 725 })
  })
})

describe("maker orders: funded from a buyer payment JYT already holds", () => {
  it("a captured payment in JYT's account sets the maker's share aside and releases the order", async () => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, { ...QUILT, payment_txnid: "tx_jyt" })
    expect(out.payment).toEqual({ txnid: "tx_jyt", funded: 2200, reason: null, held_by_jyt: true })
    expect(out.orders[0].status).toBe("released")
    expect(h.entries[0]).toMatchObject({ kind: "deposit", amount: 2200, source_ref: "link_payment:tx_jyt" })
    // Only the maker's share moves, not the whole 3000.
    expect(out.deposit).toMatchObject({ balance: 2200, held: 2200, available: 0 })
  })

  it("a re-send does not fund twice", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, { ...QUILT, payment_txnid: "tx_jyt" })
    const again = await placeMakerOrder(h.deps, SILA, { ...QUILT, payment_txnid: "tx_jyt" })
    expect(again.payment).toMatchObject({ funded: 0 })
    expect(h.entries).toHaveLength(1)
    expect(again.deposit.balance).toBe(2200)
  })

  it("one payment named on two orders never funds more than was paid", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, { ...QUILT, payment_txnid: "tx_jyt" })
    const second = await placeMakerOrder(h.deps, SILA, { ...QUILT, reference_id: "order_2", payment_txnid: "tx_jyt" })
    expect(second.payment).toMatchObject({ funded: 0 })
    expect(second.orders[0].status).toBe("awaiting_funds")
    expect(h.entries.reduce((s, e) => s + Number(e.amount), 0)).toBeLessThanOrEqual(3000)
  })

  it("a payment smaller than the maker's share funds what it can and the order waits", async () => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, { ...QUILT, payment_txnid: "tx_small" })
    expect(out.payment).toMatchObject({ funded: 1000 })
    expect(out.payment!.reason).toMatch(/smaller/)
    expect(out.orders[0].status).toBe("awaiting_funds")
  })

  it.each([
    ["tx_pending", /not confirmed/],
    ["tx_own", /own PayU account/],
    ["tx_theirs", /no payment with that reference/],
    ["tx_made_up", /no payment with that reference/],
  ])("%s funds nothing and the order waits", async (txnid, why) => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, { ...QUILT, payment_txnid: txnid })
    expect(out.payment).toMatchObject({ funded: 0 })
    expect(out.payment!.reason).toMatch(why)
    expect(h.entries).toHaveLength(0)
    expect(out.orders[0].status).toBe("awaiting_funds")
  })
})

describe("maker orders: the seller pays the maker directly (the default)", () => {
  const DIRECT = { reference_id: "order_d", to: TO, lines: [{ item_id: "lmi_direct", quantity: 2 }] }

  it("needs only the courier cost on the deposit, not the maker's pay", async () => {
    const h = harness()
    await h.pay(150)
    const out = await placeMakerOrder(h.deps, SILA, DIRECT)
    expect(out.orders[0]).toMatchObject({
      status: "released",
      maker_paid_by: "partner",
      maker_pay: 3000,
      needs: 150,
      held_amount: 150,
    })
    expect(out.deposit).toMatchObject({ balance: 150, held: 150, available: 0 })
  })

  it("no balance, no label: it waits until the courier cost is covered", async () => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, DIRECT)
    expect(out.orders[0]).toMatchObject({ status: "awaiting_funds", needs: 150, held_amount: 0 })
    const paid = await h.pay(200)
    expect(paid.released.map((o) => o.reference_id)).toEqual(["order_d"])
    expect(h.orders[0]).toMatchObject({ status: "released", held_amount: 150 })
  })

  it("shipping it takes the real courier cost and never the maker's pay", async () => {
    const h = harness()
    await h.pay(10000)
    await placeMakerOrder(h.deps, SILA, DIRECT)
    h.orders[0].status = "label_booked"
    const out = await chargeShippedMakerOrder(h.deps, h.orders[0], { courierCost: 120 })
    expect(out).toMatchObject({ charged: true, order: { status: "shipped", charged_amount: 120, held_amount: 0 } })
    expect((await linkDeposit(h.deps, SILA)).deposit).toMatchObject({ balance: 9880, held: 0 })
    expect((await chargeShippedMakerOrder(h.deps, h.orders[0])).charged).toBe(false)
    expect(h.entries.filter((e) => e.kind === "charge")).toHaveLength(1)
  })

  it("but when JYT holds the buyer's payment, JYT pays: the share is set aside and charged on ship", async () => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, {
      ...DIRECT,
      lines: [{ item_id: "lmi_direct_2", quantity: 1 }],
      payment_txnid: "tx_jyt",
    })
    expect(out.orders[0]).toMatchObject({ status: "released", maker_paid_by: "jyt", needs: 850, held_amount: 850 })
    expect(out.payment).toMatchObject({ funded: 850, held_by_jyt: true })
    await chargeShippedMakerOrder(h.deps, h.orders[0])
    expect(h.orders[0]).toMatchObject({ status: "shipped", charged_amount: 850 })
  })

  it("a re-send without the payment reference does not turn a JYT-paid order back", async () => {
    const h = harness()
    const one = { ...DIRECT, lines: [{ item_id: "lmi_direct", quantity: 1 }] }
    await placeMakerOrder(h.deps, SILA, { ...one, payment_txnid: "tx_jyt" })
    const again = await placeMakerOrder(h.deps, SILA, one)
    expect(again.orders[0]).toMatchObject({ status: "released", maker_paid_by: "jyt", held_amount: 1650 })
  })

  it("a payment that went to the seller's own account leaves the maker's pay to the seller", async () => {
    const h = harness()
    await h.pay(150)
    const out = await placeMakerOrder(h.deps, SILA, { ...DIRECT, payment_txnid: "tx_own" })
    expect(out.payment).toMatchObject({ funded: 0, held_by_jyt: false })
    expect(out.orders[0]).toMatchObject({ status: "released", maker_paid_by: "partner", held_amount: 150 })
  })
})
