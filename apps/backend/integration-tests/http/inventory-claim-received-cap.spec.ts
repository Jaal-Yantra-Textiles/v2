/**
 * #1712 — a payment claim against an inventory order is at most the value of
 * the goods actually received (founder, 2026-12-29), through every door that
 * writes one: partner create, admin create, line edit, Draft submit and the
 * supplier's own submit-payment.
 *
 * The order is ₹1,000: 4 × ₹100 of cotton and 2 × ₹300 of silk.
 */
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const settle = (p: Promise<any>) => p.catch((e: any) => e.response)

  let admin: any
  let partnerId: string
  let partner: any
  let n = 0

  const seedPartner = async () => {
    const tag = `${Date.now()}-${++n}`
    const login = { email: `cap-${tag}@jyt.test`, password: "supersecret" }
    await api.post("/auth/partner/emailpass/register", login)
    const token = async () => (await api.post("/auth/partner/emailpass", login)).data.token
    const res = await api.post(
      "/partners",
      { name: `Cap ${tag}`, handle: `cap-${tag}`, admin: { email: login.email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${await token()}` } }
    )
    return { id: res.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${await token()}` } } }
  }

  beforeEach(async () => {
    await createAdminUser(getContainer())
    admin = await getAuthHeaders(api)
    const p = await seedPartner()
    partnerId = p.id
    partner = p.headers
  })

  const seedOrder = async (extra: Record<string, any> = {}) => {
    const tag = `${Date.now()}-${++n}`
    const item = async (name: string) =>
      (await api.post("/admin/inventory-items", { sku: `${name}-${tag}`, title: name }, admin)).data.inventory_item.id
    const location = (await api.post("/admin/stock-locations", { name: `W ${tag}` }, admin)).data.stock_location.id
    const created = await settle(
      api.post(
        "/admin/inventory-orders",
        {
          order_lines: [
            { inventory_item_id: await item("cotton"), quantity: 4, price: 100 },
            { inventory_item_id: await item("silk"), quantity: 2, price: 300 },
          ],
          quantity: 6,
          total_price: 1000,
          status: "Pending",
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
    const read = await api.get(`/admin/inventory-orders/${id}?fields=id,orderlines.id,orderlines.price`, admin)
    const lines = read.data.inventoryOrder.orderlines as any[]
    const lineAt = (price: number) => lines.find((l) => Number(l.price) === price).id as string
    return { id, cotton: lineAt(100), silk: lineAt(300) }
  }

  /** The typed receipt row every receiving door writes; negative = a correction. */
  const receive = async (orderId: string, orderLineId: string, quantity_delta: number) => {
    const container = getContainer()
    const created = await (container.resolve(FULLFILLED_ORDERS_MODULE) as any).createLine_fulfillments({
      quantity_delta,
      event_type: quantity_delta < 0 ? "correction" : "received",
      transaction_id: `cap-${++n}`,
      metadata: {},
    })
    const receipt = { [FULLFILLED_ORDERS_MODULE]: { line_fulfillment_id: created.id } }
    await (container.resolve(ContainerRegistrationKeys.LINK) as any).create([
      { [ORDER_INVENTORY_MODULE]: { inventory_order_line_id: orderLineId }, ...receipt },
      { [ORDER_INVENTORY_MODULE]: { inventory_orders_id: orderId }, ...receipt },
    ])
  }

  const row = async (orderId: string) => {
    const res = await api.get(`/admin/payment-submissions/payable-inventory-orders?partner_id=${partnerId}`, admin)
    return res.data.payable_inventory_orders.find((o: any) => o.inventory_order_id === orderId)
  }
  const line = (id: string, amount?: number, extra: any = {}) => ({
    inventory_order_id: id,
    ...(amount == null ? {} : { amount }),
    ...extra,
  })
  const partnerBill = (...lines: any[]) =>
    settle(api.post("/partners/payment-submissions", { inventory_order_lines: lines }, partner))
  const adminBill = (lines: any[], extra: any = {}) =>
    settle(api.post("/admin/payment-submissions", { partner_id: partnerId, inventory_order_lines: lines, ...extra }, admin))

  /** The "submit payment" button on the supplier's order page. */
  const askPayment = (id: string, amount: number, extra: any = {}) =>
    settle(api.post(`/partners/inventory-orders/${id}/submit-payment`, { amount, payment_type: "Bank", ...extra }, partner))
  const paymentsOn = async (id: string) => {
    const { data } = await getContainer()
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({ entity: "inventory_orders", fields: ["id", "internal_payments.id"], filters: { id } })
    return [data[0].internal_payments ?? []].flat().filter(Boolean)
  }

  it("bills what arrived and not what was ordered, for the partner and for staff", async () => {
    const o = await seedOrder()
    await receive(o.id, o.cotton, 3)

    expect(await row(o.id)).toMatchObject({ amount: 300, billable_now: 300, remaining: 1000, payable_ceiling: 1000 })

    for (const res of [await partnerBill(line(o.id, 300.01)), await adminBill([line(o.id, 301)])]) {
      expect(res.status).toBe(400)
      expect(res.data.message).toContain("at most 300 can be billed now")
    }
    // No amount typed: exactly what the list offers.
    const ok = await partnerBill(line(o.id))
    expect(ok.status).toBe(201)
    expect(Number(ok.data.payment_submission.total_amount)).toBe(300)
    expect((await partnerBill(line(o.id, 1))).status).toBe(400)
  })

  it("opens the rest as it arrives, and an amountless second bill is only the new goods", async () => {
    const o = await seedOrder()
    await receive(o.id, o.cotton, 3)
    expect((await partnerBill(line(o.id))).status).toBe(201)
    await receive(o.id, o.cotton, 1)
    await receive(o.id, o.silk, 2)

    const rest = await partnerBill(line(o.id))
    expect(rest.status).toBe(201)
    expect(Number(rest.data.payment_submission.total_amount)).toBe(700)
    expect(await row(o.id)).toMatchObject({ amount: 0, billable_now: 0, payable: false })
  })

  it("releases tax and shipping with the goods, through changes to both, and ends on the exact total", async () => {
    const o = await seedOrder()
    const charge = async (type: string, amount: number) =>
      (await api.post(`/admin/inventory-orders/${o.id}/charges`, { type, amount, note: "agreed with the supplier" }, admin)).status
    expect(await charge("tax", 100)).toBeLessThan(300)

    // 300 of 1,000 of the goods, so 30 of the 100 tax.
    await receive(o.id, o.cotton, 3)
    expect((await partnerBill(line(o.id, 330.01))).status).toBe(400)
    expect((await partnerBill(line(o.id, 330))).status).toBe(201)

    // Shipping added late: 400 + 40% of 133.33 = 453.33, of which 330 is billed.
    expect(await charge("shipping", 33.33)).toBeLessThan(300)
    await receive(o.id, o.cotton, 1)
    expect(await row(o.id)).toMatchObject({ billable_now: 123.33, payable_ceiling: 1133.33 })
    expect((await adminBill([line(o.id, 123.34)])).status).toBe(400)
    expect((await adminBill([line(o.id, 123.33)])).status).toBe(201)

    // A discount lowers the total only; what has arrived is still owed.
    expect(await charge("discount", 50)).toBeLessThan(300)
    expect(await row(o.id)).toMatchObject({ billable_now: 0, payable_ceiling: 1083.33 })
    expect((await partnerBill(line(o.id, 1))).status).toBe(400)

    await receive(o.id, o.silk, 2)
    expect((await partnerBill(line(o.id, 630.01))).status).toBe(400)
    expect((await partnerBill(line(o.id, 630))).status).toBe(201)
    expect(await row(o.id)).toMatchObject({ claimed_total: 1083.33, billable_now: 0 })
  })

  it("a sample is billable in full until a receipt is recorded, then only what arrived, on every path", async () => {
    const untouched = await seedOrder({ is_sample: true })
    expect((await adminBill([line(untouched.id, 1000)])).status).toBe(201)

    const o = await seedOrder({ is_sample: true })
    await receive(o.id, o.cotton, 3)
    expect(await row(o.id)).toMatchObject({ amount: 300, billable_now: 300 })
    for (const res of [await partnerBill(line(o.id, 301)), await adminBill([line(o.id, 301)]), await askPayment(o.id, 301)]) {
      expect(res.status).toBe(400)
      expect(res.data.message).toContain("at most 300")
    }
    expect((await partnerBill(line(o.id, 300))).status).toBe(201)
  })

  describe("the supplier's own submit-payment", () => {
    it("allows the agreed advance before delivery, then never adds it to what arrived", async () => {
      const plain = await seedOrder()
      const refused = await askPayment(plain.id, 1)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toContain("at most 0 on this order now")

      const o = await seedOrder({ payment_terms: "advance", advance_percent: 50 })
      const over = await askPayment(o.id, 501)
      expect(over.status).toBe(400)
      expect(over.data.message).toContain("at most 500 on this order now")
      expect((await askPayment(o.id, 500)).status).toBe(200)

      await receive(o.id, o.cotton, 4)
      expect((await askPayment(o.id, 1)).status).toBe(400)
      await receive(o.id, o.silk, 1)
      expect((await askPayment(o.id, 201)).status).toBe(400)
      expect((await askPayment(o.id, 200)).status).toBe(200)
    })

    it("is refused the same way through the partner MCP tool", async () => {
      const o = await seedOrder()
      await receive(o.id, o.cotton, 3)
      const call = (amount: number) =>
        settle(
          api.post(
            "/partners/mcp",
            {
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: { name: "submit_inventory_order_payment", arguments: { orderId: o.id, amount, confirm: true } },
            },
            { headers: { ...partner.headers, Accept: "application/json, text/event-stream" } }
          )
        )
      expect(JSON.stringify((await call(301)).data)).toContain("at most 300 on this order now")
      expect(await paymentsOn(o.id)).toHaveLength(0)
      await call(300)
      expect(await paymentsOn(o.id)).toHaveLength(1)
    })

    it("cannot ask again for goods a payout already claims", async () => {
      const o = await seedOrder()
      await receive(o.id, o.cotton, 3)
      expect((await partnerBill(line(o.id, 200))).status).toBe(201)
      expect((await askPayment(o.id, 101)).status).toBe(400)
      expect((await askPayment(o.id, 100)).status).toBe(200)
    })

    it("does not count a payment twice once staff linked it to the payout it pays", async () => {
      const o = await seedOrder()
      await receive(o.id, o.cotton, 4)
      const paid = (await askPayment(o.id, 200)).data.payment
      const claim = (await partnerBill(line(o.id, 200))).data.payment_submission
      // Unlinked, they are 400 of 400.
      expect((await askPayment(o.id, 1)).status).toBe(400)
      const linked = await settle(
        api.post(`/admin/payments/${paid.id}/settles`, { payment_submission_id: claim.id }, admin)
      )
      expect(linked.status).toBeLessThan(300)
      expect((await askPayment(o.id, 201)).status).toBe(400)
      expect((await askPayment(o.id, 200)).status).toBe(200)
    })

    it("two requests at the same moment cannot both be allowed, and a retry replays", async () => {
      const o = await seedOrder()
      await receive(o.id, o.cotton, 3)
      const results = await Promise.all([askPayment(o.id, 300), askPayment(o.id, 300), askPayment(o.id, 300)])
      expect(results.map((r) => r.status).sort()).toEqual([200, 400, 400])

      const again = await seedOrder()
      await receive(again.id, again.cotton, 3)
      const key = { idempotency_key: `k-${again.id}` }
      const twice = await Promise.all([askPayment(again.id, 300, key), askPayment(again.id, 300, key)])
      expect(twice.map((r) => r.status)).toEqual([200, 200])
      expect(await paymentsOn(again.id)).toHaveLength(1)
    })
  })

  it("two claims sent at the same moment cannot both take the same goods", async () => {
    const o = await seedOrder()
    await receive(o.id, o.cotton, 3)
    const results = await Promise.all([
      partnerBill(line(o.id, 300)),
      adminBill([line(o.id, 300)]),
      partnerBill(line(o.id, 300)),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([201, 400, 400])
    expect((await row(o.id)).claimed_total).toBe(300)
  })

  it("an edit cannot take a line past what arrived; a lower figure and a note still save", async () => {
    const o = await seedOrder()
    await receive(o.id, o.cotton, 3)
    const made = await adminBill([line(o.id, 200)])
    const sub = made.data.payment_submission
    const detail = (await api.get(`/admin/payment-submissions/${sub.id}`, admin)).data.payment_submission
    const patch = (body: any) =>
      settle(api.patch(`/admin/payment-submissions/${sub.id}/items/${detail.items[0].id}`, body, admin))

    const over = await patch({ amount: 301 })
    expect(over.status).toBe(400)
    expect(over.data.message).toContain("at most 300 can be billed now")
    // The same money by another route: a rate times a quantity.
    expect((await patch({ unit_amount: 101, quantity: 3 })).status).toBe(400)
    expect((await patch({ amount: 300 })).status).toBe(200)

    // Goods taken back off the record: the line is now over, but a note is not money.
    await receive(o.id, o.cotton, -1)
    expect((await patch({ metadata: { checked: true } })).status).toBe(200)
    expect((await patch({ amount: 250 })).status).toBe(400)
    expect((await patch({ amount: 200 })).status).toBe(200)
    expect((await row(o.id)).claimed_total).toBe(200)
  })

  it("a Draft written before a receipt was corrected cannot be submitted over it", async () => {
    const o = await seedOrder()
    await receive(o.id, o.cotton, 3)
    const draft = (await adminBill([line(o.id, 300)], { status: "Draft" })).data.payment_submission
    const submit = () => settle(api.post(`/admin/payment-submissions/${draft.id}/submit`, {}, admin))

    await receive(o.id, o.cotton, -1)
    const refused = await submit()
    expect(refused.status).toBe(400)
    expect(refused.data.message).toContain("at most 200 can be billed now")

    await receive(o.id, o.cotton, 1)
    expect((await submit()).status).toBe(200)
  })

  it("money already paid ahead can still be recorded by staff after a part delivery, never by the partner", async () => {
    const o = await seedOrder()
    await receive(o.id, o.cotton, 3)
    const ahead = { paid_ahead_note: "Founder paid by bank transfer" }

    expect((await partnerBill(line(o.id, 800, ahead))).status).toBe(400)
    expect((await adminBill([line(o.id, 1001, ahead)])).status).toBe(400)
    const draft = await adminBill([line(o.id, 800, ahead)], { status: "Draft" })
    expect(draft.status).toBe(201)
    // The reason travels with the line.
    const submitted = await settle(
      api.post(`/admin/payment-submissions/${draft.data.payment_submission.id}/submit`, {}, admin)
    )
    expect(submitted.status).toBe(200)
  })

  it("an agreed advance is not cut back by the first small delivery", async () => {
    const o = await seedOrder({ payment_terms: "advance", advance_percent: 50 })
    await receive(o.id, o.cotton, 1)
    expect((await partnerBill(line(o.id, 501))).status).toBe(400)
    expect((await partnerBill(line(o.id, 500))).status).toBe(201)
  })

  describe("what staff are told before and on approving", () => {
    const method = () =>
      api.post(
        `/admin/payments/partners/${partnerId}/methods`,
        { type: "bank_account", account_name: "Test", bank_name: "Test" },
        admin
      )
    const detail = async (id: string) => (await api.get(`/admin/payment-submissions/${id}`, admin)).data
    const approve = (id: string, extra: any = {}) =>
      settle(api.post(`/admin/payment-submissions/${id}/review`, { action: "approve", ...extra }, admin))

    it("a claim over the limit is flagged on the page and in the answer, and still approves", async () => {
      await method()
      const o = await seedOrder()
      await receive(o.id, o.cotton, 3)
      const claim = (await partnerBill(line(o.id, 300))).data.payment_submission
      expect((await detail(claim.id)).approval_check).toMatchObject({ warnings: [], needs_confirmation: false })

      await receive(o.id, o.cotton, -1)
      const before = (await detail(claim.id)).approval_check
      expect(before).toMatchObject({ needs_confirmation: true, orders: [{ claimed: 300, allowed: 200, recorded_paid: 0 }] })
      expect(before.warnings.map((w: any) => w.code)).toEqual(["over_limit"])

      const typed = async (amount: any) =>
        settle(api.get(`/admin/payment-submissions/${claim.id}/approval-check?amount_override=${amount}`, admin))
      expect((await typed(200)).data.approval_check.needs_confirmation).toBe(false)
      expect((await typed(201)).data.approval_check.needs_confirmation).toBe(true)
      expect((await typed("abc")).status).toBe(400)

      const res = await approve(claim.id)
      expect(res.status).toBe(200)
      expect(res.data.approval_check).toEqual(before)
      const after = await detail(claim.id)
      expect(after.payment_submission.status).toBe("Approved")
      expect(after.approval_check).toMatchObject({ needs_confirmation: false, warnings: [{ code: "over_limit" }] })
    })

    it("an order already paid is flagged; a payment linked to another claim is not held against this one", async () => {
      await method()
      const o = await seedOrder()
      await receive(o.id, o.cotton, 4)
      const paid = (await askPayment(o.id, 200)).data.payment
      const first = (await partnerBill(line(o.id, 200))).data.payment_submission
      const second = (await partnerBill(line(o.id, 200))).data.payment_submission
      for (const claim of [first, second]) {
        expect((await detail(claim.id)).approval_check).toMatchObject({
          needs_confirmation: false,
          orders: [{ allowed: 200, recorded_paid: 200, recorded_pending: 200, warnings: [{ code: "already_paid" }] }],
        })
      }

      const linked = await settle(api.post(`/admin/payments/${paid.id}/settles`, { payment_submission_id: first.id }, admin))
      expect(linked.status).toBeLessThan(300)
      expect((await detail(second.id)).approval_check).toMatchObject({
        warnings: [],
        orders: [{ recorded_paid: 200, recorded_for_other_claims: 200 }],
      })
      expect((await approve(first.id)).data.approval_check.warnings).toMatchObject([{ code: "already_paid" }])
      // Approved now, and that payment is how it was paid.
      expect((await detail(first.id)).approval_check.warnings).toEqual([])
    })

    it("one claim over two orders is weighed order by order, and rejecting returns no check", async () => {
      const [a, b] = [await seedOrder(), await seedOrder()]
      await receive(a.id, a.cotton, 3)
      await receive(b.id, b.silk, 1)
      const claim = (await adminBill([line(a.id, 300), line(b.id, 300)])).data.payment_submission
      await receive(b.id, b.silk, -1)
      const { approval_check } = await detail(claim.id)
      const by = Object.fromEntries(approval_check.orders.map((o: any) => [o.inventory_order_id, o]))
      expect(by[a.id].warnings).toEqual([])
      expect(by[b.id]).toMatchObject({ claimed: 300, allowed: 0, warnings: [{ code: "over_limit" }] })

      const rejected = await settle(
        api.post(`/admin/payment-submissions/${claim.id}/review`, { action: "reject", rejection_reason: "no" }, admin)
      )
      expect(rejected.status).toBe(200)
      expect(rejected.data.approval_check).toBeNull()
    })
  })

  it("a rejected claim gives its goods back", async () => {
    const o = await seedOrder()
    await receive(o.id, o.cotton, 3)
    const first = (await partnerBill(line(o.id, 300))).data.payment_submission
    const rejected = await settle(
      api.post(`/admin/payment-submissions/${first.id}/review`, { action: "reject", rejection_reason: "wrong bill" }, admin)
    )
    expect(rejected.status).toBe(200)
    expect((await partnerBill(line(o.id, 300))).status).toBe(201)
  })
})
