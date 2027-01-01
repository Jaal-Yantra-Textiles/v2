/**
 * JYT's margin on a producer's purchase from a supplier partner: the buyer
 * pays the supplier's price plus 10%, the supplier is owed their own price to
 * the paisa and never sees the buyer's figure. Over the real routes; PayU is
 * the injected stand-in the other purchase specs use. No real payment.
 *
 * The other specs run with the margin off (integration-tests/setup.js); this
 * one turns it on and owns its rules.
 *
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/purchase-fee-scenario.spec.ts
 */
import { billEffectiveTotal, billRefundDue, nextBillStep } from "../../src/modules/inventory_orders/lib/purchase-bill"
import { answer, clubbedWorld, type ClubbedWorld, type Person } from "../helpers/clubbed-design"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

const SETTING = "JYT_PURCHASE_FEE_BPS"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const before = process.env[SETTING]
  beforeEach(() => {
    process.env[SETTING] = "1000"
  })
  afterAll(() => {
    if (before === undefined) delete process.env[SETTING]
    else process.env[SETTING] = before
  })

  const world = () => clubbedWorld({ api, container: getContainer() })
  const read = async (who: Person, id: string) => (await api.get(`/partners/purchases/${id}`, who.headers)).data.purchase
  const billFor = async (w: ClubbedWorld, purchase_ids: string[], payment_mode = "full") =>
    (await api.post("/partners/purchase-bills", { purchase_ids, payment_mode }, w.rina.headers)).data.bill
  const row = (w: ClubbedWorld, id: string) => w.bills.retrieveInventoryOrder(id, { relations: [] })
  const due = (b: any) => nextBillStep(b, b.payments, b.adjustments)
  const credits = (b: any) => b.adjustments.filter((a: any) => a.kind === "credit" && a.status === "active").map((a: any) => [a.reason, Number(a.amount)])
  /** What the supplier is offered to bill for this order. */
  const offered = async (w: ClubbedWorld, id: string) => {
    const res = await api.get("/partners/payment-submissions/payable-inventory-orders", w.loom.headers)
    const found = res.data.payable_inventory_orders.find((r: any) => r.inventory_order_id === id)
    return found ? Number(found.amount) : 0
  }
  const claim = (w: ClubbedWorld, id: string, amount: number) =>
    answer(api.post(`/partners/inventory-orders/${id}/submit-payment`, { amount, payment_type: "Bank" }, w.loom.headers))
  const check = (w: ClubbedWorld, id: string, body: any) => answer(api.post(`/admin/inventory-orders/${id}/quality-checks`, body, w.admin))
  /** Paid in full, shipped, counted in by the buyer. */
  const paidAndReceived = async (w: ClubbedWorld, quantity = 4.8) => {
    const silk = await w.buySilk(w.rina, quantity)
    const bill = await billFor(w, [silk.id])
    const paid = await w.payBill(bill.id)
    await w.bills.updateInventoryOrders({ id: silk.id, status: "Shipped" })
    const lineId = (await read(w.rina, silk.id)).lines[0].id
    await api.post(`/partners/incoming-deliveries/${silk.id}/receive`, { lines: [{ order_line_id: lineId, quantity }] }, w.rina.headers)
    return { id: silk.id as string, billId: bill.id as string, paid }
  }

  it("the buyer pays the supplier's price plus 10%; the supplier is owed their own price to the paisa and sees no fee", async () => {
    const w = await world()
    expect((await api.get("/partners/purchases/suppliers", w.rina.headers)).data.jyt_fee_percent).toBe(10)

    const { id, billId, paid } = await paidAndReceived(w) // 4.8 m at ₹1,000
    expect(paid).toBe(5280)
    const mine = await read(w.rina, id)
    expect(mine).toMatchObject({ total_price: 4800, buyer_total: 5280, jyt_fee: { percent: 10, amount: 480 } })
    expect(mine.lines[0]).toMatchObject({ price: 1000, buyer_unit_price: 1100 })
    expect(Number((await row(w, id)).jyt_fee_bps)).toBe(1000)
    const bill = await w.bill(billId)
    expect(Number(bill.total)).toBe(5280)
    expect(bill.status).toBe("paid")
    const billRead = (await api.get(`/partners/purchase-bills/${billId}`, w.rina.headers)).data.bill
    expect(billRead).toMatchObject({ total: 5280, paid: 5280 })
    expect(billRead.orders[0]).toMatchObject({ total_price: 4800, buyer_total: 5280 })
    const list = (await api.get("/partners/purchases", w.rina.headers)).data.purchases.find((p: any) => p.id === id)
    expect(list).toMatchObject({ total_price: 4800, buyer_total: 5280 })

    // The supplier: their own price everywhere, and no trace of the buyer's figure.
    const theirs = (await api.get(`/partners/inventory-orders/${id}`, w.loom.headers)).data
    expect(Number(theirs.inventoryOrder.total_price)).toBe(4800)
    const theirList = (await api.get("/partners/inventory-orders", w.loom.headers)).data
    const payable = (await api.get("/partners/payment-submissions/payable-inventory-orders", w.loom.headers)).data
    for (const seen of [theirs, theirList, payable]) expect(JSON.stringify(seen)).not.toMatch(/jyt_fee|buyer_total|buyer_unit_price/)

    expect(await offered(w, id)).toBe(0) // not checked yet
    expect((await check(w, id, { result: "passed", notes: "Even weave" })).status).toBe(201)
    expect(await offered(w, id)).toBe(4800)
    expect((await claim(w, id, 4800.01)).status).toBe(400)
    expect((await claim(w, id, 4800)).status).toBe(200)
    expect((await claim(w, id, 1)).status).toBe(400)
  })

  it("a buyer who posts their own fee or price fields is refused, and a plain purchase still carries the fee", async () => {
    const w = await world()
    const line = { inventory_item_id: w.silk, quantity: 2, price: 1000 }
    const post = (body: any) => answer(api.post("/partners/purchases", { supplier_partner_id: w.loom.id, ...body }, w.rina.headers))
    for (const extra of [{ jyt_fee_bps: 0 }, { jyt_fee: null }, { buyer_total: 1 }, { total_price: 1 }]) {
      const res = await post({ order_lines: [line], ...extra })
      expect({ extra, status: res.status }).toEqual({ extra, status: 400 })
    }
    // Inside a line such a field is either refused or dropped; it never reaches the order.
    const inLine = await post({ order_lines: [{ ...line, buyer_unit_price: 1, jyt_fee_bps: 0 }] })
    expect([201, 400]).toContain(inLine.status)
    if (inLine.status === 201) {
      expect(Number((await row(w, inLine.data.purchase.id)).jyt_fee_bps)).toBe(1000)
      expect(await read(w.rina, inLine.data.purchase.id)).toMatchObject({ total_price: 2000, buyer_total: 2200 })
    }

    const res = await post({ order_lines: [line] })
    expect(res.status).toBe(201)
    const id = res.data.purchase.id
    expect(Number((await row(w, id)).jyt_fee_bps)).toBe(1000)
    expect(await read(w.rina, id)).toMatchObject({ total_price: 2000, buyer_total: 2200 })
    // The bill takes no amount from the buyer either.
    const forged = await answer(api.post("/partners/purchase-bills", { purchase_ids: [id], payment_mode: "full", total: 1, jyt_fee_bps: 0 }, w.rina.headers))
    expect(forged.status).toBe(400)
    const bill = await billFor(w, [id])
    expect(Number((await w.bill(bill.id)).total)).toBe(2200)
    expect(await w.payBill(bill.id)).toBe(2200)
  })

  it("the share is frozen on the order: a purchase made without it stays without it, one made at 10% stays at 10%", async () => {
    const w = await world()
    process.env[SETTING] = "0"
    expect((await api.get("/partners/purchases/suppliers", w.rina.headers)).data.jyt_fee_percent).toBe(0)
    const old = await w.buySilk(w.rina, 4.8)
    process.env[SETTING] = "1000"
    const now = await w.buySilk(w.rina, 2)
    process.env[SETTING] = "2500"

    expect((await row(w, old.id)).jyt_fee_bps).toBeNull()
    expect(await read(w.rina, old.id)).toMatchObject({ total_price: 4800, buyer_total: 4800, jyt_fee: null })
    expect((await read(w.rina, old.id)).lines[0]).toMatchObject({ price: 1000, buyer_unit_price: 1000 })
    expect(await read(w.rina, now.id)).toMatchObject({ total_price: 2000, buyer_total: 2200, jyt_fee: { percent: 10, amount: 200 } })
    // One bill for both: 4,800 + 2,200.
    const bill = await billFor(w, [old.id, now.id])
    expect(Number((await w.bill(bill.id)).total)).toBe(7000)
    expect(await w.payBill(bill.id)).toBe(7000)
  })

  it("cancelled before payment: everything that purchase put on the bill comes off, fee included", async () => {
    const w = await world()
    const [a, b] = [await w.buySilk(w.rina, 4), await w.buySilk(w.rina, 2)]
    const { id } = await billFor(w, [a.id, b.id])
    expect(Number((await w.bill(id)).total)).toBe(6600)
    expect((await answer(api.post(`/admin/inventory-orders/${a.id}/cancel`, { reason: "The weaver has no yarn" }, w.admin))).status).toBe(200)
    const bill = await w.bill(id)
    expect(billEffectiveTotal(bill, bill.adjustments)).toBe(2200)
    expect(due(bill)).toMatchObject({ kind: "full", amount: 2200 })
    // The link for the old amount died with the cancellation; a new one asks for what is left.
    expect((await answer(api.post(`/partners/purchase-bills/${id}/pay`, {}, w.rina.headers))).status).toBe(200)
    expect(await w.payBill(id)).toBe(2200)
  })

  it("a partial credit comes back with its share of the fee; the supplier loses only their own part", async () => {
    const w = await world()
    const { id, billId } = await paidAndReceived(w)
    expect((await check(w, id, { result: "failed", outcome: "partial_credit", credit_amount: 600, notes: "Two metres off-shade" })).status).toBe(201)
    const bill = await w.bill(billId)
    expect(credits(bill)).toEqual([["partial_credit", 660]])
    expect(billRefundDue(bill, bill.payments, bill.adjustments)).toBe(660)
    expect(await offered(w, id)).toBe(4200)
    expect((await claim(w, id, 4200.01)).status).toBe(400)
    // The check is changed to a pass: the credit goes, in full.
    expect((await check(w, id, { result: "passed", notes: "Looked again: within tolerance" })).status).toBe(201)
    const after = await w.bill(billId)
    expect(credits(after)).toEqual([])
    expect(billRefundDue(after, after.payments, after.adjustments)).toBe(0)
    expect(await offered(w, id)).toBe(4800)
  })

  it("money given back for a failed purchase is everything the buyer paid for it, and the supplier is owed nothing", async () => {
    const w = await world()
    const { id, billId } = await paidAndReceived(w)
    expect((await check(w, id, { result: "failed", outcome: "replace", notes: "Whole roll has holes" })).status).toBe(201)
    const back = await answer(api.post(`/admin/inventory-orders/${id}/return-to-producer`, { notes: "No other weaver has this yarn" }, w.admin))
    expect(back.status).toBeLessThan(300)
    const bill = await w.bill(billId)
    expect(credits(bill)).toEqual([["returned_to_producer", 5280]])
    expect(billRefundDue(bill, bill.payments, bill.adjustments)).toBe(5280)
    expect(await offered(w, id)).toBe(0)
    expect((await claim(w, id, 1)).status).toBe(400)
  })

  it("on a design's bill and in its finished price the fabric counts at what the buyer pays", async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem, 40, 200) // making 8,000
    const silk = await w.buySilk(w.rina, 4.8, { design_id: designId }) // 4,800 + 480
    const res = await w.accept(w.rina, designId, est, { purchase_ids: [silk.id], payment_mode: "full" })
    expect(res.status).toBeLessThan(300)
    expect(Number(res.data.bill.total)).toBe(13280)
  })
})
