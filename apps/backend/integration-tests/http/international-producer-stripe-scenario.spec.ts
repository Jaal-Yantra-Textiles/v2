/**
 * Selling and producing OUTSIDE India, with Stripe — in CI, with no Stripe key.
 *
 * Stripe is the in-memory stub in `helpers/stripe-stub.ts`: the server's own
 * Stripe providers (`pp_stripe_stripe`, and JYT's Australian account
 * `pp_stripe_stripe-au`) are registered and talk to it, so every amount,
 * currency and account below is what the server actually asked "Stripe" for.
 * The exchange rate is fixed (1 AUD = 55 INR) so converted figures are exact.
 *
 *   1. An Australian buyer's quote: deposit and balance go on the Stripe rail
 *      (never PayU), in AUD minor units; the balance is paid through the
 *      webhook, and a second delivery of the same webhook pays nothing more.
 *   2. Underpaid: an intent that took less than the balance never marks it paid.
 *   3. A shared partner store in Australia: checkout goes through JYT's AU
 *      account; a declined card places no order; the store fee accrues in AUD.
 *   4. A producer outside India is paid in their own currency, and a store
 *      sale on an AUD order is shared out in rupees at the recorded rate.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { installStripeStub, stripeFake } from "../helpers/stripe-stub"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PAYMENT_SCHEDULE_MODULE } from "../../src/modules/payment_schedule"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_BILLING_MODULE } from "../../src/modules/partner_billing"

// Every copy of `stripe` the server can load (the stock provider has its own version).
installStripeStub()
jest.mock("../../src/lib/fx/exchange-rate", () => ({
  ...jest.requireActual("../../src/lib/fx/exchange-rate"),
  fetchExchangeRate: jest.fn(async (from: string, to: string) =>
    from.toLowerCase() === to.toLowerCase()
      ? 1
      : from.toLowerCase() === "aud" && to.toLowerCase() === "inr"
        ? 55
        : from.toLowerCase() === "nzd"
          ? Promise.reject(new Error("Exchange rate not available for NZD→INR"))
          : 1
  ),
}))

jest.setTimeout(300 * 1000)

/**
 * The Stripe providers are registered from env when the server boots (in the
 * runner's beforeAll), so these are set at load time and put back afterwards:
 * a later spec file in the same worker must not inherit them.
 */
const ENV = {
  STRIPE_API_KEY: "sk_test_jyt_main_stub",
  STRIPE_WEBHOOK_SECRET: "whsec_main_stub",
  STRIPE_AU_KEY: "sk_test_jyt_au_stub",
  STRIPE_AU_WEBHOOK_SECRET: "whsec_au_stub",
} as const
const SAVED = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]))
Object.assign(process.env, ENV)

const MAIN = "pp_stripe_stripe"
const AU = "pp_stripe_stripe-au"
/** AUD is a two-decimal currency: Stripe holds cents. */
const cents = (n: number) => Math.round(Number(n) * 100)

