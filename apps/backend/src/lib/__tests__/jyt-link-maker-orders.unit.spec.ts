import {
  cancelMakerOrder,
  chargeShippedMakerOrder,
  creditDepositTopup,
  declineMakerOrder,
  makerPayHold,
  recordMakerOrderReturn,
  releaseMakerLabel,
  settleMakerOrderReturn,
  depositPosition,
  depositStatement,
  acceptMakerOrder,
  journaled,
  makerSideOrders,
  markMakerOrderProgress,
  monthKeyIST,
  recordMakerLabel,
  reserveMakerLabel,
  undoJournal,
  setCreditLimit,
  linkDeposit,
  listMakerItems,
  makerOrderStatus,
  placeMakerOrder,
  previewStockOrder,
  priceMakerLines,
  recordDepositEntry,
  type DepositEntryRow,
  type LinkPaymentForFunding,
  type MakerItemRow,
  type MakerOrderDeps,
  type MakerOrderRow,
} from "../jyt-link-maker-orders"
import { makerOrderAttention } from "../jyt-link-maker-items"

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
// ...and about parcels too heavy to be one of the month's included ones.
const HEAVY = 1500
ITEMS.push(
  { id: "lmi_direct", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_c", title: "Direct shawl", unit_price: 1500, status: "active" },
  { id: "lmi_direct_2", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_c", title: "Direct stole", unit_price: 700, paid_by: "partner", status: "active" }
)
for (const item of ITEMS) item.weight_grams = HEAVY
ITEMS.push(
  { id: "lmi_light", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_d", title: "Light scarf", unit_price: 400, weight_grams: 300, status: "active" },
  { id: "lmi_noweight", partner_id: "ptr_sila", maker_partner_id: "ptr_maker_e", title: "Unweighed", unit_price: 400, status: "active" }
)

const matches = (row: any, filters: Record<string, unknown>) =>
  Object.entries(filters).every(([k, v]) => (Array.isArray(v) ? v.includes(row[k]) : row[k] === v))

function harness(opts: { creditLimit?: number; house?: boolean } = {}) {
  const orders: MakerOrderRow[] = []
  const entries: DepositEntryRow[] = []
  const payments: LinkPaymentForFunding[] = [
    { txnid: "tx_jyt", partner_id: "ptr_sila", status: "captured", merchant: "jyt", amount: 3000, verified_amount: 3000 },
    { txnid: "tx_small", partner_id: "ptr_sila", status: "captured", merchant: "jyt", amount: 1000 },
    { txnid: "tx_pending", partner_id: "ptr_sila", status: "pending", merchant: "jyt", amount: 3000 },
    { txnid: "tx_own", partner_id: "ptr_sila", status: "captured", merchant: "partner", amount: 3000 },
    { txnid: "tx_theirs", partner_id: "ptr_other", status: "captured", merchant: "jyt", amount: 3000 },
    { txnid: "tx_topup", partner_id: "ptr_sila", status: "captured", merchant: "jyt", amount: 1000, verified_amount: 1000, metadata: { purpose: "deposit_topup" } },
  ]
  let tick = 0
  let limit = opts.creditLimit ?? 0
  let house = opts.house ?? false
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
      delete: jest.fn(async (ids: string[]) => {
        for (const id of ids) orders.splice(orders.findIndex((o) => o.id === id), 1)
      }),
    },
    entries: {
      list: jest.fn(async (f: any) => entries.filter((e) => matches(e, f))),
      create: jest.fn(async (row: any) => {
        const e = { ...row, id: `lde_${entries.length + 1}` }
        entries.push(e)
        return e
      }),
      delete: jest.fn(async (ids: string[]) => {
        for (const id of ids) entries.splice(entries.findIndex((e) => e.id === id), 1)
      }),
    },
    payment: jest.fn(async (partnerId: string, txnid: string) =>
      payments.find((p) => p.partner_id === partnerId && p.txnid === txnid) ?? null
    ),
    creditLimit: jest.fn(async () => limit),
    saveCreditLimit: jest.fn(async (_p: string, l: number) => {
      limit = l
    }),
    isHouse: jest.fn(async (p: string) => house && p === "ptr_sila"),
    saveHouse: jest.fn(async (_p: string, h: boolean) => {
      house = h
    }),
    lock: async (_key, fn) => fn(),
    // Pinned to the month the rows are created in, so the monthly count does not depend on today's date.
    now: () => new Date(2026, 11, 26, 12),
    env: {},
  }
  const pay = (amount: number, partnerId = "ptr_sila") =>
    recordDepositEntry(deps, partnerId, { kind: "deposit", amount, reason: "Bank transfer" })
  return { deps, orders, entries, pay, payments }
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
      ["lmi_light", "partner"],
      ["lmi_noweight", "partner"],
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
    expect(p).toEqual({ currency_code: "inr", balance: 700, held: 175, credit_limit: 200, available: 725, house: false })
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

describe("maker orders: included parcels (the monthly bill's allowance: 5 a month, up to 1 kg)", () => {
  const light = (n: number, quantity = 1) => ({ reference_id: `light_${n}`, to: TO, lines: [{ item_id: "lmi_light", quantity }] })

  it("a light parcel needs no balance at all and ships with no charge", async () => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, light(1))
    expect(out.orders[0]).toMatchObject({ status: "released", courier_included: true, needs: 0, held_amount: 0, weight_grams: 300 })
    const shipped = await chargeShippedMakerOrder(h.deps, h.orders[0], { courierCost: 90 })
    expect(shipped).toMatchObject({ charged: false, order: { status: "shipped", charged_amount: 0 } })
    expect(h.entries).toHaveLength(0)
    expect((await chargeShippedMakerOrder(h.deps, h.orders[0])).charged).toBe(false)
  })

  it("the sixth light parcel in a month is paid for", async () => {
    const h = harness()
    for (let n = 1; n <= 5; n++) await placeMakerOrder(h.deps, SILA, light(n))
    const sixth = await placeMakerOrder(h.deps, SILA, light(6))
    expect(h.orders.slice(0, 5).every((o) => o.courier_included)).toBe(true)
    expect(sixth.orders[0]).toMatchObject({ status: "awaiting_funds", courier_included: false, needs: 150 })
  })

  it("a cancelled parcel gives its place back, and last month's parcels do not count", async () => {
    const h = harness()
    for (let n = 1; n <= 5; n++) await placeMakerOrder(h.deps, SILA, light(n))
    await cancelMakerOrder(h.deps, SILA, "light_1")
    expect((await placeMakerOrder(h.deps, SILA, light(6))).orders[0].courier_included).toBe(true)

    const h2 = harness()
    for (let n = 1; n <= 5; n++) await placeMakerOrder(h2.deps, SILA, light(n))
    h2.deps.now = () => new Date(2027, 0, 15)
    expect((await placeMakerOrder(h2.deps, SILA, light(6))).orders[0].courier_included).toBe(true)
  })

  it("a re-send keeps its included place without taking a second", async () => {
    const h = harness()
    for (let n = 1; n <= 5; n++) await placeMakerOrder(h.deps, SILA, light(n))
    const again = await placeMakerOrder(h.deps, SILA, light(3))
    expect(again.orders[0].courier_included).toBe(true)
    expect(h.orders.filter((o) => o.courier_included)).toHaveLength(5)
  })

  it("over 1 kg is paid for and does not use up an included place", async () => {
    const h = harness()
    const heavy = await placeMakerOrder(h.deps, SILA, light(1, 4)) // 1.2 kg
    expect(heavy.orders[0]).toMatchObject({ courier_included: false, needs: 150, status: "awaiting_funds" })
    for (let n = 2; n <= 6; n++) await placeMakerOrder(h.deps, SILA, light(n))
    expect(h.orders.filter((o) => o.courier_included)).toHaveLength(5)
  })

  it("a parcel with no recorded weight counts as light", async () => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, { reference_id: "nw", to: TO, lines: [{ item_id: "lmi_noweight", quantity: 9 }] })
    expect(out.orders[0]).toMatchObject({ courier_included: true, weight_grams: null })
  })

  it("when JYT pays the maker, an included parcel holds the maker's pay only", async () => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, { ...light(1), payment_txnid: "tx_jyt" })
    expect(out.orders[0]).toMatchObject({ maker_paid_by: "jyt", courier_included: true, needs: 400, held_amount: 400 })
    await chargeShippedMakerOrder(h.deps, h.orders[0], { courierCost: 90 })
    expect(h.orders[0].charged_amount).toBe(400)
  })

  it("months are counted in India time", () => {
    expect(monthKeyIST("2026-12-31T18:29:59Z")).toBe("2026-12")
    expect(monthKeyIST("2026-12-31T18:30:00Z")).toBe("2027-01")
  })
})

