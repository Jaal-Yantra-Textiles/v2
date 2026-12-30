/**
 * The deposit on a buying request (#2984): paid, paid twice, not really paid,
 * returned. Every case ends by asking the fake payment providers how much
 * money moved, not only what our rows say.
 */
import { Modules } from "@medusajs/framework/utils"

import { installStripeStub, stripeFake } from "../helpers/stripe-stub"
import reconcilePendingPayuPayments from "../../src/jobs/reconcile-pending-payu-payments"
import { confirmEnquiryDeposit, sweepEnquiryDeposits } from "../../src/lib/buying-requests/deposit"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { FULL_DEPOSIT, answer, buyer, depositEnv, openShop } from "../helpers/buying-request-world"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
const env = depositEnv()

jest.setTimeout(300 * 1000)

const DAY = 24 * 60 * 60 * 1000

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("buying request deposit", () => {
    let admin: any
    let shop: QuoteFixture
    let other: QuoteFixture
    let asha: ReturnType<typeof buyer>

    beforeAll(async () => {
      env.install()
      await createAdminUser(getContainer())
      admin = (await getAuthHeaders(api)).headers
      shop = await setupQuoteFixture(api, getContainer)
      other = await setupQuoteFixture(api, getContainer, { currencyCode: "aud", countryCode: "au" })
      await openShop(api, admin, shop)
      asha = buyer(api, getContainer, env, shop)
    })
    beforeEach(() => {
      env.paid.clear()
      env.state.refunds = []
      env.state.refundsFail = false
      stripeFake.reset()
    })
    afterAll(() => env.restore())

    const decline = (id: string, who = shop) => answer(api.post(`/partners/enquiries/${id}/decline`, {}, { headers: who.headers }))
    const adminView = async (id: string) => (await api.get(`/admin/quote-enquiries/${id}`, { headers: admin })).data.enquiry
    const emails = (template: string, email: string) => asha.notes((n) => n.template === template && n.to === email)
    const mint = (id: string) =>
      answer(api.post("/partners/quotes", { ...mintBody(shop), ttl_days: 14, enquiry_id: id }, { headers: shop.headers }))

    it("opens the request once when PayU tells us several times, and tells everyone once", async () => {
      const sent = await asha.send({ wants_jyt_help: true })
      const id = sent.data.request.id
      const session = await asha.payuPays(asha.collectionIdOf(sent.data.request.pay_url))
      await Promise.all([asha.payuHook(session), asha.payuHook(session), asha.status(sent.data.token)])
      await asha.payuHook(session)
      const deposit = await asha.until(() => asha.depositOf(id), (d) => d.status === "held")
      expect(deposit.status).toBe("held")
      expect(+new Date(deposit.refund_due_at) - +new Date(deposit.paid_at)).toBe(7 * DAY)

      const row = await asha.enquiryOf(id)
      expect(row.status).toBe("open")
      expect(row.suppliers).toEqual([expect.objectContaining({ supplier_partner_id: shop.partnerId, status: "invited" })])

      const bell = await asha.until(() => asha.notes((n) => n.resource_id === id && n.channel === "feed"), (n) => n.length > 0)
      expect(bell).toHaveLength(1)
      expect(bell[0].data.description).toContain("Asha Verma is looking for")
      const invited = await asha.until(() => emails("partner-enquiry-invite", shop.partnerEmail), (n) => n.length > 0)
      expect(invited).toHaveLength(1)
      const told = await asha.until(() => emails("buying-request-received", row.for_customer_email), (n) => n.length > 0)
      expect(told).toHaveLength(1)
      const help = await asha.notes((n) => n.data?.title === "A buyer asks JYT to step in")
      expect(help).toHaveLength(1)

      // What the partner reads. The phone apps need text in both buyer fields.
      const list = (await api.get("/partners/enquiries?role=supplier", { headers: shop.headers })).data.enquiries
      const mine = list.find((e: any) => e.id === id)
      expect(mine).toMatchObject({
        buyer_partner_id: "",
        buyer_partner: { id: "", name: "Asha Verma", handle: null },
        from_shop: true,
        quotes_go_to: "customer",
        for_customer_company: "Verma Interiors",
        deposit: { status: "held", amount: FULL_DEPOSIT },
      })
      expect(mine.lines).toHaveLength(2)
      expect(mine.deposit).not.toHaveProperty("refund_error")
      expect((await adminView(id)).buyer_partner_id).toBeNull()
      const asks = (await api.get("/partners/asks", { headers: shop.headers })).data
      expect(JSON.stringify(asks)).toContain(id)

      // Somebody else's partner, and nobody's money moved back.
      expect((await answer(api.get(`/partners/enquiries/${id}`, { headers: other.headers }))).status).toBe(404)
      expect((await decline(id, other)).status).toBe(404)
      expect(env.state.refunds).toEqual([])
      expect((await asha.status(sent.data.token)).data.request).toMatchObject({ status: "sent", pay_url: null })
    })

    it("a buyer cannot open it without paying: forged webhook, short payment, free provider, own session", async () => {
      const sent = await asha.send()
      const id = sent.data.request.id
      const link = asha.collectionIdOf(sent.data.request.pay_url)

      // The store's own payment route would accept any provider, a free one too.
      for (const provider_id of ["pp_system_default", "pp_payu_payu", "pp_stripe_stripe"]) {
        const r = await answer(api.post(`/store/payment-collections/${link}/payment-sessions`, { provider_id }, asha.store))
        expect([provider_id, r.status]).toEqual([provider_id, 400])
      }
      // Even a free payment that is really in our database opens nothing.
      const payments: any = getContainer().resolve(Modules.PAYMENT)
      const free = await payments.createPaymentSession(link, { provider_id: "pp_system_default", amount: FULL_DEPOSIT, currency_code: "inr", data: {} })
      const p = await payments.authorizePaymentSession(free.id, {})
      await payments.capturePayment({ payment_id: p.id })
      const depositId = (await asha.depositOf(id)).id
      await confirmEnquiryDeposit(getContainer(), depositId)
      expect((await asha.depositOf(id)).status).toBe("awaiting_payment")

      const two = await asha.send()
      const twoLink = asha.collectionIdOf(two.data.request.pay_url)
      await api.post(`/stripe/pay/collection/${twoLink}/payu`, {}, { maxRedirects: 0 })
      const session = await asha.sessionOf(twoLink, "pp_payu_payu")
      // PayU knows nothing of it: the webhook is a lie.
      await asha.payuHook(session)
      expect((await asha.depositOf(two.data.request.id)).status).toBe("awaiting_payment")
      // PayU was paid one rupee.
      env.paid.set(session.data.txnid, { amount: 1, udf1: session.id })
      await asha.payuHook(session)
      expect((await asha.depositOf(two.data.request.id)).status).toBe("awaiting_payment")
      expect((await asha.enquiryOf(two.data.request.id)).suppliers).toEqual([])
    })

    it("one payment cannot open two requests", async () => {
      const first = await asha.sendPaid()
      const second = await asha.send()
      const link = asha.collectionIdOf(second.data.request.pay_url)
      await api.post(`/stripe/pay/collection/${link}/payu`, {}, { maxRedirects: 0 })
      const session = await asha.sessionOf(link, "pp_payu_payu")
      // The buyer replays the first payment's details against the second session.
      await answer(
        api.post("/webhooks/payu/link", {
          status: "success",
          udf1: session.id,
          txnid: first.session.data.txnid,
          mihpayid: `mih_${first.session.data.txnid}`,
        })
      )
      await asha.status(second.data.token)
      expect((await asha.depositOf(second.data.request.id)).status).toBe("awaiting_payment")
      expect((await asha.depositOf(first.id)).status).toBe("held")
    })

    it("pays by Stripe too, and finds the money when no webhook came", async () => {
      const sent = await asha.send()
      const link = asha.collectionIdOf(sent.data.request.pay_url)
      const page = await answer(api.get(`/stripe/pay/collection/${link}`))
      expect(String(page.data)).toContain("payment-element")
      const session = await asha.sessionOf(link, "pp_stripe_stripe")
      stripeFake.succeed(session.data.id)
      const status = await asha.status(sent.data.token)
      expect(status.data.request).toMatchObject({ status: "sent", deposit: { status: "held" } })
      // The refund goes to the same card.
      await decline(sent.data.request.id)
      expect(stripeFake.refunds).toEqual([expect.objectContaining({ payment_intent: session.data.id, amount: FULL_DEPOSIT * 100 })])
    })

    it("the PayU safety job finds a deposit the buyer paid and walked away from", async () => {
      const sent = await asha.send()
      const session = await asha.payuPays(asha.collectionIdOf(sent.data.request.pay_url))
      const pg: any = getContainer().resolve("__pg_connection__")
      await pg.raw(`update payment_session set created_at = now() - interval '20 minutes' where id = ?`, [session.id])
      await reconcilePendingPayuPayments(getContainer())
      expect((await asha.depositOf(sent.data.request.id)).status).toBe("held")
    })

    it("the partner says no: the whole deposit goes back through PayU, once", async () => {
      const { id, session, token } = await asha.sendPaid()
      const answers = await Promise.all([decline(id), decline(id), sweepEnquiryDeposits(getContainer())])
      expect(answers[0].status === 200 || (answers[1] as any).status === 200).toBe(true)
      const deposit = await asha.until(() => asha.depositOf(id), (d) => d.status === "refunded")
      expect(deposit).toMatchObject({ status: "refunded", refund_reason: "declined" })
      expect(env.state.refunds).toEqual([expect.objectContaining({ mihpayid: `mih_${session.data.txnid}`, amount: "5000.00", key: "it_payu_key" })])
      expect((await asha.enquiryOf(id)).status).toBe("closed")

      // A late copy of the webhook and the job change nothing.
      await asha.payuHook(session)
      await sweepEnquiryDeposits(getContainer(), new Date(Date.now() + 30 * DAY))
      expect(env.state.refunds).toHaveLength(1)
      expect((await asha.status(token)).data.request.deposit.status).toBe("refunded")
      const told = await emails("buying-request-deposit-refunded", (await asha.enquiryOf(id)).for_customer_email)
      expect(told).toHaveLength(1)
      // No quote on money that went back.
      expect((await mint(id)).status).toBe(400)
      expect((await answer(api.post(`/admin/quote-enquiries/${id}/refund-deposit`, {}, { headers: admin }))).status).toBe(400)
    })

    it("asked JYT to step in: a no waits for the due date, and staff are told", async () => {
      const { id } = await asha.sendPaid({ wants_jyt_help: true })
      await decline(id)
      expect((await asha.depositOf(id)).status).toBe("held")
      expect((await asha.enquiryOf(id)).status).toBe("open")
      expect(await asha.notes((n) => n.data?.title === "A shop said no: the buyer wants our help")).toHaveLength(1)
      await sweepEnquiryDeposits(getContainer(), new Date(Date.now() + 8 * DAY))
      expect(await asha.depositOf(id)).toMatchObject({ status: "refunded", refund_reason: "declined" })
    })

    it("nobody quotes for 7 days: back by itself; a quote still on offer keeps it", async () => {
      const quiet = await asha.sendPaid()
      const quoted = await asha.sendPaid({ email: `quoted-${shop.unique}@buyer.test` })
      const minted = await mint(quoted.id)
      expect(minted.status).toBe(201)
      expect(minted.data.quote).toMatchObject({ buyer_partner_id: null })

      await sweepEnquiryDeposits(getContainer(), new Date(Date.now() + 6 * DAY))
      expect((await asha.depositOf(quiet.id)).status).toBe("held")
      await sweepEnquiryDeposits(getContainer(), new Date(Date.now() + 7 * DAY + 60_000))
      expect(await asha.depositOf(quiet.id)).toMatchObject({ status: "refunded", refund_reason: "no_quote" })
      expect((await asha.depositOf(quoted.id)).status).toBe("held")

      // Staff can still return it early.
      const back = await answer(api.post(`/admin/quote-enquiries/${quoted.id}/refund-deposit`, {}, { headers: admin }))
      expect(back.data.enquiry.deposit).toMatchObject({ status: "refunded", refund_reason: "staff" })
      expect(env.state.refunds).toHaveLength(2)
      expect((await answer(api.post(`/admin/quote-enquiries/${quoted.id}/refund-deposit`, {}))).status).toBe(401)
    })

    it("PayU refuses the refund: we say so, staff hear, and it is tried again as the same refund", async () => {
      const { id, token } = await asha.sendPaid()
      env.state.refundsFail = true
      expect((await decline(id)).status).toBe(200)
      expect(await asha.depositOf(id)).toMatchObject({ status: "refund_failed", refund_attempts: 1, refunded_at: null })
      expect((await adminView(id)).deposit.refund_error).toContain("PayU refund failed")
      expect((await asha.status(token)).data.request.deposit.status).toBe("refunding")
      expect(await asha.notes((n) => n.data?.title === "A buying request deposit was not refunded")).toHaveLength(1)
      expect(await emails("buying-request-deposit-refunded", (await asha.enquiryOf(id)).for_customer_email)).toEqual([])

      env.state.refundsFail = false
      await sweepEnquiryDeposits(getContainer())
      await sweepEnquiryDeposits(getContainer())
      expect(await asha.depositOf(id)).toMatchObject({ status: "refunded", refund_error: null })
      expect(env.state.refunds).toHaveLength(1)
    })

    it("paid twice, by PayU and by card: the second one goes back", async () => {
      const sent = await asha.send()
      const id = sent.data.request.id
      const link = asha.collectionIdOf(sent.data.request.pay_url)
      await answer(api.get(`/stripe/pay/collection/${link}`))
      const card = await asha.sessionOf(link, "pp_stripe_stripe")
      await asha.payuHook(await asha.payuPays(link))
      await asha.until(() => asha.depositOf(id), (d) => d.status === "held")
      stripeFake.succeed(card.data.id)
      await api.post("/hooks/payment/stripe_stripe", stripeFake.webhookBody(card.data.id), {
        headers: { "content-type": "application/json", "stripe-signature": "stub" },
      })
      await asha.until(async () => stripeFake.refunds, (r) => r.length > 0)
      expect(stripeFake.refunds).toEqual([expect.objectContaining({ payment_intent: card.data.id, amount: FULL_DEPOSIT * 100 })])
      expect(env.state.refunds).toEqual([])
      expect((await asha.depositOf(id)).status).toBe("held")
    })

    it("a changed list replaces the unpaid one; money that still lands on the old link goes back", async () => {
      const first = await asha.send()
      const link = asha.collectionIdOf(first.data.request.pay_url)
      const opened = await asha.payuPays(link)
      env.paid.clear()
      const second = await asha.send({ replaces: first.data.token })
      expect(second.status).toBe(201)
      const page = await answer(api.get(`/stripe/pay/collection/${link}`))
      expect([page.status, String(page.data).includes("newer request")]).toEqual([410, true])
      expect((await asha.status(first.data.token)).data.request).toMatchObject({ status: "replaced", pay_url: null })

      env.paid.set(opened.data.txnid, { amount: FULL_DEPOSIT, udf1: opened.id })
      await asha.payuHook(opened)
      const old = await asha.until(() => asha.depositOf(first.data.request.id), (d) => d.status === "refunded")
      expect(old).toMatchObject({ status: "refunded", refund_reason: "replaced" })
      expect((await asha.enquiryOf(first.data.request.id)).suppliers).toEqual([])
      expect(env.state.refunds).toHaveLength(1)

      // A paid request is never replaced.
      const paid = await asha.sendPaid()
      await asha.send({ replaces: paid.token })
      expect(await asha.depositOf(paid.id)).toMatchObject({ status: "held", refund_reason: null })
    })

    it("staff close a request with no quote: refunded; and its buyer email cannot be emptied", async () => {
      const { id } = await asha.sendPaid()
      const empty = await answer(api.post(`/admin/quote-enquiries/${id}`, { for_customer_email: "" }, { headers: admin }))
      expect(empty.status).toBe(400)
      expect((await answer(api.post(`/admin/quote-enquiries/${id}`, { status: "cancelled" }, { headers: admin }))).status).toBe(200)
      expect(await asha.depositOf(id)).toMatchObject({ status: "refunded", refund_reason: "closed" })
      expect((await decline(id)).status).toBe(200)
      expect(env.state.refunds).toHaveLength(1)
    })

    it("photos stop once it is paid, and the page survives the switch going off", async () => {
      const { token } = await asha.sendPaid()
      const late = await answer(
        api.post(`/store/b2b/buying-requests/${token}/files`, { name: "a.png", type: "image/png", content_base64: "iVBORw0KGgo=" }, asha.store)
      )
      expect(late.status).toBe(400)
      await api.post("/partners/b2b-request-settings", { store_id: shop.storeId, receives_b2b_requests: false }, { headers: shop.headers })
      expect((await asha.status(token)).status).toBe(200)
      expect((await asha.send()).status).toBe(400)
      await api.post("/partners/b2b-request-settings", { store_id: shop.storeId, receives_b2b_requests: true }, { headers: shop.headers })
    })

    it("a paid request carries on after JYT closes the shop; a new one is refused", async () => {
      const { id, token } = await asha.sendPaid()
      const url = `/admin/partners/${shop.partnerId}/b2b-request-settings`
      await api.post(url, { store_id: shop.storeId, allowed: false }, { headers: admin })
      expect((await asha.send()).status).toBe(400)
      expect((await asha.status(token)).status).toBe(200)
      expect(await asha.depositOf(id)).toMatchObject({ status: "held" })
      const refunds = env.state.refunds.length
      expect((await decline(id)).status).toBe(200)
      expect(await asha.depositOf(id)).toMatchObject({ status: "refunded" })
      expect(env.state.refunds).toHaveLength(refunds + 1)
    })
  })
})