setupSharedTestSuite(() => {
  describe("international buyers, stores and producers on Stripe (stubbed)", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()
    const schedules = () => container().resolve(PAYMENT_SCHEDULE_MODULE) as any
    const attempt = async (p: Promise<any>) => {
      try {
        const r = await p
        return { status: r.status as number, data: r.data }
      } catch (e: any) {
        return { status: e.response?.status as number, data: e.response?.data }
      }
    }
    const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, tries = 80): Promise<T> => {
      let v = await read()
      for (let i = 0; i < tries && !ok(v); i++) {
        await new Promise((r) => setTimeout(r, 250))
        v = await read()
      }
      return v
    }

    let au: QuoteFixture
    let admin: { headers: Record<string, string> }
    let store: { headers: Record<string, string> }

    const sydney = {
      first_name: "Mia",
      last_name: "Buyer",
      address_1: "1 George Street",
      city: "Sydney",
      province: "NSW",
      postal_code: "2000",
      country_code: "au",
      phone: "+61400000000",
    }

    beforeAll(async () => {
      await createAdminUser(container())
      admin = await getAuthHeaders(api())
      au = await setupQuoteFixture(api(), container, { currencyCode: "aud", countryCode: "au" })
      store = { headers: { "x-publishable-api-key": au.publishableKey } }
    })
    afterAll(() => {
      for (const [k, v] of Object.entries(SAVED)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    })
    beforeEach(() => {
      stripeFake.reset()
    })

    const setRegionProviders = async (ids: string[]) => {
      const r = await attempt(api().post(`/admin/regions/${au.regionId}`, { payment_providers: ids }, admin))
      expect(r.status).toBe(200)
    }

    /** The intent the server made for one payment session. */
    const intentFor = (sessionId: string) => {
      const found = stripeFake.all().filter((i) => i.metadata.session_id === sessionId)
      expect(found).toHaveLength(1)
      return found[0]
    }

    /** Start a Stripe session on a collection, as the shop does. */
    const stripeSession = async (collectionId: string, providerId: string) => {
      const r = await attempt(
        api().post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: providerId }, store)
      )
      expect({ status: r.status, data: r.status === 200 ? "ok" : r.data }).toEqual({ status: 200, data: "ok" })
      const session = (r.data.payment_collection.payment_sessions as any[]).find((s) => s.provider_id === providerId)
      expect(session).toBeTruthy()
      return session
    }

    /** Stripe's webhook for an intent, delivered to the provider's real hook route. */
    const webhook = (providerSlug: string, intentId: string, type = "payment_intent.succeeded") =>
      attempt(
        api().post(`/hooks/payment/${providerSlug}`, stripeFake.webhookBody(intentId, type), {
          headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=stub" },
          transformRequest: [(d: any) => d],
        })
      )

    /**
     * An Australian buyer accepts a quote with a 30% deposit and pays the
     * deposit by card through Stripe. Returns the order and its schedule.
     */
    const paidAudDepositOrder = async () => {
      await setRegionProviders(["pp_system_default", MAIN])
      const minted = await attempt(
        api().post(
          "/partners/quotes",
          mintBody(au, {
            buyer_email: `mia-${au.unique}-${Date.now()}@jaalyantra.test`,
            destination_country_code: "au",
            destination_postal_code: "2000",
            destination_city: "Sydney",
            deposit_pct: 30,
          }),
          { headers: au.headers }
        )
      )
      expect(minted.status).toBe(201)
      const accepted = await attempt(
        api().post(`/store/b2b/quotes/${minted.data.token}/accept`, { shipping_address: sydney }, store)
      )
      expect(accepted.status).toBe(201)
      const cartId = accepted.data.acceptance.cart_id as string

      const [schedule] = await schedules().listPaymentSchedules({ cart_id: cartId })
      // PayU is an INR rail only: an AUD deal is on Stripe.
      expect(schedule).toMatchObject({ currency_code: "aud", rail: "stripe", deposit_pct: 30 })

      const collection = (await api().post("/store/payment-collections", { cart_id: cartId }, store)).data.payment_collection
      const session = await stripeSession(collection.id, MAIN)
      const intent = intentFor(session.id)
      // What "Stripe" was asked to charge: the deposit, in AUD cents, on JYT's main account.
      expect(intent).toMatchObject({ currency: "aud", amount: cents(collection.amount), api_key: ENV.STRIPE_API_KEY })
      expect(Number(collection.amount)).toBeCloseTo(Number(schedule.deposit_amount), 2)

      stripeFake.succeed(intent.id)
      const done = await attempt(api().post(`/store/carts/${cartId}/complete`, {}, store))
      expect(done.data?.type).toBe("order")
      const orderId = done.data.order.id as string
      const paid = await until(() => schedules().findByOrderId(orderId), (s: any) => s?.deposit_status === "paid")
      expect(paid.deposit_status).toBe("paid")
      return { orderId, scheduleId: paid.id as string, deposit: Number(paid.deposit_amount), total: Number(paid.total_due) }
    }

    const balanceCollectionPayments = async (orderId: string) => {
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: ["id", "payment_collections.id", "payment_collections.payments.id", "payment_collections.payments.amount", "payment_collections.payments.captured_at"],
        filters: { id: orderId },
      })
      return ((data[0]?.payment_collections ?? []) as any[]).flatMap((c) => c.payments ?? [])
    }

    const balanceCollectionPaymentsFull = async (orderId: string) => {
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: [
          "id",
          "payment_collections.payments.id",
          "payment_collections.payments.amount",
          "payment_collections.payments.captured_at",
          "payment_collections.payments.captures.amount",
        ],
        filters: { id: orderId },
      })
      return ((data[0]?.payment_collections ?? []) as any[]).flatMap((c) => c.payments ?? [])
    }

    it("an Australian buyer's quote: deposit and balance on Stripe in AUD cents; the balance paid by webhook, once", async () => {
      const { orderId, scheduleId, deposit, total } = await paidAudDepositOrder()
      expect(deposit).toBeCloseTo(total * 0.3, 0)
      const schedule = await schedules().retrievePaymentSchedule(scheduleId)
      // No PayU link was ever made for it.
      expect(String(schedule.deposit_ref ?? "")).not.toMatch(/payu/i)

      const raised = await attempt(api().post(`/admin/orders/${orderId}/balance`, { confirm: true }, admin))
      expect(raised.status).toBe(200)
      const prepared = await attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store))
      expect(prepared.data.state).toBe("pay")
      const balance = Number(prepared.data.balance.amount)
      expect(balance).toBeCloseTo(total - deposit, 2)
      const intent = stripeFake.bySecret(prepared.data.payment_session.client_secret)!
      expect(intent).toMatchObject({ currency: "aud", amount: cents(balance), api_key: ENV.STRIPE_API_KEY })

      // The card goes through and Stripe tells us — twice, as it may.
      stripeFake.succeed(intent.id)
      expect((await webhook("stripe_stripe", intent.id)).status).toBe(200)
      expect((await webhook("stripe_stripe", intent.id)).status).toBe(200)

      const paid = await until(
        () => attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store)),
        (r: any) => r.data?.state === "paid",
        120
      )
      expect(paid.data.state).toBe("paid")
      expect((await schedules().retrievePaymentSchedule(scheduleId)).balance_status).toBe("paid")
      // One payment for the balance, for the balance — not two.
      await new Promise((r) => setTimeout(r, 1500))
      const balancePayments = (await balanceCollectionPayments(orderId)).filter((p: any) => Math.abs(Number(p.amount) - balance) < 0.01)
      expect(balancePayments).toHaveLength(1)
    })

    // #3097: the webhook passes Stripe's `amount_received` through (A$10 short
    // here). The reconcile used to count the captured payment at its full
    // `amount`, so the schedule read `balance_status: paid`.
    it("underpaid: a balance intent captured short never marks the balance paid", async () => {
      const { orderId, scheduleId } = await paidAudDepositOrder()
      expect((await attempt(api().post(`/admin/orders/${orderId}/balance`, { confirm: true }, admin))).status).toBe(200)
      const prepared = await attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store))
      expect(prepared.data.state).toBe("pay")
      const balance = Number(prepared.data.balance.amount)
      const intent = stripeFake.bySecret(prepared.data.payment_session.client_secret)!
      expect(intent.amount).toBe(cents(balance))

      // Stripe took A$10 less than the balance.
      stripeFake.succeed(intent.id, { amount: cents(balance) - 1000 })
      expect((await webhook("stripe_stripe", intent.id)).status).toBe(200)

      // Wait for the capture to land on the balance's payment (the webhook is
      // processed off the request), so the check below reads real money.
      const balanceCaptured = async () =>
        (await balanceCollectionPaymentsFull(orderId))
          .filter((p: any) => Math.abs(Number(p.amount) - balance) < 0.01)
          .reduce((sum: number, p: any) => sum + (p.captures ?? []).reduce((s: number, c: any) => s + Number(c.amount), 0), 0)
      // Medusa records the capture at the payment's full amount — which is
      // exactly why the reconcile cannot trust it alone.
      expect(await until(balanceCaptured, (v) => v > 0, 120)).toBeGreaterThan(0)

      // The buyer's page and the sweep both read the balance as still owed.
      const after = await attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store))
      expect(after.data?.state).not.toBe("paid")
      const schedule = await schedules().retrievePaymentSchedule(scheduleId)
      expect(schedule.balance_status).not.toBe("paid")

      // Staff are told, once, with what is still owed.
      const notifications: any = container().resolve(Modules.NOTIFICATION)
      const alerts = (await notifications.listNotifications({ channel: "feed" }, { take: 200 })).filter(
        (n: any) => n.data?.metadata?.kind === "balance_paid_short" && n.data?.metadata?.payment_schedule_id === scheduleId
      )
      expect(alerts).toHaveLength(1)
      expect(Number(alerts[0].data.metadata.owed)).toBeCloseTo(10, 2)
    })

    // Founder 2026-12-28: the buyer is asked for the rest automatically —
    // one link, for exactly what is still owed, emailed once; paying it closes
    // the balance.
    it("underpaid: the buyer is emailed one link for the A$10 still owed, and paying it settles the balance", async () => {
      // The buyer's payment-link email (a store installs it with its email set, #3105).
      await attempt(
        api().post(
          "/admin/email-templates",
          {
            name: "Payment link",
            template_key: "order-payment-link",
            subject: "Pay {{amount_due}}",
            html_content: "<p>{{amount_due}} {{pay_url}}</p>",
            from: "shop@jyt.test",
            variables: {},
            template_type: "payment",
          },
          admin
        )
      )
      const { orderId, scheduleId } = await paidAudDepositOrder()
      expect((await attempt(api().post(`/admin/orders/${orderId}/balance`, { confirm: true }, admin))).status).toBe(200)
      const prepared = await attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store))
      const balance = Number(prepared.data.balance.amount)
      const intent = stripeFake.bySecret(prepared.data.payment_session.client_secret)!

      stripeFake.succeed(intent.id, { amount: cents(balance) - 1000 })
      expect((await webhook("stripe_stripe", intent.id)).status).toBe(200)

      // The reconcile runs on the buyer's poll; the schedule moves to the rest.
      const moved = await until(
        async () => {
          await attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store))
          return schedules().retrievePaymentSchedule(scheduleId)
        },
        (s: any) => Math.round(Number(s.balance_amount) * 100) === 1000,
        120
      )
      expect(Number(moved.balance_amount)).toBeCloseTo(10, 2)
      expect(moved.balance_status).toBe("due")

      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data: [order] } = await query.graph({ entity: "order", fields: ["id", "email"], filters: { id: orderId } })
      const notifications: any = container().resolve(Modules.NOTIFICATION)
      const links = async () =>
        (await notifications.listNotifications({ template: "order-payment-link" }, { take: 500 })).filter(
          (n: any) => String(n.data?.pay_url ?? "").includes(scheduleId)
        )
      const sent = await links()
      expect(sent).toHaveLength(1)
      expect(sent[0].to).toBe(order.email)
      expect(String(sent[0].data.amount_due)).toMatch(/10(\.00)?/)
      expect(String(sent[0].data.pay_url)).toContain(scheduleId)

      // Staff see it, now saying the link went out.
      const alert = (await notifications.listNotifications({ channel: "feed" }, { take: 200 })).find(
        (n: any) => n.data?.metadata?.kind === "balance_paid_short" && n.data?.metadata?.payment_schedule_id === scheduleId
      )
      expect(alert?.data?.metadata?.link_sent).toBe(true)

      // A re-run (the sweep, another poll) sends nothing more.
      await attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store))
      await attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store))
      expect(await links()).toHaveLength(1)

      // The buyer's page now charges exactly A$10, and paying it settles the balance.
      const rest = await attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store))
      expect(rest.data.state).toBe("pay")
      expect(Number(rest.data.balance.amount)).toBeCloseTo(10, 2)
      const restIntent = stripeFake.bySecret(rest.data.payment_session.client_secret)!
      expect(restIntent).toMatchObject({ currency: "aud", amount: 1000 })
      stripeFake.succeed(restIntent.id)
      expect((await webhook("stripe_stripe", restIntent.id)).status).toBe(200)
      const settled = await until(
        () => attempt(api().post(`/store/payment-schedules/${scheduleId}/prepare-balance`, {}, store)),
        (r: any) => r.data?.state === "paid",
        120
      )
      expect(settled.data.state).toBe("paid")
      expect(await links()).toHaveLength(1)
    })

    /** A buyer on the partner's own Australian store: cart with shipping, ready to pay. */
    const audCart = async (qty = 2) => {
      const cart = (
        await api().post(
          "/store/carts",
          {
            region_id: au.regionId,
            email: `shop-${au.unique}-${Date.now()}@jaalyantra.test`,
            items: [{ variant_id: au.variantB.id, quantity: qty }],
            shipping_address: sydney,
          },
          store
        )
      ).data.cart
      const options = (await api().get(`/store/shipping-options?cart_id=${cart.id}`, store)).data.shipping_options as any[]
      expect(options.length).toBeGreaterThan(0)
      const shipped = await attempt(api().post(`/store/carts/${cart.id}/shipping-methods`, { option_id: options[0].id }, store))
      expect(shipped.status).toBe(200)
      const fresh = (await api().get(`/store/carts/${cart.id}`, store)).data.cart
      expect(Number(fresh.item_total)).toBe(qty * 42000)
      const collection = (await api().post("/store/payment-collections", { cart_id: cart.id }, store)).data.payment_collection
      return { cartId: cart.id as string, total: Number(fresh.total), collectionId: collection.id as string }
    }

    it("a shared store in Australia: checkout through JYT's AU Stripe account; a declined card places no order; the fee accrues in AUD", async () => {
      await setRegionProviders(["pp_system_default", MAIN, AU])
      // The shop offers the AU account, not the main one (the partner is not on Connect).
      const offered = (await api().get(`/store/payment-providers?region_id=${au.regionId}`, store)).data.payment_providers.map((p: any) => p.id)
      expect(offered).toContain(AU)
      expect(offered).not.toContain(MAIN)

      const { cartId, total, collectionId } = await audCart(2)
      expect(total).toBeGreaterThanOrEqual(2 * 42000)
      const session = await stripeSession(collectionId, AU)
      const intent = intentFor(session.id)
      // On JYT's AUSTRALIAN account, in AUD cents.
      expect(intent).toMatchObject({ api_key: ENV.STRIPE_AU_KEY, currency: "aud", amount: cents(total), stripe_account: null })

      // Declined: no order.
      stripeFake.fail(intent.id)
      const declined = await attempt(api().post(`/store/carts/${cartId}/complete`, {}, store))
      expect(declined.data?.type).not.toBe("order")
      const orders: any = container().resolve(Modules.ORDER)
      expect(await orders.listOrders({ email: (await api().get(`/store/carts/${cartId}`, store)).data.cart.email })).toHaveLength(0)

      // The buyer tries again (a fresh session, as the shop starts one) and it goes through.
      const retry = await stripeSession(collectionId, AU)
      const second = intentFor(retry.id)
      expect(second).toMatchObject({ api_key: ENV.STRIPE_AU_KEY, currency: "aud", amount: cents(total) })
      stripeFake.succeed(second.id)
      const placed = await attempt(api().post(`/store/carts/${cartId}/complete`, {}, store))
      expect({ type: placed.data?.type, body: placed.data?.type === "order" ? null : placed.data }).toEqual({ type: "order", body: null })
      const order = placed.data.order
      expect(order.currency_code).toBe("aud")
      expect(Number(order.total)).toBe(total)
      expect(stripeFake.get(second.id)).toMatchObject({ status: "succeeded", amount_received: cents(total) })

      // JYT's store fee on it: 2% gateway + 15% commission of the order total, in AUD.
      const billing: any = container().resolve(PARTNER_BILLING_MODULE)
      const fee = await until(() => billing.findFeeForOrder(order.id), (f: any) => !!f)
      expect(fee).toMatchObject({ partner_id: au.partnerId, currency_code: "aud" })
      expect(Number(fee.payment_gateway_amount)).toBeCloseTo(total * 0.02, 2)
      expect(Number(fee.commission_amount)).toBeCloseTo(total * 0.15, 2)

      // Refund part of it through Stripe: the money goes back on the same AU intent.
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "order", fields: ["payment_collections.payments.id", "payment_collections.payments.captured_at"], filters: { id: order.id } })
      const payment = data[0].payment_collections.flatMap((c: any) => c.payments)[0]
      expect(payment.captured_at).toBeTruthy()
      const refunded = await attempt(api().post(`/admin/payments/${payment.id}/refund`, { amount: 100 }, admin))
      expect(refunded.status).toBe(200)
      expect(stripeFake.refunds).toEqual([expect.objectContaining({ payment_intent: second.id, amount: 10000, currency: "aud", api_key: ENV.STRIPE_AU_KEY })])
    })

    it("a producer outside India is paid in their own currency, and never in a total with rupees", async () => {
      const partners: any = container().resolve(PARTNER_MODULE)
      await partners.updatePartners({ id: au.partnerId, currency_code: "aud" })
      const runs: any = container().resolve("production_runs")
      const made = async (partnerId: string, cost: number, currency: string | null) => {
        const design = await attempt(
          api().post(
            "/admin/designs",
            { name: `Merino wrap ${Date.now()}`, design_type: "Original", status: "Commerce_Ready", priority: "Medium", estimated_cost: cost, cost_currency: currency ?? "inr" },
            admin
          )
        )
        expect(design.status).toBe(201)
        const designId = design.data.design.id as string
        await (container().resolve(ContainerRegistrationKeys.LINK) as any).create({
          design: { design_id: designId },
          partner: { partner_id: partnerId },
        })
        const run = await runs.createProductionRuns({
          design_id: designId,
          partner_id: partnerId,
          quantity: 5,
          produced_quantity: 4,
          partner_cost_estimate: cost,
          cost_type: "per_unit",
          cost_currency: currency,
          run_type: "production",
          status: "completed",
          completed_at: new Date(),
          snapshot: { design: { name: "Merino wrap" } },
          captured_at: new Date(),
        })
        return (Array.isArray(run) ? run[0] : run).id as string
      }
      const auRun = await made(au.partnerId, 120, "aud")

      const payable = (await api().get(`/admin/payment-submissions/payable-runs?partner_id=${au.partnerId}`, admin)).data.payable_runs as any[]
      expect(payable.find((r) => r.run_id === auRun)).toMatchObject({ payable_quantity: 4, unit_amount: 120, amount: 480 })

      // No currency stated: the partner's own, AUD.
      const created = await attempt(
        api().post("/admin/payment-submissions", { partner_id: au.partnerId, run_lines: [{ run_ids: [auRun], amount: 480 }] }, admin)
      )
      expect(created.status).toBe(201)
      const submission = created.data.payment_submission ?? created.data.submission ?? created.data
      expect(String(submission.currency).toLowerCase()).toBe("aud")
      expect(Number(submission.total_amount)).toBe(480)

    })

    it("a store sale on an AUD order is shared out in rupees at the recorded rate", async () => {
      await setRegionProviders(["pp_system_default", MAIN, AU])
      const { cartId, total, collectionId } = await audCart(1)
      const session = await stripeSession(collectionId, AU)
      stripeFake.succeed(intentFor(session.id).id)
      const placed = await attempt(api().post(`/store/carts/${cartId}/complete`, {}, store))
      expect(placed.data?.type).toBe("order")
      const orderId = placed.data.order.id as string
      expect(total).toBeGreaterThanOrEqual(42000)

      const read = async () =>
        ((await api().get(`/admin/payment-submissions/settleable-store-sales?partner_id=${au.partnerId}&include_pending=true`, admin)).data
          .store_sales ?? []) as any[]
      const row = (await until(read, (rows) => rows.some((r) => r.order_id === orderId))).find((r) => r.order_id === orderId)
      expect(row).toBeTruthy()
      // Every figure on the row is rupees: the AUD order at 55.
      expect(row).toMatchObject({ order_currency: "aud", fx_rate: 55 })
      // Items A$42,000 → ₹23,10,000, less the AUD store fee (17%) converted the same way.
      expect(row.goods).toBeCloseTo(42000 * 55, 0)
      expect(row.collected_by).toBe("jyt")
      // The store fee accrued in AUD (17% of the order), in rupees at the same rate.
      // The fee is accrued by a subscriber after the order is placed: wait for it.
      const billing: any = container().resolve(PARTNER_BILLING_MODULE)
      const fee = await until(() => billing.findFeeForOrder(orderId), (f: any) => !!f)
      expect(fee?.currency_code).toBe("aud")
      const after = (await read()).find((r) => r.order_id === orderId)
      expect(after.fee).toBeCloseTo(Number(fee.total_amount ?? fee.fee_amount) * 55, 0)
      // Not delivered yet: nothing payable.
      expect(row.status).toBe("awaiting_delivery")

      // Store-sale shares are rupees: one may not ride on a payout in the partner's AUD.
      const onAud = await attempt(
        api().post("/admin/payment-submissions", { partner_id: au.partnerId, currency: "aud", store_sale_lines: [{ order_id: orderId }] }, admin)
      )
      expect(onAud.status).toBe(400)
    })

    // #3097 — `convertAmount` existed but nothing called it: a run costed in
    // AUD on an INR payout was added to the rupee total as if it were rupees.
    it("a run costed in AUD on an INR payout is converted at a recorded rate, not added as rupees", async () => {
      const runs: any = container().resolve("production_runs")
      const madeRun = async (currency: string) => {
        const design = await attempt(
          api().post(
            "/admin/designs",
            { name: `Merino throw ${Date.now()}`, design_type: "Original", status: "Commerce_Ready", priority: "Medium", estimated_cost: 120, cost_currency: currency },
            admin
          )
        )
        expect(design.status).toBe(201)
        const designId = design.data.design.id as string
        await (container().resolve(ContainerRegistrationKeys.LINK) as any).create({
          design: { design_id: designId },
          partner: { partner_id: au.partnerId },
        })
        const run = await runs.createProductionRuns({
          design_id: designId,
          partner_id: au.partnerId,
          quantity: 5,
          produced_quantity: 4,
          partner_cost_estimate: 120,
          cost_type: "per_unit",
          cost_currency: currency,
          run_type: "production",
          status: "completed",
          completed_at: new Date(),
          snapshot: { design: { name: "Merino throw" } },
          captured_at: new Date(),
        })
        return (Array.isArray(run) ? run[0] : run).id as string
      }

      // A$480 of work on a payout in rupees: ₹26,400 at 55, the rate on the line.
      const audRun = await madeRun("aud")
      const created = await attempt(
        api().post("/admin/payment-submissions", { partner_id: au.partnerId, currency: "inr", run_lines: [{ run_ids: [audRun], amount: 480 }] }, admin)
      )
      expect(created.status).toBe(201)
      const submission = created.data.payment_submission ?? created.data.submission ?? created.data
      expect(String(submission.currency).toLowerCase()).toBe("inr")
      expect(Number(submission.total_amount)).toBe(480 * 55)
      const submissions: any = container().resolve("payment_submissions")
      const [line] = await submissions.listPaymentSubmissionItems({ submission_id: submission.id })
      expect(Number(line.amount)).toBe(480 * 55)
      expect(line.cost_breakdown?.fx).toMatchObject({ source_amount: 480, source_currency: "aud", target_currency: "inr", rate: 55 })

      // No rate to be had (NZD here): refused, never added as rupees.
      const nzdRun = await madeRun("nzd")
      const refused = await attempt(
        api().post("/admin/payment-submissions", { partner_id: au.partnerId, currency: "inr", run_lines: [{ run_ids: [nzdRun], amount: 480 }] }, admin)
      )
      expect(refused.status).toBe(400)
      expect(String(refused.data?.message)).toMatch(/NZD.*INR|exchange rate/i)
    })
  })
})