describe("maker orders: adding to the deposit", () => {
  it("a confirmed PayU top-up is credited once and releases a waiting order", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, { reference_id: "order_d", to: TO, lines: [{ item_id: "lmi_direct", quantity: 1 }] })
    const topup = h.payments.find((p) => p.txnid === "tx_topup")!
    const out = await creditDepositTopup(h.deps, topup)
    expect(out).toMatchObject({ credited: 1000 })
    expect(out!.released.map((o) => o.reference_id)).toEqual(["order_d"])
    expect(h.entries[0]).toMatchObject({ kind: "deposit", amount: 1000, source_ref: "link_payment:tx_topup" })
    // The webhook and the instance's own verify both land here.
    expect(await creditDepositTopup(h.deps, topup)).toMatchObject({ credited: 0 })
    expect(h.entries).toHaveLength(1)
  })

  it.each([
    ["a buyer's payment", { metadata: null }],
    ["an unconfirmed top-up", { status: "pending" }],
    ["a top-up into the partner's own account", { merchant: "partner" }],
  ])("%s is not credited", async (_name, patch) => {
    const h = harness()
    const topup = { ...h.payments.find((p) => p.txnid === "tx_topup")!, ...patch }
    expect(await creditDepositTopup(h.deps, topup as any)).toBeNull()
    expect(h.entries).toHaveLength(0)
  })

  it("a top-up cannot be named as a buyer's payment to make JYT the payer", async () => {
    const h = harness()
    const out = await placeMakerOrder(h.deps, SILA, {
      reference_id: "order_d",
      to: TO,
      lines: [{ item_id: "lmi_direct", quantity: 1 }],
      payment_txnid: "tx_topup",
    })
    expect(out.payment).toMatchObject({ funded: 0, held_by_jyt: false })
    expect(out.payment!.reason).toMatch(/top-up/)
    expect(out.orders[0].maker_paid_by).toBe("partner")
  })

  it("raising the credit limit releases waiting orders; it cannot go below zero", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, QUILT)
    const out = await setCreditLimit(h.deps, "ptr_sila", { credit_limit: 2500, note: "Three months paid on time" })
    expect(out.released.map((o) => o.reference_id)).toEqual(["order_1"])
    expect(out.deposit).toMatchObject({ balance: 0, credit_limit: 2500, held: 2200, available: 300 })
    await expect(setCreditLimit(h.deps, "ptr_sila", { credit_limit: -1 })).rejects.toThrow(/below zero/)
  })

  it("the staff statement shows the position, movements newest first, and what is waiting", async () => {
    const h = harness()
    await h.pay(100)
    await h.pay(50)
    await placeMakerOrder(h.deps, SILA, QUILT)
    const st = await depositStatement(h.deps, "ptr_sila")
    expect(st.deposit).toMatchObject({ balance: 150, available: 150 })
    expect(st.entries.map((e) => e.amount)).toEqual([50, 100])
    expect(st.waiting.map((o) => o.reference_id)).toEqual(["order_1"])
  })
})

describe("maker orders: the real weight at shipping decides", () => {
  const light = (n: number) => ({ reference_id: `light_${n}`, to: TO, lines: [{ item_id: "lmi_light", quantity: 1 }] })

  it("an 'included' parcel that weighs over 1 kg is charged its courier cost, even with nothing held", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, light(1))
    expect(h.orders[0]).toMatchObject({ courier_included: true, held_amount: 0 })
    const out = await chargeShippedMakerOrder(h.deps, h.orders[0], { courierCost: 180, weightGrams: 1400 })
    expect(out.charged).toBe(true)
    expect(h.orders[0]).toMatchObject({ courier_included: false, weight_grams: 1400, charged_amount: 180 })
    // The balance goes below zero and shows it: the next paid order waits.
    expect((await linkDeposit(h.deps, SILA)).deposit).toMatchObject({ balance: -180, available: -180 })
    // Its included place is free again for the month.
    for (let n = 2; n <= 6; n++) await placeMakerOrder(h.deps, SILA, light(n))
    expect(h.orders.filter((o) => o.courier_included)).toHaveLength(5)
  })

  it("a parcel thought heavy that weighs in light takes an included place when one is left", async () => {
    const h = harness()
    await h.pay(150)
    await placeMakerOrder(h.deps, SILA, { reference_id: "order_d", to: TO, lines: [{ item_id: "lmi_direct", quantity: 1 }] })
    expect(h.orders[0]).toMatchObject({ courier_included: false, held_amount: 150 })
    const out = await chargeShippedMakerOrder(h.deps, h.orders[0], { courierCost: 90, weightGrams: 800 })
    expect(out.charged).toBe(false)
    expect(h.orders[0]).toMatchObject({ courier_included: true, weight_grams: 800, charged_amount: 0, held_amount: 0 })
    expect((await linkDeposit(h.deps, SILA)).deposit).toMatchObject({ balance: 150, held: 0, available: 150 })
  })

  it("...but not when the month's five are already taken", async () => {
    const h = harness()
    await h.pay(150)
    for (let n = 1; n <= 5; n++) await placeMakerOrder(h.deps, SILA, light(n))
    await placeMakerOrder(h.deps, SILA, { reference_id: "order_d", to: TO, lines: [{ item_id: "lmi_direct", quantity: 1 }] })
    const row = h.orders.find((o) => o.reference_id === "order_d")!
    await chargeShippedMakerOrder(h.deps, row, { courierCost: 90, weightGrams: 800 })
    expect(row).toMatchObject({ courier_included: false, charged_amount: 90 })
  })

  it("with no weight given, what was decided when the order was sent stands", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, light(1))
    await chargeShippedMakerOrder(h.deps, h.orders[0], { courierCost: 90 })
    expect(h.orders[0]).toMatchObject({ courier_included: true, weight_grams: 300, charged_amount: 0 })
  })
})

