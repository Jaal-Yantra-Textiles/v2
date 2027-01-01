/**
 * A partner outside India pays a rupee purchase bill by card, in their own
 * currency, through JYT's Stripe: over the real routes and the real webhook
 * route, with Stripe as the in-memory stub (`helpers/stripe-stub.ts`) and the
 * exchange rate fixed (1 INR = 0.018 AUD, the rate of 2026-12-31).
 *
 * No real payment. Nothing here counts money without the webhook.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/purchase-bill-card-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { CARD_WORDS } from "../../src/lib/payments/purchase-bill-stripe"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { installStripeStub, stripeFake } from "../helpers/stripe-stub"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
const mockRate = { fail: false }
jest.mock("../../src/lib/fx/exchange-rate", () => ({
  ...jest.requireActual("../../src/lib/fx/exchange-rate"),
  fetchExchangeRateQuote: jest.fn(async (from: string, to: string) => {
    if (mockRate.fail) throw new Error(`Exchange rate not available for ${from}→${to}`)
    const rates: Record<string, number> = { aud: 0.018, eur: 0.011 }
    const rate = rates[to.toLowerCase()]
    if (from.toLowerCase() !== "inr" || !rate) throw new Error(`Exchange rate not available for ${from}→${to}`)
    return { rate, date: "2026-12-31", source: "ECB reference rate (frankfurter.app)" }
  }),
}))

jest.setTimeout(300 * 1000)

const ENV = {
  STRIPE_API_KEY: "sk_test_jyt_main_stub",
  STRIPE_WEBHOOK_SECRET: "whsec_main_stub",
  STRIPE_AU_KEY: "sk_test_jyt_au_stub",
  STRIPE_AU_WEBHOOK_SECRET: "whsec_au_stub",
} as const
const SAVED = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]))
Object.assign(process.env, ENV)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  afterAll(() => {
    for (const [k, v] of Object.entries(SAVED)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })
  beforeEach(() => {
    stripeFake.reset()
    mockRate.fail = false
  })

  const login = async (tag: string) => {
    const unique = `${tag.toLowerCase()}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `card-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `${tag} ${unique}`, handle: `card-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    return { id, name: res.data.partner.name as string, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  const makeProducer = async (partnerId: string) => {
    const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
    for (const s of await plans.listPartnerSubscriptions({ partner_id: partnerId, status: "active" })) {
      await plans.updatePartnerSubscriptions({ id: s.id, status: "canceled" })
    }
    const plan = await plans.createPartnerPlans({
      name: `Producer plan ${partnerId}`,
      slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
  }

  /** Stripe's webhook for an intent, delivered to the account's real hook route. */
  const webhook = (slug: "stripe_stripe" | "stripe_stripe-au", intentId: string, patch?: (event: any) => void) => {
    const event = JSON.parse(stripeFake.webhookBody(intentId, "payment_intent.succeeded"))
    patch?.(event)
    return fail(
      api.post(`/hooks/payment/${slug}`, JSON.stringify(event), {
        headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=stub" },
        transformRequest: [(d: any) => d],
      })
    )
  }

  /** A buyer whose store sells in `currency`, a supplier with cloth, and an unpaid bill of ₹4,800 for one purchase. */
  const world = async (currency: string) => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const admin = await getAuthHeaders(api)
    const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data
    for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped", "partner-line-partial"]) {
      await fail(
        api.post(
          "/admin/task-templates",
          { name, description: `${name} template`, priority: "medium", estimated_duration: 30, eventable: true, notifiable: true, metadata: { workflow_type: "partner_assignment" } },
          admin
        )
      )
    }
    const buyer = await login("Buyer")
    await makeProducer(buyer.id)
    const supplier = await login("Weaver")
    const stranger = await login("Stranger")
    await makeProducer(stranger.id)

    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const store = await (container.resolve(Modules.STORE) as any).createStores({
      name: `Shop ${buyer.id.slice(-6)}`,
      supported_currencies: [{ currency_code: currency, is_default: true }],
    })
    await link.create([{ [PARTNER_MODULE]: { partner_id: buyer.id }, [Modules.STORE]: { store_id: store.id } }])

    const supplierHome = (
      await adminPost("/admin/stock-locations", { name: `Weaver ${supplier.id.slice(-6)}`, address: { address_1: "1 Weaver Road", city: "Varanasi", country_code: "in" } })
    ).stock_location.id as string
    await link.create([{ [PARTNER_MODULE]: { partner_id: supplier.id }, [Modules.STOCK_LOCATION]: { stock_location_id: supplierHome } }])
    const cloth = (await adminPost("/admin/inventory-items", { title: "Plain cotton", sku: `cotton-${Date.now().toString(36)}` })).inventory_item.id as string
    await (container.resolve(Modules.INVENTORY) as any).createInventoryLevels([{ inventory_item_id: cloth, location_id: supplierHome, stocked_quantity: 100 }])

    const designId = (
      await api.post("/partners/designs", { name: "Cotton shirt", description: "cotton shirt", design_type: "Original", priority: "High" }, buyer.headers)
    ).data.design.id as string
    // Abroad, with no warehouse in India: bought now, place decided later.
    const bought = await fail(
      api.post(
        "/partners/purchases",
        { supplier_partner_id: supplier.id, order_lines: [{ inventory_item_id: cloth, quantity: 4.8, price: 1000 }], drop: { to: "later" }, design_id: designId },
        buyer.headers
      )
    )
    expect({ status: bought.status, message: bought.data?.message }).toEqual({ status: 201, message: undefined })
    const orderId = bought.data.purchase.id as string
    const bill = (await api.post("/partners/purchase-bills", { purchase_ids: [orderId], payment_mode: "full" }, buyer.headers)).data.bill
    expect(bill.due_now).toMatchObject({ amount: 4800 })

    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const payCard = (who = buyer, body: any = {}) => fail(api.post(`/partners/purchase-bills/${bill.id}/pay-card`, body, who.headers))
    const readBill = async () => (await api.get(`/partners/purchase-bills/${bill.id}`, buyer.headers)).data.bill
    const payments = async () => bills.listPurchaseBillPayments({ bill_id: bill.id }, { order: { created_at: "ASC" } })
    const sent = async () => (await api.get(`/partners/purchases/${orderId}`, buyer.headers)).data.purchase.sent_to_supplier as boolean
    const intentOf = (paymentId: string) => {
      const found = stripeFake.all().filter((i) => i.metadata.purchase_bill_payment_id === paymentId)
      expect(found).toHaveLength(1)
      return found[0]
    }
    const untilPaid = async (want: string) => {
      let b = await readBill()
      for (let i = 0; i < 60 && b.status !== want; i++) {
        await new Promise((r) => setTimeout(r, 250))
        b = await readBill()
      }
      return b
    }
    // Medusa hands a payment webhook to its subscribers 5 seconds after it arrives. A check that
    // something did NOT happen has to wait past that, or it passes before the webhook is even read.
    const settle = () => new Promise((r) => setTimeout(r, 8000))
    const adminFeed = async (title: string) =>
      (await (container.resolve(Modules.NOTIFICATION) as any).listNotifications({ channel: "feed", template: "admin-ui" }, { take: 400 })).filter(
        (n: any) => n.data?.title === title && String(n.data?.description ?? "").includes(bill.id)
      )
    return { container, buyer, supplier, stranger, billId: bill.id as string, orderId, bills, payCard, readBill, payments, sent, intentOf, untilPaid, settle, adminFeed }
  }

  describe("a rupee purchase bill paid by card in the partner's currency", () => {
    it("an Australian partner: quote shown and frozen, charged in AUD on the AU account, counted once by the webhook, order sent", async () => {
      const w = await world("aud")
      expect((await w.readBill()).card_currency).toBe("aud")

      const opened = await w.payCard()
      expect(opened.status).toBe(200)
      // What the partner is shown before paying: rupees, the rate, its day, the exact charge.
      expect(opened.data.card.quote).toEqual({
        amount_inr: 4800,
        charge_currency: "aud",
        charged_amount: 86.4,
        charged_minor: 8640,
        fx_rate: 0.018,
        fx_rate_date: "2026-12-31",
        fx_source: "ECB reference rate (frankfurter.app)",
      })
      expect(opened.data.card.url).toMatch(/^https:\/\/checkout\.stripe\.test\/cs_/)
      const minutes = (new Date(opened.data.card.expires_at).getTime() - Date.now()) / 60000
      expect(minutes).toBeGreaterThan(29)
      expect(minutes).toBeLessThanOrEqual(30)
      expect(opened.data.bill.card_page).toMatchObject({ url: opened.data.card.url, charged_amount: 86.4, charge_currency: "aud", amount_inr: 4800 })

      // Frozen on the payment row; the rupee link made with the bill is switched off.
      const rows = await w.payments()
      const card = rows.find((p: any) => p.provider === "stripe")
      expect(rows.filter((p: any) => p.status === "pending")).toHaveLength(1)
      expect(card).toMatchObject({ status: "pending", kind: "full", stripe_account: "au", charge_currency: "aud", fx_rate_date: "2026-12-31" })
      expect(Number(card.amount)).toBe(4800)
      expect(Number(card.charged_amount)).toBe(86.4)
      expect(Number(card.fx_rate)).toBeCloseTo(0.018, 6)

      // What Stripe was asked for: AUD cents, on the Australian account, expiring with the quote.
      const [params] = stripeFake.calls.find(([name]) => name === "checkout.sessions.create")![1] as any[]
      expect(params.line_items[0].price_data).toMatchObject({ currency: "aud", unit_amount: 8640 })
      expect(params.payment_intent_data.metadata).toMatchObject({ kind: "purchase_bill", purchase_bill_payment_id: card.id })
      const intent = w.intentOf(card.id)
      expect(intent).toMatchObject({ api_key: ENV.STRIPE_AU_KEY, currency: "aud", amount: 8640 })

      // A second press hands the same page back: no second quote, no second page.
      const again = await w.payCard()
      expect(again.data.card.url).toBe(opened.data.card.url)
      expect(stripeFake.calls.filter(([name]) => name === "checkout.sessions.create")).toHaveLength(1)

      // Opening the page pays nothing.
      expect((await w.readBill()).status).toBe("awaiting_payment")
      expect(await w.sent()).toBe(false)

      // The card goes through; Stripe's webhook arrives, twice.
      stripeFake.succeed(intent.id)
      expect((await webhook("stripe_stripe-au", intent.id)).status).toBe(200)
      const paid = await w.untilPaid("paid")
      expect(paid).toMatchObject({ status: "paid", paid: 4800, due_now: null, card_page: null })
      expect((await webhook("stripe_stripe-au", intent.id)).status).toBe(200)
      await w.settle()
      expect((await w.readBill()).paid).toBe(4800)
      const after = await w.payments()
      expect(after.filter((p: any) => p.status === "paid")).toHaveLength(1)
      expect(after.find((p: any) => p.status === "paid")).toMatchObject({ id: card.id, stripe_payment_intent_id: intent.id })
      // The order went to the supplier, held: the place is still to be chosen.
      expect(await w.sent()).toBe(true)
      const view = (await api.get(`/partners/inventory-orders/${w.orderId}`, w.supplier.headers)).data.inventoryOrder
      expect(view.hold_shipping).toBe(true)
      // Paid: no new card page.
      const late = await w.payCard()
      expect(late.status).toBe(400)
      expect(late.data.message).toBe("This bill is already paid.")
    })

    it("a euro store is charged in euros on the main account", async () => {
      const w = await world("eur")
      const opened = await w.payCard()
      expect(opened.status).toBe(200)
      expect(opened.data.card.quote).toMatchObject({ charge_currency: "eur", charged_amount: 52.8, charged_minor: 5280, fx_rate: 0.011 })
      const card = (await w.payments()).find((p: any) => p.provider === "stripe")
      expect(card.stripe_account).toBe("main")
      const intent = w.intentOf(card.id)
      expect(intent.api_key).toBe(ENV.STRIPE_API_KEY)
      stripeFake.succeed(intent.id)
      expect((await webhook("stripe_stripe", intent.id)).status).toBe(200)
      expect((await w.untilPaid("paid")).paid).toBe(4800)
    })

    it("a store that sells in rupees is not offered the card, and the rupee link stays", async () => {
      const w = await world("inr")
      expect((await w.readBill()).card_currency).toBeNull()
      const r = await w.payCard()
      expect(r.status).toBe(400)
      expect(r.data.message).toBe(CARD_WORDS.rupee_store)
      expect(stripeFake.calls.filter(([name]) => name === "checkout.sessions.create")).toHaveLength(0)
      expect((await w.payments()).map((p: any) => [p.provider, p.status])).toEqual([["payu", "pending"]])
    })

    it("no exchange rate: refused in plain words, nothing charged, the rupee link untouched", async () => {
      const w = await world("aud")
      mockRate.fail = true
      const r = await w.payCard()
      expect(r.status).toBe(400)
      expect(r.data.message).toBe(CARD_WORDS.no_rate)
      expect(stripeFake.all()).toHaveLength(0)
      expect((await w.payments()).map((p: any) => [p.provider, p.status])).toEqual([["payu", "pending"]])
    })

    it("Stripe refuses the page: the partner is told, no pending card payment is left behind", async () => {
      const w = await world("aud")
      stripeFake.nextCheckout = "fail"
      const r = await w.payCard()
      expect(r.status).toBe(400)
      expect(r.data.message).toBe(CARD_WORDS.unavailable)
      const rows = await w.payments()
      expect(rows.filter((p: any) => p.status === "pending")).toHaveLength(0)
      expect((await w.readBill()).card_page).toBeNull()
      // Trying again works.
      expect((await w.payCard()).status).toBe(200)
    })

    it("a quote older than 30 minutes is void: a new page, a new quote, and the old page is closed", async () => {
      const w = await world("aud")
      const first = await w.payCard()
      const card = (await w.payments()).find((p: any) => p.provider === "stripe")
      await w.bills.updatePurchaseBillPayments({ id: card.id, quote_expires_at: new Date(Date.now() - 1000) })
      expect((await w.readBill()).card_page).toBeNull()
      const second = await w.payCard()
      expect(second.status).toBe(200)
      expect(second.data.card.url).not.toBe(first.data.card.url)
      const rows = await w.payments()
      expect(rows.find((p: any) => p.id === card.id).status).toBe("cancelled")
      expect(rows.filter((p: any) => p.status === "pending")).toHaveLength(1)
      expect(stripeFake.sessions.get(card.stripe_session_id).status).toBe("expired")
    })
  })

  describe("adversarial: money that must not count", () => {
    it("the buyer cannot set the amount, currency or rate; another partner cannot open my bill's card page", async () => {
      const w = await world("aud")
      const r = await w.payCard(w.buyer, { amount: 1, charged_amount: 0.01, charge_currency: "jpy", currency: "inr", fx_rate: 0.00001, status: "paid", stripe_account: "main" })
      expect(r.status).toBe(200)
      expect(r.data.card.quote).toMatchObject({ amount_inr: 4800, charge_currency: "aud", charged_minor: 8640, fx_rate: 0.018 })
      expect((await w.payments()).find((p: any) => p.provider === "stripe")).toMatchObject({ status: "pending", stripe_account: "au" })

      const other = await w.payCard(w.stranger)
      expect(other.status).toBe(404)
      expect((await w.payCard(w.supplier)).status).toBe(404)
      expect((await fail(api.post("/partners/purchase-bills/pbill_01FAKE/pay-card", {}, w.buyer.headers))).status).toBe(404)
      for (const body of ["amount=1", [1, 2], { a: { b: { c: [] } } }]) {
        const junk = await w.payCard(w.buyer, body)
        expect(junk.status).toBeLessThan(500)
      }
    })

    it("a cent short, the wrong currency, an unfinished intent, the other account's webhook: none of them pay the bill", async () => {
      const w = await world("aud")
      await w.payCard()
      const card = (await w.payments()).find((p: any) => p.provider === "stripe")
      const intent = w.intentOf(card.id)

      // The event says succeeded, but Stripe itself says the card has not been charged.
      expect((await webhook("stripe_stripe-au", intent.id, (e) => Object.assign(e.data.object, { status: "succeeded", amount_received: 8640 }))).status).toBe(200)
      await w.settle()
      expect((await w.readBill()).status).toBe("awaiting_payment")

      // A cent short.
      stripeFake.succeed(intent.id, { amount: 8639 })
      await webhook("stripe_stripe-au", intent.id)
      await w.settle()
      expect((await w.readBill()).status).toBe("awaiting_payment")
      expect((await w.adminFeed("Card payment does not match its quote")).length).toBeGreaterThanOrEqual(1)

      // Paid in full, but the event is delivered as if from the main account: that key cannot see the intent.
      stripeFake.succeed(intent.id)
      await webhook("stripe_stripe", intent.id)
      await w.settle()
      expect((await w.readBill()).status).toBe("awaiting_payment")

      // The right amount in another currency.
      stripeFake.get(intent.id).currency = "usd"
      await webhook("stripe_stripe-au", intent.id)
      await w.settle()
      expect((await w.readBill()).status).toBe("awaiting_payment")
      expect(await w.sent()).toBe(false)
      expect((await w.payments()).filter((p: any) => p.status === "paid")).toHaveLength(0)

      // Exactly the quote: counted.
      stripeFake.get(intent.id).currency = "aud"
      await webhook("stripe_stripe-au", intent.id)
      expect((await w.untilPaid("paid")).paid).toBe(4800)
    })

    it("an intent that only names my payment, or pays another payment, counts for nothing", async () => {
      const w = await world("aud")
      await w.payCard()
      const card = (await w.payments()).find((p: any) => p.provider === "stripe")
      const real = w.intentOf(card.id)

      // An event for an intent that does not exist at Stripe, carrying my payment id.
      const ghost = await webhook("stripe_stripe-au", real.id, (e) => Object.assign(e.data.object, { id: "pi_01FAKEGHOST", status: "succeeded", amount_received: 8640 }))
      expect(ghost.status).toBe(200)
      // A real, succeeded intent of a second bill, with its event rewritten to name my payment: Stripe's copy still names the other.
      const other = await world("aud")
      await other.payCard()
      const otherCard = (await other.payments()).find((p: any) => p.provider === "stripe")
      const otherIntent = stripeFake.all().find((i) => i.metadata.purchase_bill_payment_id === otherCard.id)!
      stripeFake.succeed(otherIntent.id)
      await webhook("stripe_stripe-au", otherIntent.id, (e) => (e.data.object.metadata.purchase_bill_payment_id = card.id))
      await w.settle()
      // Mine is still unpaid; the other bill is paid by its own intent, once.
      expect((await w.readBill()).status).toBe("awaiting_payment")
      expect((await w.payments()).filter((p: any) => p.status === "paid")).toHaveLength(0)
      expect((await other.untilPaid("paid")).paid).toBe(4800)
      // The same intent cannot then pay mine as well.
      await webhook("stripe_stripe-au", otherIntent.id, (e) => (e.data.object.metadata.purchase_bill_payment_id = card.id))
      await w.settle()
      expect((await w.readBill()).status).toBe("awaiting_payment")
    })
  })
})
