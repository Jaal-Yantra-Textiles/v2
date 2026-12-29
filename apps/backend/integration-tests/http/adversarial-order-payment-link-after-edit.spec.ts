/**
 * An order edit changes what the buyer owes after a payment link went out.
 *
 * The old link must stop, one new link must go out for the new amount, and a
 * payment that lands on the old one anyway must be kept for exactly what it
 * was: never lost, never counted twice, never taken as full payment.
 *
 * Real DB, routes, subscribers and webhooks. PayU is faked at fetch (JYT's
 * account and a partner's own), Stripe is the in-memory stub.
 */
import crypto from "crypto"

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { createTestCustomer } from "../helpers/create-customer"
import { installStripeStub, stripeFake } from "../helpers/stripe-stub"
import reconcilePendingPayuPayments from "../../src/jobs/reconcile-pending-payu-payments"
import { refreshPaymentLinkAfterEdit } from "../../src/lib/payments/order-link-refresh"
import { sealSecret } from "../../src/lib/secrets/secret-box"
import { makeSeller, Seller, settle } from "./partner-api-parity/_seller"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()

// Providers are registered from env at boot, so these are set at load time.
const ENV: Record<string, string> = {
  STRIPE_API_KEY: "sk_test_link_stub",
  STRIPE_WEBHOOK_SECRET: "whsec_link_stub",
  PAYU_MERCHANT_KEY: "it_payu_key",
  PAYU_MERCHANT_SALT: "it_payu_salt",
  PAYU_MODE: "test",
  ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("base64"),
}
const SAVED = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]))
Object.assign(process.env, ENV)

jest.setTimeout(300 * 1000)

