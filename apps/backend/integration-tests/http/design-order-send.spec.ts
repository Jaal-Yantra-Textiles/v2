import * as fs from "fs"
import * as path from "path"
import { createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { ensureCartPaymentCollection } from "../../src/lib/payments/ensure-cart-collection"
import { EMAIL_TEMPLATES_MODULE } from "../../src/modules/email_templates"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

/**
 * "Send this design order to the customer" — POST
 * /admin/designs/orders/:lineItemId/send.
 *
 * The same email creation sends, on its own, to the order's own buyer only.
 * PayU is faked at `fetch`; mail goes to the local notification provider, so
 * "exactly one mail" is a count of notification rows for the cart.
 */
setupSharedTestSuite(() => {
  describe("send a design order to its buyer", () => {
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

      buyerEmail = `send-buyer-${Date.now()}@example.com`
      const [customer] = await (container.resolve(Modules.CUSTOMER) as any).createCustomers([
        { email: buyerEmail, first_name: "Send", last_name: "Buyer" },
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
            description: "send to buyer",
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

    /** Every design-order email for this cart, whoever it was addressed to. */
    const allEmailsFor = async (cartId: string) => {
      const notifications: any = getContainer().resolve(Modules.NOTIFICATION)
      const rows = await notifications.listNotifications(
        { template: "design-order-created" },
        { take: 2000 }
      )
      return (rows ?? []).filter((n: any) => n.data?.cart_id === cartId)
    }
    const send = (lineId: string, body: unknown = {}) =>
      post(`/admin/designs/orders/${lineId}/send`, body)

    const mk = async (body: Record<string, unknown> = {}, currency = "inr", country = "in") => {
      const design = await newDesign("Send Piece", currency)
      const res = await post("/admin/designs/draft-order", {
        design_ids: [design],
        price_overrides: { [design]: 1000 },
        quantities: { [design]: 6 },
        override_currency: currency,
        currency_code: currency,
        country_code: country,
        ...body,
      })
      expect(res.status).toBe(200)
      const cartId = res.data.cart.id as string
      return { design, cartId, line: (await linesByDesign(cartId))[design].id }
    }

    /** Move the last recorded send back in time, as if minutes had passed. */
    const ageLastSend = async (cartId: string, minutes: number) => {
      const carts: any = getContainer().resolve(Modules.CART)
      const cart = await carts.retrieveCart(cartId, { select: ["id", "metadata"] })
      const sends = [...(cart.metadata?.buyer_sends ?? [])]
      sends[sends.length - 1] = {
        ...sends[sends.length - 1],
        at: new Date(Date.now() - minutes * 60_000).toISOString(),
      }
      await carts.updateCarts(cartId, { metadata: { ...cart.metadata, buyer_sends: sends } })
    }

    it("previews without sending, sends exactly one mail to the attached buyer, records who sent it, and refuses a double click", async () => {
      calls.length = 0
      const o = await mk({ customer_id: customerId, deposit_pct: 70 })
      // Creation mailed the buyer once and made one PayU link.
      expect(await allEmailsFor(o.cartId)).toHaveLength(1)
      expect(linkCreates()).toHaveLength(1)

      // ── preview: reads only ───────────────────────────────────────────────
      const pre = await send(o.line, { preview: true })
      expect(pre.status).toBe(200)
      const p = pre.data.design_order_send
      expect(p).toEqual(
        expect.objectContaining({
          preview: true,
          cart_id: o.cartId,
          to: buyerEmail,
          subject: "Your order is ready",
          currency_code: "inr",
          piece_count: 6,
          payment_link: null,
          email: null,
          sends: [],
        })
      )
      expect(p.items).toEqual([
        expect.objectContaining({ quantity: 6, unit_price: 1000, line_total: 6000 }),
      ])
      // 6 × 1000 + 5% = 6300; 70% = 4410 due now.
      expect(p.total).toBeCloseTo(6300, 2)
      expect(p.tax_total).toBeCloseTo(300, 2)
      expect(p.deposit.amount).toBeCloseTo(4410, 2)
      expect(p.deposit.balance_amount).toBeCloseTo(1890, 2)
      expect(p.due_now).toBeCloseTo(4410, 2)
      expect(p.payment_link_reason).toMatch(/made when this is sent/)
      expect(await allEmailsFor(o.cartId)).toHaveLength(1)
      expect(linkCreates()).toHaveLength(1)
      expect((await readCart(o.cartId)).items).toHaveLength(1)

      // ── refused at the door: nothing goes ─────────────────────────────────
      for (const body of [
        { to_email: "not-an-email" },
        { preview: "yes" },
        { cc: "other@example.com" },
        { to_email: ["a@example.com"] },
      ]) {
        const res = await send(o.line, body)
        expect([JSON.stringify(body), res.status]).toEqual([JSON.stringify(body), 400])
      }
      // 🔴 Another address is refused, on a preview and on a send.
      for (const preview of [true, false]) {
        const res = await send(o.line, { preview, to_email: "someone-else@example.com" })
        expect([res.status, res.data.reason]).toEqual([400, "to_email_mismatch"])
      }
      expect(await allEmailsFor(o.cartId)).toHaveLength(1)

      // ── the send ──────────────────────────────────────────────────────────
      const sent = await send(o.line)
      expect(sent.status).toBe(200)
      const s = sent.data.design_order_send
      expect(s.preview).toBe(false)
      expect(s.email).toEqual({ sent: true, to: buyerEmail, reason: null })
      expect(s.payment_link).toBeTruthy()
      expect(s.sends).toHaveLength(1)
      expect(s.sends[0].to).toBe(buyerEmail)
      expect(typeof s.sends[0].by).toBe("string")
      expect(s.sends[0].by.length).toBeGreaterThan(0)

      const mails = await allEmailsFor(o.cartId)
      expect(mails).toHaveLength(2)
      expect(mails.every((m: any) => m.to === buyerEmail)).toBe(true)
      const latest = mails.sort(
        (x: any, y: any) => new Date(y.created_at).getTime() - new Date(x.created_at).getTime()
      )[0]
      expect(latest.data.item_count).toBe(6)
      expect(latest.data.items[0]).toEqual(
        expect.objectContaining({ quantity: 6, unit_price: 1000, line_total: 6000 })
      )
      expect(latest.data.total).toBeCloseTo(6300, 2)
      expect(latest.data.deposit.amount).toBeCloseTo(4410, 2)
      expect(latest.data.checkout_url).toBe(s.checkout_url)
      expect(latest.data.payment_link).toBe(s.payment_link)
      // The fresh PayU link asks for the deposit.
      expect(linkCreates()).toHaveLength(2)
      expect(linkCreates()[1].body.subAmount).toBe(4410)

      // The order remembers it, and the page can show it.
      const detail = (await api.get(`/admin/designs/orders/${o.line}`, adminHeaders)).data.design_order
      expect(detail.buyer_sends).toHaveLength(1)
      expect(detail.buyer_sends[0].to).toBe(buyerEmail)

      // ── a double click ────────────────────────────────────────────────────
      const again = await send(o.line)
      expect([again.status, again.data.reason]).toEqual([429, "sent_recently"])
      expect(await allEmailsFor(o.cartId)).toHaveLength(2)
      expect(linkCreates()).toHaveLength(2)

      // Three minutes on, it may go again — and naming the buyer's own email is fine.
      await ageLastSend(o.cartId, 3)
      const later = await send(o.line, { to_email: buyerEmail.toUpperCase() })
      expect(later.status).toBe(200)
      expect(later.data.design_order_send.sends).toHaveLength(2)
      expect(await allEmailsFor(o.cartId)).toHaveLength(3)
    })

    it("refuses, and mails nobody, when there is no buyer, the order is paid, cancelled or converted", async () => {
      // Unknown line.
      expect((await send("cali_01FAKENOSUCHLINE")).status).toBe(404)

      // Nobody attached.
      const nobody = await mk()
      for (const body of [{}, { preview: true }, { to_email: "typed-in@example.com" }]) {
        const res = await send(nobody.line, body)
        expect([res.status, res.data.reason]).toEqual([409, "no_buyer"])
      }
      expect(await allEmailsFor(nobody.cartId)).toHaveLength(0)

      // Deposit already paid: this email would ask for it again.
      const paid = await mk({ customer_id: customerId, deposit_pct: 50 })
      const schedules: any = getContainer().resolve("payment_schedule")
      await schedules.markDepositPaid((await schedule(paid.cartId)).id, "01FAKEREF")
      const r1 = await send(paid.line)
      expect([r1.status, r1.data.reason]).toEqual([409, "deposit_paid"])
      expect(r1.data.message).toMatch(/request_order_balance/)
      expect(await allEmailsFor(paid.cartId)).toHaveLength(1)

      // The checkout already holds the buyer's payment.
      const held = await mk({ customer_id: customerId })
      const open = await openCheckout(held.cartId)
      await (getContainer().resolve(Modules.PAYMENT) as any).authorizePaymentSession(open.sessionId, {})
      const r2 = await send(held.line)
      expect([r2.status, r2.data.reason]).toEqual([409, "payment_received"])
      expect(await allEmailsFor(held.cartId)).toHaveLength(1)

      // Cancelled.
      const gone = await mk({ customer_id: customerId })
      const cancel = await post(`/admin/designs/orders/${gone.line}/cancel`, {
        reason: "Buyer changed their mind",
        notify_buyer: false,
      })
      expect(cancel.status).toBe(200)
      const r3 = await send(gone.line)
      expect([r3.status, r3.data.reason]).toEqual([409, "cancelled"])
      expect(await allEmailsFor(gone.cartId)).toHaveLength(1)

      // Converted: the order's own tools take over.
      const done = await mk({ customer_id: customerId })
      const conv = await post(`/admin/designs/orders/${done.line}/convert`, { payment_mode: "cod" })
      expect(conv.status).toBe(200)
      const r4 = await send(done.line)
      expect([r4.status, r4.data.reason]).toEqual([409, "cart_completed"])
      expect(r4.data.message).toMatch(/send_order_invoice/)
      expect(await allEmailsFor(done.cartId)).toHaveLength(1)
    })

    it("a non-INR order is sent with the checkout link and no PayU link", async () => {
      calls.length = 0
      const o = await mk({ customer_id: customerId, deposit_pct: 70 }, "aud", "au")
      const before = (await allEmailsFor(o.cartId)).length

      const pre = await send(o.line, { preview: true })
      expect(pre.status).toBe(200)
      expect(pre.data.design_order_send.currency_code).toBe("aud")
      expect(pre.data.design_order_send.payment_link_reason).toMatch(/INR/)
      expect(pre.data.design_order_send.due_now).toBeCloseTo(
        pre.data.design_order_send.total * 0.7,
        2
      )

      const sent = await send(o.line)
      expect(sent.status).toBe(200)
      const s = sent.data.design_order_send
      expect(s.payment_link).toBeNull()
      expect(s.payment_link_reason).toMatch(/INR/)
      expect(linkCreates()).toHaveLength(0)
      // One more mail exactly when it went; none when it could not.
      const after = await allEmailsFor(o.cartId)
      expect(after.length).toBe(before + (s.email.sent ? 1 : 0))
      expect(s.sends).toHaveLength(s.email.sent ? 1 : 0)
      if (s.email.sent) {
        const latest = after.sort(
          (x: any, y: any) => new Date(y.created_at).getTime() - new Date(x.created_at).getTime()
        )[0]
        expect(latest.to).toBe(buyerEmail)
        expect(latest.data.payment_link).toBeNull()
        expect(latest.data.currency_code).toBe("aud")
      }
    })
  })
})
