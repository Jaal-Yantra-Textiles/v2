/**
 * The whole claim limit (#1712, founder 2026-12-29), start to finish: what a
 * supplier may ask to be paid for an inventory order as its goods arrive.
 *
 * Goods are received through the route staff use (`/receive`), not by writing
 * receipt rows. `inventory-claim-received-cap.spec.ts` holds the closer cases
 * (samples, edits, Drafts, simultaneous requests, submit-payment); this file
 * holds the journey and the rules that file does not reach:
 *
 *   1 nothing arrived → nothing        6 the same order twice in one claim
 *   2 part arrived → that part         7 one bad order refuses the whole claim
 *   3 all arrived → the exact total    8 another partner's order
 *   4 extra units, unpriced lines      9 goods taken back after a claim
 *   5 an agreed total below the lines 10 a producer's purchase and our check
 *
 * The usual order is ₹1,000: 4 × ₹100 of cotton and 2 × ₹300 of silk.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"

jest.setTimeout(120 * 1000)

type Seeded = { id: string; lines: string[] }
type Line = { quantity: number; price: number }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const settle = (p: Promise<any>) => p.catch((e: any) => e.response)

  let admin: any
  let supplier: { id: string; headers: any }
  let n = 0

  const seedPartner = async () => {
    const tag = `${Date.now()}-${++n}`
    const login = { email: `limit-${tag}@jyt.test`, password: "supersecret" }
    await api.post("/auth/partner/emailpass/register", login)
    const token = async () => (await api.post("/auth/partner/emailpass", login)).data.token
    const res = await api.post(
      "/partners",
      { name: `Limit ${tag}`, handle: `limit-${tag}`, admin: { email: login.email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${await token()}` } }
    )
    return { id: res.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${await token()}` } } }
  }

  beforeEach(async () => {
    await createAdminUser(getContainer())
    admin = await getAuthHeaders(api)
    supplier = await seedPartner()
  })

  const GOODS: Line[] = [
    { quantity: 4, price: 100 },
    { quantity: 2, price: 300 },
  ]

  /** Lines come back in the order given. */
  const seedOrder = async (goods: Line[] = GOODS, extra: Record<string, any> = {}, partnerId = supplier.id): Promise<Seeded> => {
    const tag = `${Date.now()}-${++n}`
    const items: string[] = []
    for (const i of goods.keys()) {
      const made = await api.post("/admin/inventory-items", { sku: `cloth-${tag}-${i}`, title: `Cloth ${i}` }, admin)
      items.push(made.data.inventory_item.id)
    }
    const location = (await api.post("/admin/stock-locations", { name: `W ${tag}` }, admin)).data.stock_location.id
    const created = await settle(
      api.post(
        "/admin/inventory-orders",
        {
          order_lines: goods.map((g, i) => ({ inventory_item_id: items[i], ...g })),
          quantity: goods.reduce((s, g) => s + g.quantity, 0),
          total_price: goods.reduce((s, g) => s + g.quantity * g.price, 0),
          // Goods can only be received once the supplier has started.
          status: "Processing",
          expected_delivery_date: new Date().toISOString(),
          order_date: new Date().toISOString(),
          shipping_address: {},
          stock_location_id: location,
          ...extra,
        },
        admin
      )
    )
    expect(created.status).toBe(201)
    const id = created.data.inventoryOrder.id as string
    expect((await api.post(`/admin/inventory-orders/${id}/assign-partner`, { partner_id: partnerId }, admin)).status).toBe(200)
    const { data } = await getContainer()
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({ entity: "inventory_orders", fields: ["id", "orderlines.id", "orderlines.inventory_items.id"], filters: { id } })
    const lineOf = (item: string) =>
      (data[0].orderlines as any[]).find((l) => [l.inventory_items ?? []].flat().some((x: any) => x?.id === item))?.id
    const lines = items.map(lineOf)
    expect(lines.every(Boolean)).toBe(true)
    return { id, lines }
  }

  /** Staff record a delivery: how many of each line came, in line order. */
  const receive = async (o: Seeded, ...quantities: number[]) => {
    const res = await settle(
      api.post(
        `/admin/inventory-orders/${o.id}/receive`,
        { lines: quantities.map((quantity, i) => ({ order_line_id: o.lines[i], quantity })) },
        admin
      )
    )
    expect({ status: res.status, message: res.data?.message }).toEqual({ status: 200, message: undefined })
  }

  /** A receipt row as a correction writes it: goods taken back off, or extra units. */
  const correct = async (o: Seeded, index: number, quantity_delta: number) => {
    const container = getContainer()
    const row = await (container.resolve(FULLFILLED_ORDERS_MODULE) as any).createLine_fulfillments({
      quantity_delta,
      event_type: "correction",
      transaction_id: `limit-${++n}`,
      metadata: {},
    })
    const receipt = { [FULLFILLED_ORDERS_MODULE]: { line_fulfillment_id: row.id } }
    await (container.resolve(ContainerRegistrationKeys.LINK) as any).create([
      { [ORDER_INVENTORY_MODULE]: { inventory_order_line_id: o.lines[index] }, ...receipt },
      { [ORDER_INVENTORY_MODULE]: { inventory_orders_id: o.id }, ...receipt },
    ])
  }

  const offer = async (o: Seeded) => {
    const res = await api.get(`/admin/payment-submissions/payable-inventory-orders?partner_id=${supplier.id}`, admin)
    return res.data.payable_inventory_orders.find((x: any) => x.inventory_order_id === o.id)
  }
  const ask = (o: Seeded, amount: number) => ({ inventory_order_id: o.id, amount })
  const claim = (lines: any[], headers = supplier.headers) =>
    settle(api.post("/partners/payment-submissions", { inventory_order_lines: lines }, headers))
  const staffClaim = (lines: any[]) =>
    settle(api.post("/admin/payment-submissions", { partner_id: supplier.id, inventory_order_lines: lines }, admin))
  const refused = (res: any, words: string) => {
    expect(res.status).toBe(400)
    expect(res.data.message).toContain(words)
  }

  it("follows one order from nothing arrived to fully claimed, to the paisa", async () => {
    const o = await seedOrder()
    const tax = await api.post(`/admin/inventory-orders/${o.id}/charges`, { type: "tax", amount: 33.33, note: "GST" }, admin)
    expect(tax.status).toBeLessThan(300)

    // Nothing arrived: not one rupee, for the supplier or for staff.
    refused(await claim([ask(o, 1)]), "nothing has been received yet")
    refused(await staffClaim([ask(o, 1)]), "nothing has been received yet")

    // One cotton: ₹100 and a tenth of the tax.
    await receive(o, 1, 0)
    expect(await offer(o)).toMatchObject({ billable_now: 103.33, payable_ceiling: 1033.33 })
    refused(await claim([ask(o, 103.34)]), "worth 100 of 1033.33 ordered")
    expect((await claim([ask(o, 103.33)])).status).toBe(201)

    // The rest of the cotton and one silk: ₹700 in all, so ₹620 more with tax.
    await receive(o, 3, 1)
    refused(await claim([ask(o, 620.01)]), "at most 723.33 can be billed now; already claimed 103.33")
    expect((await claim([ask(o, 620)])).status).toBe(201)

    // The last silk opens exactly what is left of the agreed total.
    await receive(o, 0, 1)
    refused(await staffClaim([ask(o, 310.01)]), "310 remaining")
    expect((await staffClaim([ask(o, 310)])).status).toBe(201)
    expect(await offer(o)).toMatchObject({ claimed_total: 1033.33, billable_now: 0, payable: false })
    expect((await claim([ask(o, 0.01)])).status).toBe(400)
  })

  it("extra units count for what they are, and do not stand in for a cloth that never came", async () => {
    const o = await seedOrder()
    // 7 of the 4 cottons ordered: ₹700 arrived. Seven units came of the six ordered,
    // which must not read as "everything arrived" and open the whole ₹1,000.
    await receive(o, 4, 0)
    await correct(o, 0, 3)
    refused(await claim([ask(o, 701)]), "at most 700 can be billed now")
    expect((await claim([ask(o, 700)])).status).toBe(201)

    // However many extra came, never past the agreed total.
    await correct(o, 0, 20)
    expect((await claim([ask(o, 301)])).status).toBe(400)
    expect((await claim([ask(o, 300)])).status).toBe(201)
  })

  it("a received line with no price allows nothing and says to set the price", async () => {
    const o = await seedOrder([{ quantity: 5, price: 0 }, { quantity: 2, price: 300 }])
    await receive(o, 5, 0)
    refused(await claim([ask(o, 1)]), "1 received line(s) have no price: set the price on the order first")
    await receive(o, 0, 1)
    expect((await claim([ask(o, 300)])).status).toBe(201)
  })

  it("an agreed total below the line prices stays the most that can be claimed", async () => {
    const o = await seedOrder(GOODS, { total_price: 650 })
    await receive(o, 4, 1)
    refused(await claim([ask(o, 650.01)]), "650")
    expect((await claim([ask(o, 650)])).status).toBe(201)
    await receive(o, 0, 1)
    expect((await claim([ask(o, 1)])).status).toBe(400)
  })

  it("the same order written twice in one claim is refused, and nothing is held", async () => {
    const o = await seedOrder()
    await receive(o, 4, 0)
    refused(await claim([ask(o, 250), ask(o, 250)]), "may appear only once per submission")
    expect(Number((await offer(o)).claimed_total ?? 0)).toBe(0)
  })

  it("one order over its limit refuses the whole claim, and nothing is held", async () => {
    const [good, bad] = [await seedOrder(), await seedOrder()]
    await receive(good, 4, 0)
    await receive(bad, 1, 0)
    const res = await claim([ask(good, 400), ask(bad, 101)])
    refused(res, bad.id)
    expect(res.data.message).not.toContain(good.id)
    expect((await claim([ask(good, 400), ask(bad, 100)])).status).toBe(201)
  })

  it("another partner cannot claim the goods", async () => {
    const o = await seedOrder()
    await receive(o, 4, 2)
    const stranger = await seedPartner()
    const res = await claim([ask(o, 100)], stranger.headers)
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(res.status).toBeLessThan(500)
    expect((await claim([ask(o, 1000)])).status).toBe(201)
  })

  it("goods taken back after a claim close the order until more arrive, never below zero", async () => {
    const o = await seedOrder()
    await receive(o, 4, 0)
    expect((await claim([ask(o, 400)])).status).toBe(201)
    await correct(o, 0, -2)
    expect(await offer(o)).toMatchObject({ claimed_total: 400, billable_now: 0, payable: false })
    refused(await claim([ask(o, 1)]), "0 remaining")

    // ₹200 of cotton left and ₹300 of silk now: ₹100 more than was claimed.
    await receive(o, 0, 1)
    expect((await claim([ask(o, 101)])).status).toBe(400)
    expect((await claim([ask(o, 100)])).status).toBe(201)
  })

  it("a producer's purchase waits for our check, then pays the lower of the check and what came", async () => {
    const buyer = await seedPartner()
    const purchase = async () => {
      // An advance on the order must not get round the check.
      const o = await seedOrder(GOODS, { payment_terms: "advance", advance_percent: 50 })
      await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).updateInventoryOrders({ id: o.id, buyer_partner_id: buyer.id })
      expect((await claim([ask(o, 1)])).status).toBe(400)
      await receive(o, 4, 1)
      expect((await claim([ask(o, 1)])).status).toBe(400)
      return o
    }
    const check = async (o: Seeded, body: any) =>
      expect((await settle(api.post(`/admin/inventory-orders/${o.id}/quality-checks`, body, admin))).status).toBeLessThan(300)

    // Good, but only ₹700 of it came.
    const good = await purchase()
    await check(good, { result: "passed" })
    expect((await claim([ask(good, 700.01)])).status).toBe(400)
    expect((await claim([ask(good, 700)])).status).toBe(201)

    // ₹400 off for faults leaves ₹600, less than the ₹700 that came.
    const faulty = await purchase()
    await check(faulty, { result: "failed", outcome: "partial_credit", credit_amount: 400, notes: "Two metres off-shade" })
    expect((await claim([ask(faulty, 600.01)])).status).toBe(400)
    expect((await claim([ask(faulty, 600)])).status).toBe(201)

    // Sent back: nothing, whatever arrived.
    const sentBack = await purchase()
    await check(sentBack, { result: "failed", outcome: "replace", notes: "Holes across the roll" })
    expect((await claim([ask(sentBack, 1)])).status).toBe(400)
  })
})
