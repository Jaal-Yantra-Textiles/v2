import * as fs from "fs"
import * as path from "path"
import { createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { ensureCartPaymentCollection } from "../../src/lib/payments/ensure-cart-collection"
import { EMAIL_TEMPLATES_MODULE } from "../../src/modules/email_templates"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

/**
 * A design line's QUANTITY.
 *
 * Every design line used to be written as one piece, so a batch of six read
 * "1 × (the whole batch price)" on the order, the invoice and the maker's run.
 * Staff can now set the quantity on an unpaid, unconverted design order: at
 * create and amend (`quantities`), and on a line already there (reprice).
 *
 * PayU is faked at `fetch` (nothing leaves the process); emails go to the
 * local notification provider. The buyer's open checkout is a payment
 * collection with a pending session on the system provider — the shape a
 * card session leaves before the buyer has paid.
 */
setupSharedTestSuite(() => {
  describe("design order line quantity", () => {
    const { api, getContainer } = getSharedTestEnv()
    let adminHeaders: { headers: Record<string, string> }
    let customerId: string
    let buyerEmail: string
    const realFetch = global.fetch
    const savedEnv: Record<string, string | undefined> = {}
    const ENV_KEYS = [
      "PAYU_CLIENT_ID",
      "PAYU_CLIENT_SECRET",
      "PAYU_MERCHANT_ID",
      "PAYU_ONEAPI_MODE",
      "PAYU_MERCHANT_KEY",
      "PAYU_MERCHANT_SALT",
    ]
    const calls: { url: string; method: string; body?: any }[] = []
    let invoiceSeq = 0

    const ensureRegion = async (currency: string, country: string, rate: number) => {
      const container = getContainer()
      const { regions } = (await api.get("/admin/regions?limit=100", adminHeaders)).data
      const has = (regions ?? []).some(
        (r: any) =>
          String(r.currency_code).toLowerCase() === currency &&
          (r.countries ?? []).some((c: any) => c.iso_2 === country)
      )
      if (!has) {
        await (container.resolve(Modules.REGION) as any).createRegions({
          name: `Quantity ${currency.toUpperCase()}`,
          currency_code: currency,
          countries: [country],
          automatic_taxes: true,
        })
      }
      const tax: any = container.resolve(Modules.TAX)
      if (!(await tax.listTaxRegions({ country_code: country })).length) {
        await createTaxRegionsWorkflow(container).run({
          input: [
            {
              country_code: country,
              provider_id: "tp_system",
              default_tax_rate: { name: "GST", code: "GST", rate },
            } as any,
          ],
        })
      }
    }

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)

      await ensureRegion("inr", "in", 5)
      await ensureRegion("aud", "au", 10)

      const html = fs.readFileSync(
        path.join(__dirname, "../../src/scripts/templates/design-order-created.html"),
        "utf8"
      )
      const templates: any = container.resolve(EMAIL_TEMPLATES_MODULE)
      const payload = {
        name: "Design order created",
        template_key: "design-order-created",
        subject: "Your order is ready",
        html_content: html,
        from: "orders@example.com",
        template_type: "email",
        locale: "en",
        is_active: true,
      }
      const [existing] = await templates.listEmailTemplates({ template_key: "design-order-created" })
      if (existing) await templates.updateEmailTemplates({ id: existing.id, ...payload })
      else await templates.createEmailTemplates(payload)

      buyerEmail = `quantity-buyer-${Date.now()}@example.com`
      const [customer] = await (container.resolve(Modules.CUSTOMER) as any).createCustomers([
        { email: buyerEmail, first_name: "Batch", last_name: "Buyer" },
      ])
      customerId = customer.id

      for (const k of ENV_KEYS) savedEnv[k] = process.env[k]
      Object.assign(process.env, {
        PAYU_CLIENT_ID: "cid",
        PAYU_CLIENT_SECRET: "sec",
        PAYU_MERCHANT_ID: "mid",
        PAYU_ONEAPI_MODE: "test",
      })
      delete process.env.PAYU_MERCHANT_KEY
      delete process.env.PAYU_MERCHANT_SALT

      global.fetch = (async (url: any, init: any = {}) => {
        const u = String(url)
        if (!/payu\.in/.test(u)) return realFetch(url, init)
        const body =
          typeof init.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : init.body
        calls.push({ url: u, method: init.method || "GET", body })
        const json = (b: any) => new Response(JSON.stringify(b), { status: 200 })
        if (u.includes("/oauth/token")) return json({ access_token: "tok" })
        if (init.method === "PUT") return json({ status: 0, result: {} })
        if (/\/payment-links$/.test(u) && init.method === "POST") {
          const inv = body?.invoiceNumber || `inv_fake_${++invoiceSeq}`
          return json({
            status: 0,
            result: { paymentLink: `https://u.payu.in/fake/${inv}`, invoiceNumber: inv },
          })
        }
        return json({ status: 0, result: {} })
      }) as any
    })

    afterAll(() => {
      global.fetch = realFetch
      for (const k of ENV_KEYS) {
        if (savedEnv[k] === undefined) delete process.env[k]
        else process.env[k] = savedEnv[k]
      }
    })

    // ── helpers ──────────────────────────────────────────────────────────────

    const newDesign = async (name: string, currency = "inr") =>
      (
        await api.post(
          "/admin/designs",
          {
            name: `${name} ${Date.now()}-${Math.round(Math.random() * 1e6)}`,
            description: "line quantity",
            design_type: "Original",
            status: "Commerce_Ready",
            priority: "Medium",
            estimated_cost: 1000,
            cost_currency: currency,
          },
          adminHeaders
        )
      ).data.design.id as string

    const post = (url: string, body: unknown) =>
      api.post(url, body, adminHeaders).catch((e: any) => e.response)
    const reprice = (lineId: string, body: unknown) =>
      post(`/admin/designs/orders/${lineId}/reprice`, body)

    const readCart = async (cartId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "cart",
        fields: [
          "id",
          "currency_code",
          "subtotal",
          "tax_total",
          "total",
          "items.id",
          "items.quantity",
          "items.unit_price",
          "items.metadata",
          "payment_collection.id",
          "payment_collection.amount",
          "payment_collection.payment_sessions.id",
        ],
        filters: { id: cartId },
      })
      return data[0]
    }

    /** design id → its cart line, as the cart has it now. */
    const linesByDesign = async (cartId: string) => {
      const cart = await readCart(cartId)
      const out: Record<string, { id: string; quantity: number; unit_price: number }> = {}
      for (const li of cart.items ?? []) {
        out[String(li.metadata?.design_id)] = {
          id: li.id,
          quantity: Number(li.quantity),
          unit_price: Number(li.unit_price),
        }
      }
      return out
    }

    /** What a buyer opening checkout leaves: a payment request with a pending session. */
    const openCheckout = async (cartId: string) => {
      const container = getContainer()
      const cart = await readCart(cartId)
      const { id } = await ensureCartPaymentCollection(container, cart)
      const payments: any = container.resolve(Modules.PAYMENT)
      const [collection] = await payments.listPaymentCollections({ id }, { select: ["id", "amount"] })
      const session = await payments.createPaymentSession(id, {
        provider_id: "pp_system_default",
        currency_code: cart.currency_code,
        amount: Number(collection.amount),
        data: {},
      })
      return { collectionId: id as string, amount: Number(collection.amount), sessionId: session.id as string }
    }

    const sessionExists = async (sessionId: string) =>
      (
        await (getContainer().resolve(Modules.PAYMENT) as any).listPaymentSessions({ id: [sessionId] })
      ).length > 0

    const emailsFor = async (cartId: string) => {
      const notifications: any = getContainer().resolve(Modules.NOTIFICATION)
      const rows = await notifications.listNotifications({ to: buyerEmail })
      return (rows ?? []).filter(
        (n: any) => n.template === "design-order-created" && n.data?.cart_id === cartId
      )
    }

    const linkCreates = () =>
      calls.filter((c) => c.method === "POST" && /\/payment-links$/.test(c.url))

    const schedule = async (cartId: string) =>
      (getContainer().resolve("payment_schedule") as any).findByCartId(cartId)

    // ── 1. the real shape: 4 lines, 70% deposit, quantities 6/10/2/1 ─────────

    it("sets 6/10/2/1 at per-piece prices: same total, same deposit, payment request refreshed, then order + runs carry the quantities", async () => {
      calls.length = 0
      const [a, b, c, d] = [
        await newDesign("Batch Kurta"),
        await newDesign("Batch Shirt"),
        await newDesign("Batch Stole"),
        await newDesign("Batch Jacket"),
      ]
      const created = await post("/admin/designs/draft-order", {
        design_ids: [a, b, c, d],
        // The batch prices, as staff first entered them: one line per batch.
        price_overrides: { [a]: 6000, [b]: 10000, [c]: 2000, [d]: 2000 },
        override_currency: "inr",
        currency_code: "inr",
        country_code: "in",
        customer_id: customerId,
        deposit_pct: 70,
      })
      expect(created.status).toBe(200)
      const cartId = created.data.cart.id

      const before = await readCart(cartId)
      expect(Number(before.subtotal)).toBe(20000)
      expect(Number(before.tax_total)).toBeCloseTo(1000, 2)
      expect(Number(before.total)).toBeCloseTo(21000, 2)
      expect(Number((await schedule(cartId)).deposit_amount)).toBeCloseTo(14700, 2)
      expect(await emailsFor(cartId)).toHaveLength(1)
      expect(linkCreates()).toHaveLength(1)
      expect(linkCreates()[0].body.subAmount).toBe(14700)

      const lines = await linesByDesign(cartId)
      expect(Object.values(lines).map((l) => l.quantity)).toEqual([1, 1, 1, 1])

      // The buyer has checkout open, for the deposit.
      const first = await openCheckout(cartId)
      expect(first.amount).toBeCloseTo(14700, 2)

      // ── body fuzz: every one is a 400, and nothing moves ──────────────────
      const badQuantities: unknown[] = [0, -1, 1.5, 10001, 1e12, "6", "", null, true, [6], { n: 6 }]
      for (const q of badQuantities) {
        const res = await reprice(lines[a].id, { unit_price: 1000, quantity: q })
        expect([q, res.status, res.data.reason]).toEqual([q, 400, "not_a_quantity"])
      }
      for (const p of [0, -1, "abc", null, ""]) {
        const res = await reprice(lines[a].id, { unit_price: p, quantity: 6 })
        expect([p, res.status, res.data.reason]).toEqual([p, 400, "not_a_price"])
      }
      for (const body of [{}, [], { notify: true }, { quantity: undefined }]) {
        const res = await reprice(lines[a].id, body)
        expect([JSON.stringify(body), res.status]).toEqual([JSON.stringify(body), 400])
      }
      const afterFuzz = await readCart(cartId)
      expect(Number(afterFuzz.total)).toBeCloseTo(21000, 2)
      expect(afterFuzz.items.map((i: any) => Number(i.quantity))).toEqual([1, 1, 1, 1])
      // A refusal clears nothing: the buyer's open checkout is still theirs.
      expect(afterFuzz.payment_collection?.id).toBe(first.collectionId)
      expect(await sessionExists(first.sessionId)).toBe(true)
      expect(linkCreates()).toHaveLength(1)

      // ── the change itself ──────────────────────────────────────────────────
      const ra = await reprice(lines[a].id, { quantity: 6, unit_price: 1000 })
      expect(ra.status).toBe(200)
      const oa = ra.data.design_order_reprice
      expect(oa).toEqual(
        expect.objectContaining({
          line_item_id: lines[a].id,
          cart_id: cartId,
          unit_price: 1000,
          previous_unit_price: 6000,
          quantity: 6,
          previous_quantity: 1,
          line_total: 6000,
          cleared_payment_collection_id: first.collectionId,
          // 🔴 Nothing goes to the buyer unless notify is true.
          email: null,
        })
      )
      expect(oa.total).toBeCloseTo(21000, 2)
      expect(oa.tax_total).toBeCloseTo(1000, 2)
      expect(oa.deposit.deposit_pct).toBe(70)
      expect(oa.deposit.deposit_amount).toBeCloseTo(14700, 2)
      expect(oa.deposit.balance_amount).toBeCloseTo(6300, 2)
      expect(oa.payment_link).toBeTruthy()

      // The stale payment request is gone, session and all.
      expect(await sessionExists(first.sessionId)).toBe(false)
      expect((await readCart(cartId)).payment_collection ?? null).toBeNull()

      expect((await reprice(lines[b].id, { quantity: 10, unit_price: 1000 })).status).toBe(200)
      expect((await reprice(lines[c].id, { quantity: 2, unit_price: 1000 })).status).toBe(200)
      // The fourth line is already 1 × 2000: saying so again changes nothing.
      const same = await reprice(lines[d].id, { quantity: 1 })
      expect([same.status, same.data.reason]).toEqual([400, "unchanged"])

      // Read the rows back.
      const after = await readCart(cartId)
      const now = await linesByDesign(cartId)
      expect([now[a], now[b], now[c], now[d]].map((l) => [l.quantity, l.unit_price])).toEqual([
        [6, 1000],
        [10, 1000],
        [2, 1000],
        [1, 2000],
      ])
      expect(Number(after.subtotal)).toBe(20000)
      expect(Number(after.tax_total)).toBeCloseTo(1000, 2)
      expect(Number(after.total)).toBeCloseTo(21000, 2)
      const s = await schedule(cartId)
      expect(Number(s.deposit_amount)).toBeCloseTo(14700, 2)
      expect(Number(s.balance_amount)).toBeCloseTo(6300, 2)
      expect(s.deposit_status).toBe("pending")

      // Still exactly the one email from creation.
      expect(await emailsFor(cartId)).toHaveLength(1)
      // A fresh PayU link per change, each for the unchanged DEPOSIT.
      expect(linkCreates()).toHaveLength(4)
      expect(linkCreates().map((x) => x.body.subAmount)).toEqual([14700, 14700, 14700, 14700])

      // Checkout re-makes the payment request at the unchanged deposit.
      const second = await openCheckout(cartId)
      expect(second.collectionId).not.toBe(first.collectionId)
      expect(second.amount).toBeCloseTo(14700, 2)

      // ── the reads ──────────────────────────────────────────────────────────
      const detail = (await api.get(`/admin/designs/orders/${lines[a].id}`, adminHeaders)).data
        .design_order
      expect(detail.quantity).toBe(6)
      expect(Number(detail.price)).toBe(1000)
      expect(Number(detail.total_price)).toBe(20000)
      expect(
        detail.sibling_items.map((i: any) => Number(i.quantity)).sort((x: number, y: number) => x - y)
      ).toEqual([1, 2, 10])
      const list = (await api.get("/admin/designs/orders?limit=100", adminHeaders)).data.design_orders
      const row = list.find((o: any) => o.cart_id === cartId)
      expect(Number(row.total_price)).toBe(20000)
      expect(row.items.map((i: any) => Number(i.quantity)).sort((x: number, y: number) => x - y)).toEqual([
        1, 2, 6, 10,
      ])

      // ── notify: true is the only thing that emails ────────────────────────
      const told = await reprice(lines[d].id, { quantity: 2, notify: true })
      expect(told.status).toBe(200)
      expect(told.data.design_order_reprice.email).toEqual(
        expect.objectContaining({ sent: true, to: buyerEmail })
      )
      // (2 × 2000 more on the order: 22000 + 5% = 23100, 70% = 16170)
      expect(told.data.design_order_reprice.total).toBeCloseTo(23100, 2)
      expect(told.data.design_order_reprice.deposit.deposit_amount).toBeCloseTo(16170, 2)
      expect(told.data.design_order_reprice.cleared_payment_collection_id).toBe(second.collectionId)
      const mails = await emailsFor(cartId)
      expect(mails).toHaveLength(2)
      const latest = mails.sort(
        (x: any, y: any) => new Date(y.created_at).getTime() - new Date(x.created_at).getTime()
      )[0]
      // 6 + 10 + 2 + 2 pieces — pieces, not lines.
      expect(latest.data.item_count).toBe(20)
      expect(latest.data.items.map((i: any) => i.quantity).sort((x: number, y: number) => x - y)).toEqual([
        2, 2, 6, 10,
      ])
      // Back to one jacket, quietly.
      const back = await reprice(lines[d].id, { quantity: 1 })
      expect(back.status).toBe(200)
      expect(back.data.design_order_reprice.email).toBeNull()
      expect(back.data.design_order_reprice.total).toBeCloseTo(21000, 2)
      expect(await emailsFor(cartId)).toHaveLength(2)

      // ── convert: the order lines carry the quantities ─────────────────────
      const conv = await post(`/admin/designs/orders/${lines[a].id}/convert`, {
        payment_mode: "deposit",
      })
      expect(conv.status).toBe(200)
      const orderId = conv.data.design_order_conversion.order_id
      const order: any = await (getContainer().resolve(Modules.ORDER) as any).retrieveOrder(orderId, {
        relations: ["items"],
      })
      const orderQty: Record<string, number> = {}
      const orderLineOf: Record<string, string> = {}
      for (const oi of order.items) {
        orderQty[oi.metadata.design_id] = Number(oi.quantity)
        orderLineOf[oi.id] = oi.metadata.design_id
      }
      expect([orderQty[a], orderQty[b], orderQty[c], orderQty[d]]).toEqual([6, 10, 2, 1])
      const placed = (await api.get(`/admin/orders/${orderId}?fields=id,total,tax_total`, adminHeaders))
        .data.order
      expect(Number(placed.total)).toBeCloseTo(21000, 2)
      expect(Number(placed.tax_total)).toBeCloseTo(1000, 2)

      // ── produce: one run per line, each for the line's quantity ───────────
      const produced = await post(`/admin/orders/${orderId}/design/produce`, {})
      expect(produced.status).toBe(200)
      expect(produced.data.design_order_production.created).toBe(4)
      const runs = await (getContainer().resolve(PRODUCTION_RUNS_MODULE) as any).listProductionRuns(
        { order_id: [orderId] },
        { select: ["id", "quantity", "order_line_item_id", "design_id"] }
      )
      const runQty: Record<string, number> = {}
      for (const r of runs) runQty[orderLineOf[r.order_line_item_id]] = Number(r.quantity)
      expect([runQty[a], runQty[b], runQty[c], runQty[d]]).toEqual([6, 10, 2, 1])

      // ── once converted, the cart is not the place to change it ────────────
      const late = await reprice(lines[a].id, { quantity: 7 })
      expect([late.status, late.data.reason]).toEqual([409, "cart_completed"])
      expect((await linesByDesign(cartId))[a].quantity).toBe(6)
    })

    // ── 2. a non-INR order: no PayU link, same clearing ──────────────────────

    it("AUD order with a 70% deposit and an open payment session: cleared and re-made at the same deposit, and no PayU link", async () => {
      calls.length = 0
      const ids = [
        await newDesign("Aud Kurta", "aud"),
        await newDesign("Aud Shirt", "aud"),
        await newDesign("Aud Stole", "aud"),
        await newDesign("Aud Jacket", "aud"),
      ]
      const [a, b, c, d] = ids
      const created = await post("/admin/designs/draft-order", {
        design_ids: ids,
        price_overrides: { [a]: 600, [b]: 1000, [c]: 200, [d]: 200 },
        override_currency: "aud",
        currency_code: "aud",
        country_code: "au",
        customer_id: customerId,
        deposit_pct: 70,
      })
      expect(created.status).toBe(200)
      const cartId = created.data.cart.id
      // What amend and create do today for a non-INR cart: no link, and why.
      expect(created.data.payment_link).toBeNull()
      expect(created.data.payment_link_reason).toMatch(/INR/)

      const before = await readCart(cartId)
      expect(before.currency_code).toBe("aud")
      const total = Number(before.total)
      const tax = Number(before.tax_total)
      const deposit = Number((await schedule(cartId)).deposit_amount)
      expect(Number(before.subtotal)).toBe(2000)
      expect(deposit).toBeCloseTo(total * 0.7, 2)
      const emailsBefore = (await emailsFor(cartId)).length

      const open = await openCheckout(cartId)
      expect(open.amount).toBeCloseTo(deposit, 2)

      const lines = await linesByDesign(cartId)
      const ra = await reprice(lines[a].id, { quantity: 6, unit_price: 100 })
      expect(ra.status).toBe(200)
      const out = ra.data.design_order_reprice
      expect(out.currency_code).toBe("aud")
      expect(out.cleared_payment_collection_id).toBe(open.collectionId)
      expect(out.payment_link).toBeNull()
      expect(out.payment_link_reason).toMatch(/INR/)
      expect(out.checkout_url === null ? out.checkout_url_reason : out.checkout_url).toBeTruthy()
      expect(out.email).toBeNull()
      expect(await sessionExists(open.sessionId)).toBe(false)

      expect((await reprice(lines[b].id, { quantity: 10, unit_price: 100 })).status).toBe(200)
      expect((await reprice(lines[c].id, { quantity: 2, unit_price: 100 })).status).toBe(200)

      const after = await readCart(cartId)
      expect(Number(after.subtotal)).toBe(2000)
      expect(Number(after.tax_total)).toBeCloseTo(tax, 2)
      expect(Number(after.total)).toBeCloseTo(total, 2)
      expect(Number((await schedule(cartId)).deposit_amount)).toBeCloseTo(deposit, 2)
      expect(after.items.map((i: any) => Number(i.quantity)).sort((x: number, y: number) => x - y)).toEqual([
        1, 2, 6, 10,
      ])

      // PayU was never asked for a link, and the buyer was never written to.
      expect(linkCreates()).toHaveLength(0)
      expect((await emailsFor(cartId)).length).toBe(emailsBefore)

      // Checkout re-makes the payment request at the unchanged deposit.
      const again = await openCheckout(cartId)
      expect(again.collectionId).not.toBe(open.collectionId)
      expect(again.amount).toBeCloseTo(deposit, 2)
    })

    // ── 3. refusals, and the races ────────────────────────────────────────────

    it("refuses a paid or fixed deposit and a checkout holding a payment; concurrent writers leave one consistent order", async () => {
      const mk = async (body: Record<string, unknown> = {}) => {
        const design = await newDesign("Refusal Piece")
        const res = await post("/admin/designs/draft-order", {
          design_ids: [design],
          price_overrides: { [design]: 1000 },
          override_currency: "inr",
          currency_code: "inr",
          country_code: "in",
          ...body,
        })
        expect(res.status).toBe(200)
        const cartId = res.data.cart.id as string
        return { design, cartId, line: (await linesByDesign(cartId))[design].id }
      }
      const qty = async (o: { cartId: string; design: string }) =>
        (await linesByDesign(o.cartId))[o.design].quantity

      // An unknown line.
      const ghost = await reprice("cali_01FAKENOSUCHLINE", { quantity: 2 })
      expect(ghost.status).toBe(404)

      // A PAID deposit fixes the total.
      const paid = await mk({ deposit_pct: 50 })
      const schedules: any = getContainer().resolve("payment_schedule")
      await schedules.markDepositPaid((await schedule(paid.cartId)).id, "01FAKEREF")
      const r1 = await reprice(paid.line, { quantity: 6 })
      expect([r1.status, r1.data.reason]).toEqual([409, "has_deposit"])
      expect(await qty(paid)).toBe(1)

      // A FIXED-amount deposit may not fit a new total.
      const fixed = await mk({ deposit_amount: 300 })
      const r2 = await reprice(fixed.line, { quantity: 6 })
      expect([r2.status, r2.data.reason]).toEqual([409, "has_deposit"])
      expect(await qty(fixed)).toBe(1)

      // The buyer's payment landed first: money sits on the old figures.
      const held = await mk()
      const open = await openCheckout(held.cartId)
      await (getContainer().resolve(Modules.PAYMENT) as any).authorizePaymentSession(open.sessionId, {})
      const r3 = await reprice(held.line, { quantity: 6 })
      expect([r3.status, r3.data.reason]).toEqual([409, "collection_has_payments"])
      expect(await qty(held)).toBe(1)
      expect((await readCart(held.cartId)).payment_collection?.id).toBe(open.collectionId)

      // Two staff change the same line at once: both are answered, one after
      // the other, and the cart's money matches the quantity it ends on.
      const both = await mk()
      const [x, y] = await Promise.all([
        reprice(both.line, { quantity: 3 }),
        reprice(both.line, { quantity: 5 }),
      ])
      expect([x.status, y.status]).toEqual([200, 200])
      const endQty = await qty(both)
      expect([3, 5]).toContain(endQty)
      const bothCart = await readCart(both.cartId)
      expect(Number(bothCart.subtotal)).toBe(endQty * 1000)
      expect(Number(bothCart.total)).toBeCloseTo(endQty * 1000 * 1.05, 2)

      // A quantity change racing the convert: the order is made from the lines
      // as they stand — the change is either in it, or it was refused.
      const race = await mk()
      const [changed, conv] = await Promise.all([
        reprice(race.line, { quantity: 4 }),
        post(`/admin/designs/orders/${race.line}/convert`, { payment_mode: "cod" }),
      ])
      expect(conv.status).toBe(200)
      expect([200, 409]).toContain(changed.status)
      const order: any = await (getContainer().resolve(Modules.ORDER) as any).retrieveOrder(
        conv.data.design_order_conversion.order_id,
        { relations: ["items"] }
      )
      const orderQty = Number(order.items[0].quantity)
      expect(orderQty).toBe(await qty(race))
      expect(orderQty).toBe(changed.status === 200 ? 4 : 1)
    })

    // ── 4. quantities at create, preview and amend; amend's refusals are 400s ─

    it("takes quantities at preview, create and amend, and answers a refused product line with a 400 and the reason", async () => {
      const [a, b, c] = [
        await newDesign("Create Kurta"),
        await newDesign("Create Shirt"),
        await newDesign("Amend Stole"),
      ]
      const body = {
        design_ids: [a, b],
        price_overrides: { [a]: 1000, [b]: 2500 },
        quantities: { [a]: 6 },
        override_currency: "inr",
        currency_code: "inr",
        country_code: "in",
      }

      const preview = await post("/admin/designs/draft-order/preview", body)
      expect(preview.status).toBe(200)
      const pa = preview.data.estimates.find((e: any) => e.design_id === a)
      const pb = preview.data.estimates.find((e: any) => e.design_id === b)
      expect([pa.quantity, pa.unit_price, pa.line_total]).toEqual([6, 1000, 6000])
      expect([pb.quantity, pb.unit_price, pb.line_total]).toEqual([1, 2500, 2500])
      expect(preview.data.total).toBe(8500)

      // Refused at the door, before any cart exists.
      for (const quantities of [
        { [a]: 0 },
        { [a]: 1.5 },
        { [a]: "6" },
        { [a]: 10001 },
        { "01FAKENOTONORDER": 2 },
      ]) {
        const res = await post("/admin/designs/draft-order", { ...body, quantities })
        expect([JSON.stringify(quantities), res.status]).toEqual([JSON.stringify(quantities), 400])
      }

      const created = await post("/admin/designs/draft-order", body)
      expect(created.status).toBe(200)
      const cartId = created.data.cart.id
      let lines = await linesByDesign(cartId)
      expect([lines[a].quantity, lines[a].unit_price]).toEqual([6, 1000])
      expect([lines[b].quantity, lines[b].unit_price]).toEqual([1, 2500])
      let cart = await readCart(cartId)
      expect(Number(cart.subtotal)).toBe(8500)
      expect(Number(cart.total)).toBeCloseTo(8925, 2)

      const amendUrl = `/admin/designs/orders/${lines[a].id}/items`
      for (const quantities of [{ [c]: 0 }, { [c]: "3" }, { [a]: 2 }, [3]]) {
        const res = await post(amendUrl, {
          add_design_ids: [c],
          price_overrides: { [c]: 500 },
          quantities,
        })
        expect([JSON.stringify(quantities), res.status, res.data.reason]).toEqual([
          JSON.stringify(quantities),
          400,
          "bad_quantity",
        ])
      }
      expect((await readCart(cartId)).items).toHaveLength(2)

      const amend = await post(amendUrl, {
        add_design_ids: [c],
        price_overrides: { [c]: 500 },
        quantities: { [c]: 3 },
      })
      expect(amend.status).toBe(200)
      lines = await linesByDesign(cartId)
      expect([lines[c].quantity, lines[c].unit_price]).toEqual([3, 500])
      const listed = amend.data.design_order_amend.items.find((i: any) => i.design_id === c)
      expect([listed.quantity, listed.line_total]).toEqual([3, 1500])
      cart = await readCart(cartId)
      expect(Number(cart.subtotal)).toBe(10000)
      expect(Number(cart.total)).toBeCloseTo(10500, 2)

      // A shop product whose `design_id` is not the product's own design: the
      // caller's mistake. It answered 500 "Failed to amend this design order."
      const product = (
        await api.post(
          "/admin/products",
          {
            title: `Quantity Shirt ${Date.now()}`,
            status: "published",
            options: [{ title: "Size", values: ["M"] }],
            variants: [
              {
                title: "M",
                sku: `QTY-M-${Date.now()}`,
                manage_inventory: false,
                options: { Size: "M" },
                prices: [{ amount: 5000, currency_code: "inr" }],
              },
            ],
          },
          adminHeaders
        )
      ).data.product
      const own = await newDesign("Shirt Own Design")
      await api.post(`/admin/products/${product.id}/linkDesign`, { designId: own }, adminHeaders)
      const wrong = await post(amendUrl, {
        add_product_lines: [
          { variant_id: product.variants[0].id, price: 5000, fulfil: "make", design_id: b },
        ],
      })
      expect(wrong.status).toBe(400)
      expect(wrong.data.reason).toBe("bad_product_line")
      expect(wrong.data.message).toMatch(/is not linked to design/)
      // And the cart is as it was.
      expect((await readCart(cartId)).items).toHaveLength(3)
    })
  })
})