/** What PayU (fake) says it was paid: txnid → amount and its own `udf1`. */
const PAID = new Map<string, { amount: number; udf1: string }>()
const realFetch = global.fetch

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("adversarial: a payment link after an order edit", () => {
    let admin: Record<string, any>
    let store: Record<string, any>
    let seller: Seller

    beforeAll(() => {
      global.fetch = (async (url: any, init?: any) => {
        if (!String(url).includes("payu.in/merchant/postservice")) return realFetch(url, init)
        const txn = new URLSearchParams(String(init?.body ?? "")).get("var1") || ""
        const hit = PAID.get(txn)
        const body = hit
          ? { status: 1, transaction_details: { [txn]: { status: "success", mihpayid: `mih_${txn}`, amt: String(hit.amount), udf1: hit.udf1 } } }
          : { status: 0, transaction_details: {} }
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })
      }) as any
    })
    afterAll(() => {
      global.fetch = realFetch
      for (const [k, v] of Object.entries(SAVED)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    })

    beforeEach(async () => {
      PAID.clear()
      stripeFake.reset()
      const container = getContainer()
      await createAdminUser(container)
      admin = await getAuthHeaders(api)
      store = { headers: { "x-publishable-api-key": (await createTestCustomer(container)).apiKey.token } }
      seller = await makeSeller(api, admin, "link")
    })

    // ───────────────────────────── helpers ─────────────────────────────

    const templateOn = () =>
      api.post(
        "/admin/email-templates",
        {
          name: "Order payment link",
          template_key: "order-payment-link",
          subject: "Pay {{amount_due}}",
          html_content: "<a href='{{pay_url}}'>Pay {{amount_due}}</a>",
          from: "orders@medusa-test.com",
          variables: {},
          template_type: "email",
        },
        admin
      )
    const partner = (path: string, body: any = {}, who = seller) => settle(api.post(`/partners${path}`, body, who.auth))

    /** Order for 2 × 1000, with a payment link sent to the buyer. */
    const orderWithLink = async () => {
      const id = await seller.makeOrder()
      const region = (await api.get(`/admin/orders/${id}?fields=region_id`, admin)).data.order.region_id
      await api.post(`/admin/regions/${region}`, { payment_providers: ["pp_payu_payu", "pp_stripe_stripe"] }, admin)
      const sent = await partner(`/orders/${id}/payment-link`, { confirm: true })
      return { id, link: sent.data.payment_collection_id as string, sent }
    }
    /** The buyer opens the link and is one tap away from paying. */
    const open = async (link: string, provider: "pp_payu_payu" | "pp_stripe_stripe") => {
      const r = await settle(api.post(`/store/payment-collections/${link}/payment-sessions`, { provider_id: provider }, store))
      expect([r.status, r.data?.message]).toEqual([200, undefined])
      return r.data.payment_collection.payment_sessions.find((s: any) => s.provider_id === provider)
    }
    const startEdit = async (id: string, quantity: number) => {
      const line = (await api.get(`/admin/orders/${id}`, admin)).data.order.items[0].id
      await api.post("/partners/order-edits", { order_id: id }, seller.auth)
      await api.post(`/partners/order-edits/${id}/items/item/${line}`, { quantity }, seller.auth)
      await api.post(`/partners/order-edits/${id}/request`, {}, seller.auth)
    }
    const confirmEdit = (id: string) => partner(`/order-edits/${id}/confirm`)
    const editTo = async (id: string, quantity: number) => {
      await startEdit(id, quantity)
      expect((await confirmEdit(id)).status).toBe(200)
    }

    type State = { total: number; paid: number; owed: number; collections: any[]; payments: any[]; open: any[] }
    const stateOf = async (id: string): Promise<State> => {
      const { order } = (
        await api.get(`/admin/orders/${id}?fields=id,total,*summary,*payment_collections,*payment_collections.payments`, admin)
      ).data
      const collections = order.payment_collections as any[]
      return {
        total: Number(order.total),
        paid: Number(order.summary.paid_total),
        owed: Number(order.summary.pending_difference),
        collections,
        payments: collections.flatMap((c) => c.payments ?? []),
        open: collections.filter((c) => ["not_paid", "awaiting"].includes(c.status)),
      }
    }
    const byId = (s: State, id: string) => s.collections.find((c) => c.id === id)
    /** Subscribers run after the answer: wait for what they should reach. */
    const until = async (id: string, ok: (s: State) => boolean): Promise<State> => {
      let s = await stateOf(id)
      for (let i = 0; i < 80 && !ok(s); i++) {
        await new Promise((r) => setTimeout(r, 250))
        s = await stateOf(id)
      }
      return s
    }
    const settledOn = (owed: number, notThis?: string) => (s: State) =>
      s.open.length === 1 && s.open[0].id !== notThis && Number(s.open[0].amount) === owed && s.open[0].metadata?.payment_link?.amount === owed

    const notes = async (match: (n: any) => boolean) =>
      (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({}, { take: 1000 })).filter(match)
    const emails = async (id: string): Promise<string[]> =>
      (await notes((n) => n.template === "order-payment-link" && n.data?._order_id === id))
        .sort((a: any, b: any) => +new Date(a.created_at) - +new Date(b.created_at))
        .map((n: any) => String(n.data.amount_due))
    const alerts = async (id: string) => {
      const n = (await api.get(`/admin/orders/${id}?fields=display_id`, admin)).data.order.display_id
      return notes((x) => x.channel === "feed" && x.data?.title === "Paid on an old payment link" && String(x.data.description).includes(`#${n}:`))
    }

    /** The buyer paid this PayU session; PayU tells us twice, as it does. */
    const payuPays = (session: any) => PAID.set(session.data.txnid, { amount: Number(session.data.amount), udf1: session.id })
    const payuHook = async (session: any) =>
      (await api.post("/webhooks/payu/link", { status: "success", udf1: session.id, txnid: session.data.txnid, mihpayid: `mih_${session.data.txnid}` })).data
    const stripeHook = (intentId: string) =>
      api.post("/hooks/payment/stripe_stripe", stripeFake.webhookBody(intentId), {
        headers: { "content-type": "application/json", "stripe-signature": "stub" },
      })
    const intentOf = (session: any) => stripeFake.get(session.data.id)

    const refusesPayment = async (link: string) => {
      for (const provider of ["pp_payu_payu", "pp_stripe_stripe"]) {
        const r = await settle(api.post(`/store/payment-collections/${link}/payment-sessions`, { provider_id: provider }, store))
        expect([provider, r.status]).toEqual([provider, 400])
      }
      expect((await settle(api.post(`/store/payment-collections/${link}/prepare`, {}, store))).status).toBe(404)
      const page = await settle(api.get(`/stripe/pay/collection/${link}`))
      expect(page.status).toBe(410)
      expect(String(page.data)).toContain("no longer works")
    }

    // ───────────────────────────── the edit ─────────────────────────────

    it("stops the old link and sends one new link for the new amount; money on the old one is kept, once", async () => {
      await templateOn()
      const { id, link, sent } = await orderWithLink()
      expect(sent.data).toMatchObject({ sent: true })
      const old = await open(link, "pp_payu_payu")

      await editTo(id, 3)
      let s = await until(id, settledOn(3000, link))
      expect(s).toMatchObject({ total: 3000, paid: 0, owed: 3000 })
      expect(byId(s, link)).toMatchObject({ status: "canceled", metadata: { payment_link_replaced: { new_link: "sent" } } })
      expect(s.open).toHaveLength(1)
      expect((await emails(id)).map((a) => a.replace(/[^\d.]/g, ""))).toEqual(["2000.00", "3000.00"])
      await refusesPayment(link)

      // PayU cannot cancel: the buyer had the page open and pays the old amount.
      payuPays(old)
      await Promise.all([payuHook(old), payuHook(old)])
      await payuHook(old)
      const second = s.open[0].id
      s = await until(id, settledOn(1000, second))
      expect(s).toMatchObject({ paid: 2000, owed: 1000 })
      expect(s.payments).toHaveLength(1)
      expect(byId(s, link)).toMatchObject({ metadata: { payment_link_late: { amount: 2000 } } })
      expect(byId(s, second).status).toBe("canceled")
      expect(await alerts(id)).toHaveLength(1)
      expect((await alerts(id))[0].data.description).toContain("still owed")

      // The newest link settles the rest, and nothing more is asked.
      const last = await open(s.open[0].id, "pp_payu_payu")
      expect(Number(last.amount)).toBe(1000)
      payuPays(last)
      await payuHook(last)
      s = await until(id, (x) => x.owed === 0)
      expect(s).toMatchObject({ paid: 3000, owed: 0, open: [] })
      expect(s.payments).toHaveLength(2)
      expect(await emails(id)).toHaveLength(3)
      expect(await alerts(id)).toHaveLength(1)
    })

    it("Stripe: the old payment is cancelled at Stripe and cannot be paid", async () => {
      await templateOn()
      const { id, link } = await orderWithLink()
      const old = await open(link, "pp_stripe_stripe")
      await editTo(id, 1)
      const s = await until(id, settledOn(1000, link))
      expect(s).toMatchObject({ total: 1000, owed: 1000, payments: [] })
      expect(intentOf(old).status).toBe("canceled")
      expect((await emails(id)).length).toBe(2)
      expect(await alerts(id)).toEqual([])
    })

    it("Stripe: paid in the same moment as the edit, before the cancel reaches Stripe", async () => {
      await templateOn()
      const { id, link } = await orderWithLink()
      const old = await open(link, "pp_stripe_stripe")
      await startEdit(id, 3)
      stripeFake.succeed(old.data.id) // the webhook has not come yet
      expect((await confirmEdit(id)).status).toBe(200)

      let s = await until(id, settledOn(1000, link))
      expect(s).toMatchObject({ paid: 2000, owed: 1000 })
      // Stripe's own webhook, twice, adds nothing.
      await stripeHook(old.data.id)
      await stripeHook(old.data.id)
      await new Promise((r) => setTimeout(r, 7000))
      s = await stateOf(id)
      expect(s).toMatchObject({ paid: 2000, owed: 1000 })
      expect(s.payments).toHaveLength(1)
      expect(await alerts(id)).toHaveLength(1)
      // Never told to pay the whole new total.
      expect((await emails(id)).map((a) => a.replace(/[^\d.]/g, ""))).toEqual(["2000.00", "1000.00"])
    })

    it("Stripe is down during the edit: the edit stands, the new link goes out, and a payment on the old one is still recorded", async () => {
      await templateOn()
      const { id, link } = await orderWithLink()
      const old = await open(link, "pp_stripe_stripe")
      const intent = stripeFake.get(old.data.id)
      stripeFake.intents.delete(intent.id) // every call about it now fails
      await editTo(id, 3)
      let s = await until(id, settledOn(3000, link))
      expect(s).toMatchObject({ total: 3000, owed: 3000 })
      await refusesPayment(link)

      stripeFake.intents.set(intent.id, intent)
      stripeFake.succeed(intent.id)
      await stripeHook(intent.id)
      await stripeHook(intent.id)
      s = await until(id, settledOn(1000, s.open[0].id))
      expect(s).toMatchObject({ paid: 2000, owed: 1000 })
      expect(s.payments).toHaveLength(1)
      expect(await alerts(id)).toHaveLength(1)
    })

    it("paying while the edit is being confirmed: whichever lands first, the money is counted once and the rest stays owed", async () => {
      await templateOn()
      const { id, link } = await orderWithLink()
      const old = await open(link, "pp_payu_payu")
      await startEdit(id, 3)
      payuPays(old)
      const [edited] = await Promise.all([confirmEdit(id), payuHook(old), payuHook(old)])
      expect(edited.status).toBe(200)
      await payuHook(old) // PayU keeps trying
      const s = await until(id, (x) => x.paid === 2000 && x.owed === 1000 && x.open.every((c) => c.id !== link && Number(c.amount) === 1000))
      expect(s).toMatchObject({ total: 3000, paid: 2000, owed: 1000 })
      expect(s.payments).toHaveLength(1)
      expect(s.open.map((c) => [c.id !== link, Number(c.amount)])).toEqual(s.open.map(() => [true, 1000]))
      // A later edit must not throw the money away.
      await editTo(id, 4)
      const after = await until(id, (x) => x.owed === 2000)
      expect(after).toMatchObject({ total: 4000, paid: 2000, owed: 2000 })
      expect(after.payments.map((p) => p.canceled_at ?? null)).toEqual([null])
    })

    it("a collection core opened for too much is closed when the money lands", async () => {
      await templateOn()
      const { id, link } = await orderWithLink()
      const old = await open(link, "pp_payu_payu")
      const container = getContainer()
      const add = async (amount: number) => {
        const c = await (container.resolve(Modules.PAYMENT) as any).createPaymentCollections({ currency_code: "inr", amount })
        await (container.resolve(ContainerRegistrationKeys.LINK) as any).create({
          [Modules.ORDER]: { order_id: id },
          [Modules.PAYMENT]: { payment_collection_id: c.id },
        })
        return c.id
      }
      const tooMuch = await add(3000)
      payuPays(old)
      await payuHook(old)
      const s = await until(id, (x) => byId(x, tooMuch).status === "canceled")
      expect(s).toMatchObject({ total: 2000, paid: 2000, owed: 0, open: [] })
      expect(await alerts(id)).toEqual([]) // an ordinary payment
    })

    it("two edits in a row leave one link, for the last amount", async () => {
      await templateOn()
      const { id, link } = await orderWithLink()
      await open(link, "pp_payu_payu")
      await editTo(id, 3)
      await editTo(id, 5)
      const s = await until(id, settledOn(5000, link))
      expect(s.open).toHaveLength(1)
      expect(s).toMatchObject({ total: 5000, owed: 5000 })
      const last = (await emails(id)).pop()!
      expect(last.replace(/[^\d.]/g, "")).toBe("5000.00")
      expect(s.collections.filter((c) => c.status !== "canceled")).toHaveLength(1)
    })

    it("a cancelled edit, and an edit that changes no amount, touch nothing", async () => {
      await templateOn()
      const { id, link } = await orderWithLink()
      const old = await open(link, "pp_stripe_stripe")
      await startEdit(id, 3)
      await api.delete(`/partners/order-edits/${id}`, seller.auth)
      expect(await refreshPaymentLinkAfterEdit(getContainer(), id)).toMatchObject({ outcome: "none" })

      await api.post("/partners/order-edits", { order_id: id }, seller.auth)
      await api.post(`/partners/order-edits/${id}/shipping-method`, { shipping_option_id: seller.optionId, custom_amount: 0 }, seller.auth)
      await api.post(`/partners/order-edits/${id}/request`, {}, seller.auth)
      expect((await confirmEdit(id)).status).toBe(200)
      expect(await refreshPaymentLinkAfterEdit(getContainer(), id)).toMatchObject({ outcome: "none" })

      const s = await stateOf(id)
      expect(s.open.map((c) => [c.id, Number(c.amount)])).toEqual([[link, 2000]])
      expect(intentOf(old).status).toBe("requires_payment_method")
      expect(await emails(id)).toHaveLength(1)
    })

    it("an edit below what was paid sends no link and leaves the difference to see", async () => {
      await templateOn()
      const { id, link } = await orderWithLink()
      const first = await open(link, "pp_payu_payu")
      payuPays(first)
      await payuHook(first)
      await until(id, (x) => x.owed === 0)

      await editTo(id, 3) // 1000 more is owed
      const second = (await partner(`/orders/${id}/payment-link`, { confirm: true })).data.payment_collection_id
      await open(second, "pp_payu_payu")
      await editTo(id, 1) // now 1000 too much was paid
      const s = await until(id, (x) => byId(x, second)?.status === "canceled")
      expect(s).toMatchObject({ total: 1000, paid: 2000, owed: -1000, open: [] })
      expect(byId(s, second).metadata.payment_link_replaced.new_link).toBe("nothing_owed")
      expect(await emails(id)).toHaveLength(2)
      await refusesPayment(second)
      expect((await partner(`/orders/${id}/payment-link`, { confirm: true })).status).toBe(400)
    })

    it("a new link that cannot be sent does not undo the edit, and the partner can see it and send it", async () => {
      // No email template: every send fails.
      const { id, sent } = await orderWithLink()
      expect(sent.status).toBeGreaterThanOrEqual(400)
      const link = (await stateOf(id)).open[0].id
      await open(link, "pp_payu_payu")
      await editTo(id, 3)
      const s = await until(id, settledOn(3000, link))
      expect(s).toMatchObject({ total: 3000, owed: 3000 })

      const seen = (await api.get(`/partners/orders/${id}?fields=*payment_collections`, seller.auth)).data.order.payment_collections
      expect(seen.find((c: any) => c.id === link).metadata.payment_link_replaced.new_link).toBe("not_sent")
      expect(seen.find((c: any) => c.id === s.open[0].id).metadata.payment_link).toMatchObject({ emailed: false, amount: 3000 })

      await templateOn()
      const again = await partner(`/orders/${id}/payment-link`, { confirm: true })
      expect(again.data).toMatchObject({ sent: true, payment_collection_id: s.open[0].id })
    })

    // ───────────────────────────── whose money ─────────────────────────────

    it("a partner's OWN PayU account: the late payment is recorded on their order, once, and a forged one is not", async () => {
      await templateOn()
      const [KEY, SALT] = ["own_key", "own_salt"]
      await (getContainer().resolve("partner_payment_config") as any).createPartnerPaymentConfigs({
        partner_id: seller.partnerId,
        provider_id: "pp_payu_payu",
        is_active: true,
        credentials: { merchant_key: KEY, merchant_salt_sealed: sealSecret(SALT), mode: "test" },
      })
      const { id, link } = await orderWithLink()
      const old = await open(link, "pp_payu_payu")
      expect(old.data.key).toBe(KEY)
      await editTo(id, 3)
      let s = await until(id, settledOn(3000, link))

      const hook = (salt: string) => {
        const d: Record<string, string> = {
          key: KEY, status: "success", txnid: old.data.txnid, amount: String(old.data.amount), productinfo: String(old.data.productinfo),
          firstname: String(old.data.firstname), email: String(old.data.email), udf1: old.id, mihpayid: `mih_${old.data.txnid}`,
        }
        d.hash = crypto
          .createHash("sha512")
          .update(`${salt}|${d.status}||||||||||${d.udf1}|${d.email}|${d.firstname}|${d.productinfo}|${d.amount}|${d.txnid}|${d.key}`)
          .digest("hex")
        return api.post("/webhooks/payu/partner", new URLSearchParams(d).toString(), {
          headers: { "content-type": "application/x-www-form-urlencoded" },
        })
      }
      await hook(SALT) // signed, but PayU says nothing was paid
      payuPays(old)
      await hook("not_their_salt")
      expect((await stateOf(id)).paid).toBe(0)

      await hook(SALT)
      await hook(SALT)
      s = await until(id, settledOn(1000, s.open[0].id))
      expect(s).toMatchObject({ paid: 2000, owed: 1000 })
      expect(s.payments).toHaveLength(1)
      expect(await alerts(id)).toHaveLength(1)
    })

    it("no webhook at all: the reconcile job finds the money, and leaves an unpaid link alone", async () => {
      await templateOn()
      const paid = await orderWithLink()
      const unpaid = await orderWithLink()
      const session = await open(paid.link, "pp_payu_payu")
      const other = await open(unpaid.link, "pp_payu_payu")
      await editTo(paid.id, 3)
      await until(paid.id, settledOn(3000, paid.link))
      payuPays(session)
      await (getContainer().resolve("__pg_connection__") as any).raw(
        `update payment_session set created_at = now() - interval '30 minutes' where id in (?, ?)`,
        [session.id, other.id]
      )
      await reconcilePendingPayuPayments(getContainer())
      await reconcilePendingPayuPayments(getContainer())
      const s = await until(paid.id, settledOn(1000))
      expect(s).toMatchObject({ paid: 2000, owed: 1000 })
      expect(s.payments).toHaveLength(1)
      expect(await stateOf(unpaid.id)).toMatchObject({ paid: 0, owed: 2000 })
    })

    it("a webhook PayU does not confirm records nothing, on the old link or the new one", async () => {
      await templateOn()
      const { id, link } = await orderWithLink()
      const old = await open(link, "pp_payu_payu")
      await editTo(id, 3)
      await until(id, settledOn(3000, link))
      expect((await payuHook(old)).completed).toBe(false)
      expect(await stateOf(id)).toMatchObject({ paid: 0, owed: 3000, payments: [] })
      expect(await alerts(id)).toEqual([])
    })

    it("another partner can neither send this order's link nor see it", async () => {
      await templateOn()
      const { id } = await orderWithLink()
      const other = await makeSeller(api, admin, "lo")
      expect((await partner(`/orders/${id}/payment-link`, { confirm: true }, other)).status).toBe(404)
      expect(await emails(id)).toHaveLength(1)
    })
  })
})