describe("maker orders: undo, as the workflows use it", () => {
  // An undo writes an explicit null where the row had no value: the same thing in the database.
  const snapshot = (h: ReturnType<typeof harness>) =>
    JSON.stringify({ orders: h.orders, entries: h.entries }, (_k, v) => (v === null ? undefined : v))

  it("a new order funded from a payment is undone completely: the row and the money it moved", async () => {
    const h = harness()
    const before = snapshot(h)
    const { deps, journal } = journaled(h.deps)
    await placeMakerOrder(deps, SILA, { ...QUILT, payment_txnid: "tx_jyt" })
    expect(journal).toMatchObject({ created_orders: ["lmo_1"], created_entries: ["lde_1"], orders_before: [] })
    await undoJournal(h.deps, journal)
    expect(snapshot(h)).toBe(before)
  })

  it("an edit is put back exactly: lines, pay, hold and status", async () => {
    const h = harness()
    await h.pay(9000)
    await placeMakerOrder(h.deps, SILA, QUILT)
    const before = snapshot(h)
    const { deps, journal } = journaled(h.deps)
    await placeMakerOrder(deps, SILA, { ...QUILT, lines: [{ item_id: "lmi_quilt", quantity: 3 }] })
    expect(h.orders[0]).toMatchObject({ maker_pay: 6000, held_amount: 6200 })
    await undoJournal(h.deps, journal)
    expect(snapshot(h)).toBe(before)
  })

  it("a deposit that released a waiting order: both are undone", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, QUILT)
    const before = snapshot(h)
    const { deps, journal } = journaled(h.deps)
    await recordDepositEntry(deps, "ptr_sila", { kind: "deposit", amount: 5000, reason: "transfer" })
    expect(h.orders[0].status).toBe("released")
    await undoJournal(h.deps, journal)
    expect(snapshot(h)).toBe(before)
    expect(h.orders[0]).toMatchObject({ status: "awaiting_funds", held_amount: 0, released_at: null })
  })

  it("a charge on shipping is undone: the order is held again and the ledger line is gone", async () => {
    const h = harness()
    await h.pay(2200)
    await placeMakerOrder(h.deps, SILA, QUILT)
    h.orders[0].status = "label_booked"
    const before = snapshot(h)
    const { deps, journal } = journaled(h.deps)
    await chargeShippedMakerOrder(deps, h.orders[0], { courierCost: 120, weightGrams: 1900 })
    await undoJournal(h.deps, journal)
    expect(snapshot(h)).toBe(before)
  })

  it("a credit limit change is put back", async () => {
    const h = harness({ creditLimit: 300 })
    const { deps, journal } = journaled(h.deps)
    await setCreditLimit(deps, "ptr_sila", { credit_limit: 5000 })
    expect(journal.credit_limit_before).toEqual({ partner_id: "ptr_sila", credit_limit: 300 })
    await undoJournal(h.deps, journal)
    expect(await h.deps.creditLimit("ptr_sila")).toBe(300)
  })

  it("a house flag change is put back", async () => {
    const h = harness()
    const { deps, journal } = journaled(h.deps)
    await setCreditLimit(deps, "ptr_sila", { credit_limit: 0, house: true })
    expect(await h.deps.isHouse!("ptr_sila")).toBe(true)
    expect(journal.house_before).toEqual({ partner_id: "ptr_sila", house: false })
    await undoJournal(h.deps, journal)
    expect(await h.deps.isHouse!("ptr_sila")).toBe(false)
  })

  it("an operation that fails half-way leaves a journal of what it had written", async () => {
    const h = harness()
    await h.pay(9000)
    const before = snapshot(h)
    const { deps, journal } = journaled(h.deps)
    let calls = 0
    const create = deps.orders.create
    deps.orders.create = async (row) => {
      if (++calls === 2) throw new Error("db down")
      return create(row)
    }
    await expect(
      placeMakerOrder(deps, SILA, { ...QUILT, lines: [{ item_id: "lmi_quilt", quantity: 1 }, { item_id: "lmi_bag", quantity: 1 }] })
    ).rejects.toThrow("db down")
    expect(h.orders).toHaveLength(1)
    await undoJournal(h.deps, journal)
    expect(snapshot(h)).toBe(before)
  })

  it("undoing nothing does nothing", async () => {
    const h = harness()
    await undoJournal(h.deps, null)
    await undoJournal(h.deps, journaled(h.deps).journal)
    expect(h.orders).toHaveLength(0)
  })
})

