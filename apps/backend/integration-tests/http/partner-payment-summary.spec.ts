/**
 * GET /admin/payments/partners/:id/summary — paid / unpaid per order — and the
 * body `record_partner_payment` sends to POST /admin/payments/link.
 *
 * Pins the core case: goods received with no payout are OWED in the
 * summary while the ledger's `outstanding` cannot see them; goods not counted
 * in are not owed; a payment split across two bills lands oldest first.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-payment-summary
 */
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner payment summary (per order)", () => {
    let adminHeaders: Record<string, any>

    beforeEach(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    const ok = (r: any, what: string) => {
      if (![200, 201].includes(r.status)) {
        throw new Error(`${what} failed ${r.status}: ${JSON.stringify(r.data)}`)
      }
      return r
    }
    const post = async (path: string, body: any, what: string) =>
      ok(await api.post(path, body, adminHeaders).catch((e: any) => e.response), what)

    async function createPartner() {
      const unique = Date.now() + Math.random().toString(36).slice(2, 6)
      const email = `pps-${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" })
      const login = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
      const res = await api.post(
        "/partners",
        {
          name: `PPS ${unique}`,
          handle: `pps-${unique}`,
          admin: { email, first_name: "T", last_name: "P" },
        },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      return res.data.partner.id as string
    }

    async function seedTemplates() {
      for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
        await api
          .post(
            "/admin/task-templates",
            { name, description: name, priority: "medium", estimated_duration: 30, eventable: false, notifiable: false },
            adminHeaders
          )
          .catch(() => undefined)
      }
    }

    async function orderFor(partnerId: string, tag: string, opts: { qty: number; price: number; date: string; receive: boolean }) {
      const item = await post("/admin/inventory-items", { sku: `PPS-${tag}-${Date.now()}`, title: `PPS ${tag}` }, "item")
      const loc = await post("/admin/stock-locations", { name: `PPS WH ${tag} ${Date.now()}` }, "location")
      const created = await post(
        "/admin/inventory-orders",
        {
          order_lines: [{ inventory_item_id: item.data.inventory_item.id, quantity: opts.qty, price: opts.price }],
          quantity: opts.qty,
          total_price: opts.qty * opts.price,
          status: "Pending",
          expected_delivery_date: opts.date,
          order_date: opts.date,
          shipping_address: {},
          stock_location_id: loc.data.stock_location.id,
        },
        "order"
      )
      const id = created.data.inventoryOrder.id as string
      await post(`/admin/inventory-orders/${id}/send-to-partner`, { partnerId }, "send-to-partner")
      if (opts.receive) {
        // Goods must have left the supplier before a receipt (same shortcut as
        // audit-postings-at-source.spec.ts).
        const svc: any = getContainer().resolve("inventory_orders")
        await svc.updateInventoryOrders({ id, status: "Delivered" })
        await post(`/admin/inventory-orders/${id}/receive`, {}, "receive")
      }
      return id
    }

    const summary = async (partnerId: string) =>
      ok(await api.get(`/admin/payments/partners/${partnerId}/summary`, adminHeaders), "summary").data
    const ledger = async (partnerId: string) =>
      ok(await api.get(`/admin/payments/partners/${partnerId}/ledger`, adminHeaders), "ledger").data

    it("owes received-but-unbilled goods, not uncounted ones, and spreads a split payment oldest first", async () => {
      await seedTemplates()
      const partnerId = await createPartner()
      const A = await orderFor(partnerId, "A", { qty: 4, price: 250, date: "2026-10-01T00:00:00.000Z", receive: true })
      const B = await orderFor(partnerId, "B", { qty: 2, price: 500, date: "2026-11-01T00:00:00.000Z", receive: true })
      const C = await orderFor(partnerId, "C", { qty: 1, price: 1000, date: "2026-12-01T00:00:00.000Z", receive: false })

      // Before any payout: the ledger sees nothing owed; the summary sees 2,000.
      const s0 = await summary(partnerId)
      expect(s0.partner.id).toBe(partnerId)
      const by0 = Object.fromEntries(s0.inventory_orders.map((r: any) => [r.inventory_order_id, r]))
      expect(by0[A]).toMatchObject({ unbilled: 1000, owed_now: 1000, state: "unbilled" })
      expect(by0[B]).toMatchObject({ unbilled: 1000, state: "unbilled" })
      expect(by0[C]).toMatchObject({ owed_now: 0, awaiting_receipt: 1000, state: "awaiting_receipt" })
      expect(s0.totals.owed_now).toBe(2000)
      expect(s0.totals.left_on_bills).toBe(0)
      // The same total "Who to pay" shows for this partner.
      expect(s0.totals.owed_now).toBe(s0.who_to_pay_total)
      expect((await ledger(partnerId)).totals.outstanding).toBe(0)

      // Raise draft bills for A and B.
      const payA = await post(
        "/admin/payment-submissions",
        { partner_id: partnerId, status: "Draft", inventory_order_lines: [{ inventory_order_id: A, amount: 1000 }] },
        "payout A"
      )
      const payB = await post(
        "/admin/payment-submissions",
        { partner_id: partnerId, status: "Draft", inventory_order_lines: [{ inventory_order_id: B, amount: 1000 }] },
        "payout B"
      )
      const subA = payA.data.payment_submission.id
      const subB = payB.data.payment_submission.id

      // A payment method to pay into, then the exact body record_partner_payment sends.
      const method = await post(
        `/admin/payments/partners/${partnerId}/methods`,
        { type: "bank_account", account_name: "PPS", account_number: "123456", bank_name: "PNB", ifsc_code: "PUNB0000001" },
        "method"
      )
      const methodId = method.data.paymentMethod?.id ?? method.data.payment_method?.id ?? method.data.id
      expect(methodId).toBeTruthy()

      const paid = await post(
        "/admin/payments/link",
        {
          payment: {
            amount: 1300,
            status: "Completed",
            payment_type: "Bank",
            payment_date: "2026-11-30",
            paid_to_id: methodId,
            metadata: { reference: "UTR-PPS-1" },
          },
          partnerIds: [partnerId],
          allocations: [
            { payment_submission_id: subA, amount: 1000 },
            { payment_submission_id: subB, amount: 300 },
          ],
        },
        "record payment"
      )
      expect(paid.status).toBe(201)

      const s1 = await summary(partnerId)
      const by1 = Object.fromEntries(s1.inventory_orders.map((r: any) => [r.inventory_order_id, r]))
      expect(by1[A]).toMatchObject({ billed: 1000, paid: 1000, owed_now: 0, state: "paid" })
      expect(by1[B]).toMatchObject({ billed: 1000, paid: 300, left_on_bills: 700, state: "part_paid" })
      expect(by1[A].payouts[0].payout_id).toBe(subA)
      expect(s1.totals.owed_now).toBe(700)
      expect(s1.totals.owed_now).toBe(s1.who_to_pay_total)
      // The bills half of the summary is the ledger, to the rupee.
      const l1 = await ledger(partnerId)
      expect(s1.totals.left_on_bills).toBe(l1.totals.outstanding)
      expect(s1.totals.ledger_outstanding).toBe(l1.totals.outstanding)
      // Oldest first.
      expect(s1.inventory_orders.map((r: any) => r.inventory_order_id)).toEqual([A, B, C])
      // The payment, its reference and the bills it actually paid.
      expect(s1.payments).toHaveLength(1)
      expect(s1.payments[0]).toMatchObject({ amount: 1300, reference: "UTR-PPS-1", unallocated: 0 })
      const applied = Object.fromEntries(
        s1.payments[0].applied.map((a: any) => [a.payment_submission_id, a.amount])
      )
      expect(applied).toEqual({ [subA]: 1000, [subB]: 300 })
    })

    it("404s an unknown partner", async () => {
      const r = await api
        .get(`/admin/payments/partners/does-not-exist/summary`, adminHeaders)
        .catch((e: any) => e.response)
      expect(r.status).toBe(404)
    })
  })
})