describe("maker orders: the maker's side", () => {
  // lmi_direct: the seller pays maker C directly; 1,500 g, so the courier (150 by default) is prepaid.
  const DIRECT = { reference_id: "order_d", display_ref: "#2001", to: TO, lines: [{ item_id: "lmi_direct", quantity: 1 }] }
  // lmi_light: 300 g for maker D, one of the month's included parcels.
  const LIGHT = { reference_id: "order_l", to: TO, lines: [{ item_id: "lmi_light", quantity: 1 }] }
  const LABEL = { carrier: "dtdc", awb: "D123", tracking_url: "https://t/D123", label_url: "https://l/D123", provider_refs: { ref: 1 } }

  it("a maker sees only their own orders, and only once the seller's money covers them", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, DIRECT)
    expect(await makerSideOrders(h.deps, "ptr_maker_c")).toEqual([])
    await h.pay(150)
    expect((await makerSideOrders(h.deps, "ptr_maker_c")).map((o) => o.status)).toEqual(["released"])
    expect(await makerSideOrders(h.deps, "ptr_maker_a")).toEqual([])
    await cancelMakerOrder(h.deps, SILA, "order_d")
    expect(await makerSideOrders(h.deps, "ptr_maker_c")).toEqual([])
  })

  it("accepting is the maker's, once: another maker and a waiting order read as not found", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, DIRECT)
    await expect(acceptMakerOrder(h.deps, "ptr_maker_c", "lmo_1")).rejects.toThrow("Shipment not found")
    await h.pay(150)
    await expect(acceptMakerOrder(h.deps, "ptr_maker_a", "lmo_1")).rejects.toThrow("Shipment not found")
    const accepted = await acceptMakerOrder(h.deps, "ptr_maker_c", "lmo_1")
    expect(accepted).toMatchObject({ status: "accepted" })
    const at = accepted.accepted_at
    expect((await acceptMakerOrder(h.deps, "ptr_maker_c", "lmo_1")).accepted_at).toBe(at)
    // Once accepted the seller can no longer change the lines.
    await expect(
      placeMakerOrder(h.deps, SILA, { ...DIRECT, lines: [{ item_id: "lmi_direct", quantity: 2 }] })
    ).rejects.toThrow()
  })

  describe("before a label: no balance, no label", () => {
    it("a courier quote above what was held is set aside when the balance has it", async () => {
      const h = harness()
      await h.pay(500)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      expect(h.orders[0].held_amount).toBe(150)
      const out = await reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", weightGrams: 1800, courierQuote: 180 })
      expect(out).toMatchObject({ set_aside: 180, courier_included: false })
      expect(h.orders[0]).toMatchObject({ held_amount: 180, weight_grams: 1800, status: "released" })
    })

    it("is refused when the balance does not cover the dearer parcel, and nothing changes", async () => {
      const h = harness()
      await h.pay(150)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      const before = JSON.stringify(h.orders)
      await expect(
        reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", weightGrams: 1800, courierQuote: 400 })
      ).rejects.toThrow(/balance with JYT does not cover/)
      expect(JSON.stringify(h.orders)).toBe(before)
    })

    it("an included parcel that weighs in heavy needs the courier paid: refused with no balance, set aside with one", async () => {
      const h = harness()
      await placeMakerOrder(h.deps, SILA, LIGHT)
      expect(h.orders[0]).toMatchObject({ status: "released", courier_included: true, held_amount: 0 })
      await expect(
        reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_d", weightGrams: 1400, courierQuote: 160 })
      ).rejects.toThrow(/balance with JYT does not cover/)
      await h.pay(200)
      const out = await reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_d", weightGrams: 1400, courierQuote: 160 })
      expect(out).toMatchObject({ set_aside: 160, courier_included: false })
    })

    it("an included parcel that really is light needs nothing", async () => {
      const h = harness()
      await placeMakerOrder(h.deps, SILA, LIGHT)
      const out = await reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_d", weightGrams: 450, courierQuote: 90 })
      expect(out).toMatchObject({ set_aside: 0, courier_included: true })
    })

    it("with no quote the estimate that was held stands", async () => {
      const h = harness()
      await h.pay(150)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      const out = await reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", weightGrams: 1800, courierQuote: null })
      expect(out.set_aside).toBe(150)
    })

    it("only the order's own maker, only before a label, only with a weight", async () => {
      const h = harness()
      await h.pay(500)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      await expect(
        reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_a", weightGrams: 500 })
      ).rejects.toThrow("Shipment not found")
      await expect(
        reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", weightGrams: 0 })
      ).rejects.toThrow(/weight/)
      h.orders[0].status = "label_booked"
      await expect(
        reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", weightGrams: 500 })
      ).rejects.toThrow(/already booked/)
    })
  })

  describe("the label is booked", () => {
    it("seller pays the maker: the label is the maker's word they were paid, and only the real courier cost is charged", async () => {
      const h = harness()
      await h.pay(500)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      await reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", weightGrams: 1800, courierQuote: 180 })
      const out = await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 172.5, weight_grams: 1800 })
      expect(out.charged).toBe(true)
      expect(h.orders[0]).toMatchObject({
        status: "label_booked",
        carrier: "dtdc",
        awb: "D123",
        held_amount: 0,
        charged_amount: 172.5,
      })
      expect(h.orders[0].maker_paid_confirmed_at).toBeTruthy()
      expect(h.orders[0].accepted_at).toBeTruthy()
      expect(h.orders[0].shipped_at ?? null).toBeNull()
      expect(h.orders[0].metadata?.label).toMatchObject({ label_url: "https://l/D123", provider_refs: { ref: 1 }, courier_cost: 172.5 })
      expect(h.entries.filter((e) => e.kind === "charge").map((e) => e.amount)).toEqual([-172.5])
      expect((await linkDeposit(h.deps, SILA)).deposit).toMatchObject({ balance: 327.5, held: 0, available: 327.5 })
    })

    it("recorded twice, it is charged once", async () => {
      const h = harness()
      await h.pay(500)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 170, weight_grams: 1800 })
      const again = await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 170, weight_grams: 1800 })
      expect(again.charged).toBe(false)
      expect(h.entries.filter((e) => e.kind === "charge")).toHaveLength(1)
    })

    it("JYT pays the maker: the maker's pay and the courier are charged, and nothing claims the seller paid", async () => {
      const h = harness()
      await h.pay(3000)
      await placeMakerOrder(h.deps, SILA, QUILT)
      await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 210, weight_grams: 1500 })
      expect(h.orders[0]).toMatchObject({ status: "label_booked", charged_amount: 2210 })
      expect(h.orders[0].maker_paid_confirmed_at ?? null).toBeNull()
    })

    it("an included light parcel the seller paid the maker for costs the seller nothing", async () => {
      const h = harness()
      await placeMakerOrder(h.deps, SILA, LIGHT)
      const out = await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 80, weight_grams: 400 })
      expect(out.charged).toBe(false)
      expect(h.orders[0]).toMatchObject({ status: "label_booked", charged_amount: 0, courier_included: true })
      expect(h.entries).toHaveLength(0)
      expect((await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 80, weight_grams: 400 })).charged).toBe(false)
    })

    it("is undone whole: the label, the confirmation and the charge", async () => {
      const h = harness()
      await h.pay(500)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      const snap = () => JSON.stringify({ o: h.orders, e: h.entries }, (_k, v) => (v === null ? undefined : v))
      const before = snap()
      const { deps, journal } = journaled(h.deps)
      await reserveMakerLabel(deps, h.orders[0], { makerPartnerId: "ptr_maker_c", weightGrams: 1800, courierQuote: 180 })
      await recordMakerLabel(deps, h.orders[0], { ...LABEL, courier_cost: 180, weight_grams: 1800 })
      expect(snap()).not.toBe(before)
      await undoJournal(h.deps, journal)
      expect(snap()).toBe(before)
    })
  })

  it("the carrier's word moves a booked parcel forward only, and moves no money", async () => {
    const h = harness()
    await h.pay(500)
    await placeMakerOrder(h.deps, SILA, DIRECT)
    expect((await markMakerOrderProgress(h.deps, h.orders[0], "shipped")).status).toBe("released")
    await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 170, weight_grams: 1800 })
    const entries = h.entries.length
    expect((await markMakerOrderProgress(h.deps, h.orders[0], "pending")).status).toBe("label_booked")
    expect(await markMakerOrderProgress(h.deps, h.orders[0], "shipped")).toMatchObject({ status: "shipped" })
    expect(h.orders[0].shipped_at).toBeTruthy()
    expect(await markMakerOrderProgress(h.deps, h.orders[0], "delivered")).toMatchObject({ status: "delivered" })
    expect((await markMakerOrderProgress(h.deps, h.orders[0], "shipped")).status).toBe("delivered")
    expect(h.entries).toHaveLength(entries)
  })

  it("a parcel delivered before it was ever seen in transit still gets a shipped date", async () => {
    const h = harness()
    await h.pay(500)
    await placeMakerOrder(h.deps, SILA, DIRECT)
    await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 170, weight_grams: 1800 })
    await markMakerOrderProgress(h.deps, h.orders[0], "delivered")
    expect(h.orders[0]).toMatchObject({ status: "delivered" })
    expect(h.orders[0].shipped_at).toBeTruthy()
    expect(h.orders[0].delivered_at).toBeTruthy()
  })
})

describe("maker orders: when it does not go to plan", () => {
  const DIRECT = { reference_id: "order_d", display_ref: "#2001", to: TO, lines: [{ item_id: "lmi_direct", quantity: 1 }] }
  const LABEL = { carrier: "dtdc", awb: "D123", tracking_url: "https://t/D123", label_url: "https://l/D123", provider_refs: { ref: 1 } }
  const balance = async (h: ReturnType<typeof harness>) => (await linkDeposit(h.deps, SILA)).deposit

  describe("the maker says no", () => {
    it("closes the order with the reason, frees what it held, and lets a waiting order through", async () => {
      const h = harness()
      await h.pay(150)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      await placeMakerOrder(h.deps, SILA, { ...DIRECT, reference_id: "order_e" })
      expect(h.orders.map((o) => o.status)).toEqual(["released", "awaiting_funds"])
      const out = await declineMakerOrder(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", reason: "Out of stock" })
      expect(out.declined).toBe(true)
      expect(h.orders[0]).toMatchObject({ status: "canceled", held_amount: 0, decline_reason: "Out of stock" })
      expect(h.orders[0].declined_at).toBeTruthy()
      expect(out.released.map((o) => o.id)).toEqual(["lmo_2"])
      expect(await makerSideOrders(h.deps, "ptr_maker_c")).toHaveLength(1)
      // Said twice, it changes nothing.
      expect((await declineMakerOrder(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", reason: "Again" })).declined).toBe(false)
      expect(h.orders[0].decline_reason).toBe("Out of stock")
    })

    it("needs a reason, is the maker's own, and is too late once a label is booked", async () => {
      const h = harness()
      await h.pay(500)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      await expect(declineMakerOrder(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", reason: " " })).rejects.toThrow(/why/)
      await expect(declineMakerOrder(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_a", reason: "No" })).rejects.toThrow("Shipment not found")
      await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 170, weight_grams: 1800 })
      await expect(declineMakerOrder(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", reason: "No" })).rejects.toThrow(/Cancel the label first/)
    })

    it("JYT staff say it for a silent maker, and that is written on the order", async () => {
      const h = harness()
      await h.pay(150)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      await declineMakerOrder(h.deps, h.orders[0], { reason: "Maker did not answer in 3 days", by: "user_staff" })
      expect(h.orders[0].metadata?.staff_actions).toEqual([
        expect.objectContaining({ action: "decline", by: "user_staff", note: "Maker did not answer in 3 days" }),
      ])
      const h2 = harness()
      await h2.pay(150)
      await placeMakerOrder(h2.deps, SILA, DIRECT)
      await acceptMakerOrder(h2.deps, "ptr_maker_c", "lmo_1", { by: "user_staff" })
      expect(h2.orders[0]).toMatchObject({ status: "accepted" })
      expect(h2.orders[0].metadata?.staff_actions?.[0]).toMatchObject({ action: "accept", by: "user_staff" })
    })

    it("an order waiting for money was never the maker's to decline", async () => {
      const h = harness()
      await placeMakerOrder(h.deps, SILA, DIRECT)
      await expect(declineMakerOrder(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", reason: "No" })).rejects.toThrow("Shipment not found")
    })
  })

  describe("a booked label is cancelled", () => {
    const booked = async () => {
      const h = harness()
      await h.pay(500)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      await reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", weightGrams: 1800, courierQuote: 180 })
      await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 172.5, weight_grams: 1800 })
      return h
    }

    it("the charge goes back and is set aside again; the order waits for a new label", async () => {
      const h = await booked()
      expect(await balance(h)).toMatchObject({ balance: 327.5, held: 0, available: 327.5 })
      const out = await releaseMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c" })
      expect(out).toMatchObject({ refunded: 172.5, label: { carrier: "dtdc", awb: "D123", provider_refs: { ref: 1 } } })
      expect(h.orders[0]).toMatchObject({ status: "accepted", held_amount: 172.5, charged_amount: null, awb: null, carrier: null })
      expect(h.orders[0].metadata?.label).toBeNull()
      expect(h.orders[0].metadata?.canceled_labels).toEqual([expect.objectContaining({ awb: "D123", refunded: 172.5 })])
      expect(await balance(h)).toMatchObject({ balance: 500, held: 172.5, available: 327.5 })
      // The maker was paid; a cancelled label does not take that back.
      expect(h.orders[0].maker_paid_confirmed_at).toBeTruthy()
    })

    it("a second label is charged again, once", async () => {
      const h = await booked()
      await releaseMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c" })
      await reserveMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c", weightGrams: 1200, courierQuote: 95 })
      const again = await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, awb: "D456", courier_cost: 95, weight_grams: 1200 })
      expect(again.charged).toBe(true)
      expect(h.orders[0]).toMatchObject({ status: "label_booked", awb: "D456", charged_amount: 95, held_amount: 0 })
      expect(h.entries.map((e) => [e.kind, e.amount])).toEqual([
        ["deposit", 500],
        ["charge", -172.5],
        ["refund", 172.5],
        ["charge", -95],
      ])
      expect(await balance(h)).toMatchObject({ balance: 405, held: 0 })
      expect((await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, awb: "D456", courier_cost: 95 })).charged).toBe(false)
    })

    it("not without a label, not once the courier has the parcel, not by another maker", async () => {
      const h = await booked()
      await expect(releaseMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_a" })).rejects.toThrow("Shipment not found")
      await markMakerOrderProgress(h.deps, h.orders[0], "shipped")
      await expect(releaseMakerLabel(h.deps, h.orders[0], { makerPartnerId: "ptr_maker_c" })).rejects.toThrow(/before pickup/)
      const h2 = harness()
      await h2.pay(500)
      await placeMakerOrder(h2.deps, SILA, DIRECT)
      await expect(releaseMakerLabel(h2.deps, h2.orders[0], {})).rejects.toThrow(/No label/)
    })

    it("is undone whole when the courier will not cancel", async () => {
      const h = await booked()
      const snap = () => JSON.stringify({ o: h.orders, e: h.entries }, (_k, v) => (v === null ? undefined : v))
      const before = snap()
      const { deps, journal } = journaled(h.deps)
      await releaseMakerLabel(deps, h.orders[0], { by: "user_staff", reason: "Wrong weight" })
      expect(snap()).not.toBe(before)
      await undoJournal(h.deps, journal)
      expect(snap()).toBe(before)
    })
  })

  describe("the parcel comes back", () => {
    const shipped = async (item: typeof DIRECT = DIRECT, deposit = 500) => {
      const h = harness()
      await h.pay(deposit)
      await placeMakerOrder(h.deps, SILA, item)
      await recordMakerLabel(h.deps, h.orders[0], { ...LABEL, courier_cost: 170, weight_grams: 1800 })
      await markMakerOrderProgress(h.deps, h.orders[0], "shipped")
      return h
    }

    it("the courier's word 'returning' marks it once and moves no money", async () => {
      const h = await shipped()
      const entries = h.entries.length
      const after = await markMakerOrderProgress(h.deps, h.orders[0], "rto")
      expect(after).toMatchObject({ status: "returned", return_kind: "rto" })
      expect(after.returned_at).toBeTruthy()
      expect(h.entries).toHaveLength(entries)
      // Later tracking words change nothing.
      expect((await markMakerOrderProgress(h.deps, h.orders[0], "delivered")).status).toBe("returned")
      expect((await recordMakerOrderReturn(h.deps, h.orders[0], { kind: "rto" })).recorded).toBe(false)
    })

    it("a buyer can only return what was sent", async () => {
      const h = harness()
      await h.pay(500)
      await placeMakerOrder(h.deps, SILA, DIRECT)
      await expect(recordMakerOrderReturn(h.deps, h.orders[0], { kind: "buyer_return" })).rejects.toThrow(/sent/)
      const s = await shipped()
      await markMakerOrderProgress(s.deps, s.orders[0], "delivered")
      const out = await recordMakerOrderReturn(s.deps, s.orders[0], { kind: "buyer_return", reason: "Wrong colour" })
      expect(out.order).toMatchObject({ status: "returned", return_kind: "buyer_return", return_reason: "Wrong colour" })
    })

    it("settling charges the return courier to the seller, once", async () => {
      const h = await shipped()
      await markMakerOrderProgress(h.deps, h.orders[0], "rto")
      await expect(settleMakerOrderReturn(h.deps, h.orders[0], { returnCourier: -1 })).rejects.toThrow(/below zero/)
      const out = await settleMakerOrderReturn(h.deps, h.orders[0], { returnCourier: 140, note: "DTDC RTO", by: "user_staff" })
      expect(out.order).toMatchObject({ return_charge: 140, maker_pay_refunded: false })
      expect(out.order.return_settled_at).toBeTruthy()
      expect(out.deposit).toMatchObject({ balance: 190 })
      expect(h.entries[h.entries.length - 1]).toMatchObject({ kind: "charge", amount: -140, source_ref: "maker_return:lmo_1", created_by: "user_staff" })
      await expect(settleMakerOrderReturn(h.deps, h.orders[0], { returnCourier: 140 })).rejects.toThrow(/already settled/)
    })

    it("an order that has not come back cannot be settled", async () => {
      const h = await shipped()
      await expect(settleMakerOrderReturn(h.deps, h.orders[0], { returnCourier: 100 })).rejects.toThrow(/not come back/)
    })

    it("JYT pays the maker: the pay can go back to the seller, unless the maker was already paid", async () => {
      const h = await shipped(QUILT as any, 3000)
      await markMakerOrderProgress(h.deps, h.orders[0], "rto")
      expect(await balance(h)).toMatchObject({ balance: 830 })
      await expect(
        settleMakerOrderReturn(h.deps, h.orders[0], { returnCourier: 100, refundMakerPay: true, makerAlreadyPaid: true })
      ).rejects.toThrow(/already paid the maker/)
      expect(await balance(h)).toMatchObject({ balance: 830 })
      const out = await settleMakerOrderReturn(h.deps, h.orders[0], { returnCourier: 100, refundMakerPay: true })
      expect(out.order).toMatchObject({ maker_pay_refunded: true, return_charge: 100 })
      expect(out.deposit).toMatchObject({ balance: 2730 })
    })

    it("the seller paid the maker directly: that pay is not JYT's to give back", async () => {
      const h = await shipped()
      await markMakerOrderProgress(h.deps, h.orders[0], "rto")
      await expect(settleMakerOrderReturn(h.deps, h.orders[0], { returnCourier: 0, refundMakerPay: true })).rejects.toThrow(/between the two/)
    })

    it("the maker is not paid out while a return is open, and never for pay given back", () => {
      expect(makerPayHold({ status: "shipped", return_settled_at: null, maker_pay_refunded: false })).toBeNull()
      expect(makerPayHold({ status: "returned", return_settled_at: null, maker_pay_refunded: false })).toBe("return_open")
      expect(makerPayHold({ status: "returned", return_settled_at: new Date(), maker_pay_refunded: false })).toBeNull()
      expect(makerPayHold({ status: "returned", return_settled_at: new Date(), maker_pay_refunded: true })).toBe("pay_given_back")
    })

    it("a settled return is undone whole", async () => {
      const h = await shipped(QUILT as any, 3000)
      await markMakerOrderProgress(h.deps, h.orders[0], "rto")
      const snap = () => JSON.stringify({ o: h.orders, e: h.entries }, (_k, v) => (v === null || v === false ? undefined : v))
      const before = snap()
      const { deps, journal } = journaled(h.deps)
      await settleMakerOrderReturn(deps, h.orders[0], { returnCourier: 100, refundMakerPay: true, by: "user_staff" })
      expect(snap()).not.toBe(before)
      await undoJournal(h.deps, journal)
      expect(snap()).toBe(before)
    })
  })

  describe("what staff are shown to look at", () => {
    const at = new Date("2026-12-26T12:00:00Z")
    const ago = (h: number) => new Date(at.getTime() - h * 3_600_000)
    it("a maker silent for a day, a label three days overdue, an open return", () => {
      expect(makerOrderAttention({ status: "released", released_at: ago(23) }, at)).toBeNull()
      expect(makerOrderAttention({ status: "released", released_at: ago(25) }, at)).toBe("maker_silent")
      expect(makerOrderAttention({ status: "accepted", accepted_at: ago(71) }, at)).toBeNull()
      expect(makerOrderAttention({ status: "accepted", accepted_at: ago(73) }, at)).toBe("label_overdue")
      expect(makerOrderAttention({ status: "returned" }, at)).toBe("return_open")
      expect(makerOrderAttention({ status: "returned", return_settled_at: at }, at)).toBeNull()
      expect(makerOrderAttention({ status: "delivered" }, at)).toBeNull()
    })
  })
})

describe("maker orders: cash on delivery, and abroad (#3062)", () => {
  const { COD_ONE_PARCEL, INTERNATIONAL_NOT_OPEN, isDomesticAddress } = require("../jyt-link-maker-orders")

  it("an order going outside India is refused in words, and nothing is written", async () => {
    const h = harness()
    await expect(placeMakerOrder(h.deps, SILA, { ...QUILT, to: { ...TO, country: "us" } })).rejects.toThrow(INTERNATIONAL_NOT_OPEN)
    expect(await h.deps.orders.list({})).toEqual([])
    expect(isDomesticAddress({ country: "IN" })).toBe(true)
    expect(isDomesticAddress({ country: "India" })).toBe(true)
    expect(isDomesticAddress({})).toBe(true)
    expect(isDomesticAddress({ country: "ae" })).toBe(false)
  })

  it("a cash-on-delivery order keeps the amount the parcel collects", async () => {
    const h = harness()
    await h.deps.entries.create({ partner_id: "ptr_sila", kind: "deposit", amount: 5000, reason: "NEFT" })
    const out = await placeMakerOrder(h.deps, SILA, { ...QUILT, cod_amount: 2499.5 })
    expect(out.orders[0]).toMatchObject({ status: "released", cod_amount: 2499.5 })
    // A paid order says null, not 0.
    const paid = await placeMakerOrder(h.deps, SILA, { ...QUILT, reference_id: "order_paid" })
    expect(paid.orders[0].cod_amount).toBeNull()
  })

  it("cash on delivery with two makers is refused: two parcels must not each collect the cash", async () => {
    const h = harness()
    await expect(
      placeMakerOrder(h.deps, SILA, {
        ...QUILT,
        cod_amount: 3000,
        lines: [
          { item_id: "lmi_quilt", quantity: 1 },
          { item_id: "lmi_bag", quantity: 1 },
        ],
      })
    ).rejects.toThrow(COD_ONE_PARCEL)
    expect(await h.deps.orders.list({})).toEqual([])
  })

  it("an order paid online cannot also collect cash", async () => {
    const h = harness()
    await expect(placeMakerOrder(h.deps, SILA, { ...QUILT, cod_amount: 3000, payment_txnid: "tx1" })).rejects.toThrow(/cannot also collect cash/)
  })
})

describe("maker orders: the seller buys stock (#3062)", () => {
  const { listStockOrders, stockOrderOf } = require("../jyt-link-maker-orders")

  it("is a maker order with no buyer: same price, same balance rules, marked as stock", async () => {
    const h = harness()
    await h.deps.entries.create({ partner_id: "ptr_sila", kind: "deposit", amount: 20000, reason: "NEFT" })
    const out = await placeMakerOrder(h.deps, SILA, { ...QUILT, reference_id: "stock_abc", purpose: "stock", lines: [{ item_id: "lmi_quilt", quantity: 3 }] })
    expect(out.orders[0]).toMatchObject({ purpose: "stock", status: "released", maker_pay: 6000 })
    // A buyer's order says so too, and is not in the stock list.
    const buyer = await placeMakerOrder(h.deps, SILA, QUILT)
    expect(buyer.orders[0].purpose).toBe("buyer_order")
    expect((await listStockOrders(h.deps, "ptr_sila")).map((o: any) => o.reference_id)).toEqual(["stock_abc"])
  })

  it("has no buyer to collect cash from or to have paid", async () => {
    const h = harness()
    await expect(placeMakerOrder(h.deps, SILA, { ...QUILT, purpose: "stock", cod_amount: 500 })).rejects.toThrow(/no buyer/)
    await expect(placeMakerOrder(h.deps, SILA, { ...QUILT, purpose: "stock", payment_txnid: "tx1" })).rejects.toThrow(/no buyer/)
  })

  it("only the seller's own STOCK order is found by id: never a buyer's order, never another seller's", async () => {
    const h = harness()
    await h.deps.entries.create({ partner_id: "ptr_sila", kind: "deposit", amount: 9000, reason: "NEFT" })
    const stock = (await placeMakerOrder(h.deps, SILA, { ...QUILT, reference_id: "stock_abc", purpose: "stock" })).orders[0]
    const buyer = (await placeMakerOrder(h.deps, SILA, QUILT)).orders[0]
    expect((await stockOrderOf(h.deps, "ptr_sila", stock.id)).id).toBe(stock.id)
    await expect(stockOrderOf(h.deps, "ptr_sila", buyer.id)).rejects.toThrow(/No stock order/)
    await expect(stockOrderOf(h.deps, "ptr_other", stock.id)).rejects.toThrow(/No stock order/)
  })
})

describe("maker orders: the courier billed something else (#3062)", () => {
  const { adjustMakerOrderCourier } = require("../jyt-link-maker-orders")
  const labelled = async (charged: number, status = "shipped") => {
    const h = harness()
    await h.deps.entries.create({ partner_id: "ptr_sila", kind: "deposit", amount: 20000, reason: "NEFT" })
    const [placed] = (await placeMakerOrder(h.deps, SILA, QUILT)).orders
    await h.deps.orders.update(placed.id, { status: status as any, awb: "D1", carrier: "dtdc", held_amount: 0, charged_amount: charged })
    await h.deps.entries.create({ partner_id: "ptr_sila", kind: "charge", amount: -charged, maker_order_id: placed.id, reason: "label" })
    return { h, order: { id: placed.id, partner_id: "ptr_sila" } }
  }
  const balance = async (h: any) => (await h.deps.entries.list({ partner_id: "ptr_sila" })).reduce((s: number, e: any) => s + Number(e.amount), 0)

  it("more than the label: the difference is taken from the seller and added to what was charged", async () => {
    const { h, order } = await labelled(180)
    const out = await adjustMakerOrderCourier(h.deps, order, { amount: 65.5, note: "DTDC re-weighed to 2.4 kg", by: "user_1" })
    expect(Number(out.order.charged_amount)).toBe(245.5)
    expect(await balance(h)).toBe(20000 - 245.5)
    expect(out.order.metadata.staff_actions.at(-1)).toMatchObject({ action: "adjust_courier", by: "user_1" })
  })

  it("less than the label: given back, but never more than was charged", async () => {
    const { h, order } = await labelled(180)
    await expect(adjustMakerOrderCourier(h.deps, order, { amount: -200, note: "credit note" })).rejects.toThrow(/no more than that/)
    const out = await adjustMakerOrderCourier(h.deps, order, { amount: -30, note: "DTDC credit note" })
    expect(Number(out.order.charged_amount)).toBe(150)
    expect(await balance(h)).toBe(20000 - 150)
  })

  it("needs a difference, a reason, and a parcel that has a label", async () => {
    const { h, order } = await labelled(180)
    await expect(adjustMakerOrderCourier(h.deps, order, { amount: 0, note: "x y z" })).rejects.toThrow(/difference/)
    await expect(adjustMakerOrderCourier(h.deps, order, { amount: 10, note: "" })).rejects.toThrow(/why/)
    const fresh = harness()
    await fresh.deps.entries.create({ partner_id: "ptr_sila", kind: "deposit", amount: 20000, reason: "NEFT" })
    const [placed] = (await placeMakerOrder(fresh.deps, SILA, QUILT)).orders
    await expect(
      adjustMakerOrderCourier(fresh.deps, { id: placed.id, partner_id: "ptr_sila" }, { amount: 10, note: "re-weigh" })
    ).rejects.toThrow(/label/)
    expect(await balance(fresh)).toBe(20000)
  })
})


describe("maker orders: JYT's own store (house)", () => {
  it("goes out with no deposit and no credit limit; another store with the same order waits", async () => {
    const house = harness({ house: true })
    const out = await placeMakerOrder(house.deps, SILA, QUILT)
    expect(out.orders[0]).toMatchObject({ status: "released", held_amount: 2200 })
    expect(out.deposit).toMatchObject({ balance: 0, credit_limit: 0, held: 2200, available: -2200, house: true })

    const shared = harness()
    const waits = await placeMakerOrder(shared.deps, SILA, QUILT)
    expect(waits.orders[0]).toMatchObject({ status: "awaiting_funds", held_amount: 0 })
    expect(waits.deposit.house).toBe(false)
  })

  it("the charge still lands on its ledger when the parcel ships, so the books show what it owes", async () => {
    const h = harness({ house: true })
    await placeMakerOrder(h.deps, SILA, QUILT)
    await chargeShippedMakerOrder(h.deps, h.orders[0], { courierCost: 200, weightGrams: HEAVY })
    const balance = h.entries.reduce((s, e) => s + Number(e.amount), 0)
    expect(balance).toBe(-2200)
    expect((await linkDeposit(h.deps, SILA)).deposit).toMatchObject({ balance: -2200, held: 0, house: true })
  })

  it("orders waiting from before it became a house store go out when staff set the flag", async () => {
    const h = harness()
    await placeMakerOrder(h.deps, SILA, QUILT)
    expect(h.orders[0].status).toBe("awaiting_funds")
    const out = await setCreditLimit(h.deps, "ptr_sila", { credit_limit: 0, house: true })
    expect(out.released.map((o) => o.reference_id)).toEqual(["order_1"])
    expect(out.deposit.house).toBe(true)
  })

  it("leaving the flag out keeps it as it is", async () => {
    const h = harness({ house: true })
    await setCreditLimit(h.deps, "ptr_sila", { credit_limit: 500 })
    expect(await h.deps.isHouse!("ptr_sila")).toBe(true)
    expect(h.deps.saveHouse).not.toHaveBeenCalled()
  })
})

describe("the price shown before a stock order", () => {
  const buy = (item_id: string, quantity: number, reference_id = "stock_p1") => ({
    reference_id,
    purpose: "stock" as const,
    to: TO,
    lines: [{ item_id, quantity }],
  })

  it.each([
    ["JYT pays the maker", "lmi_quilt", 2],
    ["the seller pays the maker", "lmi_direct", 3],
    ["an included light parcel", "lmi_light", 1],
  ])("%s: the same figures the order is then placed at, and nothing written", async (_n, item, quantity) => {
    const h = harness()
    await h.pay(10_000)
    const shown = await previewStockOrder(h.deps, "ptr_sila", { item_id: item, quantity })
    expect(h.orders).toHaveLength(0)
    expect(h.entries).toHaveLength(1)
    const placed = await placeMakerOrder(h.deps, SILA, buy(item, quantity))
    expect(placed.orders[0]).toMatchObject({
      maker_pay: shown.maker_pay,
      needs: shown.needs,
      courier_included: shown.courier_included,
      status: "released",
    })
    expect(shown.covered).toBe(true)
  })

  it("says when the balance does not cover it, exactly at the edge", async () => {
    const h = harness()
    await h.pay(4199)
    const line = { item_id: "lmi_quilt", quantity: 2 }
    expect(await previewStockOrder(h.deps, "ptr_sila", line)).toMatchObject({ needs: 4200, available: 4199, covered: false })
    await h.pay(1)
    expect(await previewStockOrder(h.deps, "ptr_sila", line)).toMatchObject({ covered: true })
  })

  it("once the month's included parcels are used, the courier is charged", async () => {
    const h = harness()
    await h.pay(100_000)
    let n = 0
    while ((await previewStockOrder(h.deps, "ptr_sila", { item_id: "lmi_light", quantity: 1 })).courier_included) {
      if (++n > 200) throw new Error("the included parcels never ran out")
      await placeMakerOrder(h.deps, SILA, buy("lmi_light", 1, `stock_${n}`))
    }
    expect(n).toBeGreaterThan(0)
    const after = await previewStockOrder(h.deps, "ptr_sila", { item_id: "lmi_light", quantity: 1 })
    expect(after.courier_estimate).toBeGreaterThan(0)
    expect(after.needs).toBe(after.courier_estimate)
  })

  it("never prices another seller's or a paused agreement", async () => {
    const h = harness()
    await expect(previewStockOrder(h.deps, "ptr_sila", { item_id: "lmi_theirs", quantity: 1 })).rejects.toThrow()
    await expect(previewStockOrder(h.deps, "ptr_sila", { item_id: "lmi_paused", quantity: 1 })).rejects.toThrow()
  })
})
