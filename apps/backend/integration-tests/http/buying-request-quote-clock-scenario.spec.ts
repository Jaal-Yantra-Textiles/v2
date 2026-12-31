/**
 * After the shop quotes (#2984): the deposit goes back by itself when the
 * quote runs out unused, follows a newer quote, and is never both taken off an
 * order and refunded.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

import { reviewEnquiryDeposit, sweepEnquiryDeposits } from "../../src/lib/buying-requests/deposit"
import { FULL_DEPOSIT, answer, buyer, depositEnv, openShop } from "../helpers/buying-request-world"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { installStripeStub, stripeFake } from "../helpers/stripe-stub"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
const env = depositEnv()
const DAY = 24 * 60 * 60 * 1000

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("a quoted buying request and its deposit", () => {
    let admin: any
    let shop: QuoteFixture
    let asha: ReturnType<typeof buyer>
    let n = 0

    beforeAll(async () => {
      env.install()
      await createAdminUser(getContainer())
      admin = (await getAuthHeaders(api)).headers
      shop = await setupQuoteFixture(api, getContainer)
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

    const service = (): any => getContainer().resolve(PARTNER_QUOTE_MODULE)
    const inDays = (d: number) => new Date(Date.now() + d * DAY)
    // A buyer of their own each time: a new quote replaces a buyer's older ones.
    const paidRequest = () => asha.sendPaid({ email: `clock-${++n}-${shop.unique}@buyer.test` })
    const quote = async (enquiryId: string, days: number | null = 10) => {
      const r = await answer(api.post("/partners/quotes", { ...mintBody(shop), enquiry_id: enquiryId }, { headers: shop.headers }))
      expect([r.status, r.data?.message]).toEqual([201, undefined])
      await service().updatePartnerQuotes({ id: r.data.quote.id, expires_at: days === null ? null : inDays(days) })
      return { id: r.data.quote.id as string, token: r.data.token as string }
    }
    const accept = (token: string) => answer(api.post(`/store/b2b/quotes/${token}/accept`, {}, asha.store))
    const cartOf = async (id: string) =>
      (
        await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "cart",
          fields: ["id", "total", "credit_lines.*", "payment_collection.id", "payment_collection.amount"],
          filters: { id },
        })
      ).data[0]
    const credits = async (cartId: string) => ((await cartOf(cartId)).credit_lines ?? []).length
    const refundsOf = (r: { session: any }) => env.state.refunds.filter((x) => x.mihpayid === `mih_${r.session.data.txnid}`)

    it("runs out unused: back by itself, the buyer is told why, and the page shows the day", async () => {
      const r = await paidRequest()
      const q = await quote(r.id, 10)
      const page = (await asha.status(r.token)).data.request.deposit
      expect(page).toMatchObject({ status: "held", quoted: true })
      expect(Math.abs(+new Date(page.refund_due_at) - +inDays(10) - 60 * 60 * 1000)).toBeLessThan(60_000)
      const seen = (await api.get(`/partners/enquiries/${r.id}`, { headers: shop.headers })).data.enquiry.deposit
      expect(seen).toMatchObject({ quoted: true, refund_due_at: page.refund_due_at })

      await sweepEnquiryDeposits(getContainer(), inDays(9))
      expect((await asha.depositOf(r.id)).status).toBe("held")
      await sweepEnquiryDeposits(getContainer(), inDays(11))
      expect(await asha.depositOf(r.id)).toMatchObject({ status: "refunded", refund_reason: "quote_expired" })
      expect(refundsOf(r)).toHaveLength(1)
      const enquiry = await asha.enquiryOf(r.id)
      expect(enquiry.status).toBe("closed")
      const [mail] = await asha.notes((x) => x.template === "buying-request-deposit-refunded" && x.to === enquiry.for_customer_email)
      expect(mail.data._template_html_content).toContain("ran out before you ordered")

      // A buyer whose clock is behind ours still gets the goods, at the full price.
      const late = await accept(q.token)
      expect(late.status).toBe(201)
      expect(await credits(late.data.acceptance.cart_id)).toBe(0)
      await sweepEnquiryDeposits(getContainer(), inDays(60))
      expect(refundsOf(r)).toHaveLength(1)
    })

    it("a newer quote moves the day; an older one running out changes nothing", async () => {
      const r = await paidRequest()
      const first = await quote(r.id, 3)
      const second = await quote(r.id, 20)
      expect((await service().retrievePartnerQuote(first.id)).status).toBe("superseded")
      await sweepEnquiryDeposits(getContainer(), inDays(15))
      expect((await asha.depositOf(r.id)).status).toBe("held")
      // Staff move the end of the live one: the deposit follows.
      await service().updatePartnerQuotes({ id: second.id, expires_at: inDays(30) })
      await sweepEnquiryDeposits(getContainer(), inDays(21))
      expect((await asha.depositOf(r.id)).status).toBe("held")
      await sweepEnquiryDeposits(getContainer(), inDays(31))
      expect((await asha.depositOf(r.id)).refund_reason).toBe("quote_expired")
    })

    it("a newer quote made without naming the request still answers it", async () => {
      const r = await paidRequest()
      await quote(r.id, 3)
      const { for_customer_email } = await asha.enquiryOf(r.id)
      const plain = await answer(
        api.post(
          "/admin/quotes",
          { ...mintBody(shop), partner_id: shop.partnerId, buyer_email: for_customer_email, ttl_days: 20 },
          { headers: admin }
        )
      )
      expect([plain.status, plain.data.quote?.enquiry_id]).toEqual([201, r.id])
      await sweepEnquiryDeposits(getContainer(), inDays(15))
      expect((await asha.depositOf(r.id)).status).toBe("held")
      const cartId = (await accept(plain.data.token)).data.acceptance.cart_id
      expect(await credits(cartId)).toBe(1)
    })

    it("taken back with nothing in its place: a day later, once the first week is over", async () => {
      const r = await paidRequest()
      const q = await quote(r.id, 20)
      expect((await answer(api.post(`/partners/quotes/${q.id}/revoke`, {}, { headers: shop.headers }))).status).toBe(200)
      // Someone opening the dead link does not move the day.
      await api.get(`/store/b2b/quotes/${q.token}`, asha.store)
      await sweepEnquiryDeposits(getContainer(), inDays(6.9))
      expect((await asha.depositOf(r.id)).status).toBe("held")
      await sweepEnquiryDeposits(getContainer(), inDays(7.1))
      expect(await asha.depositOf(r.id)).toMatchObject({ status: "refunded", refund_reason: "quote_withdrawn" })
    })

    it("a quote saved without an end holds it 30 days", async () => {
      const r = await paidRequest()
      await quote(r.id, null)
      await sweepEnquiryDeposits(getContainer(), inDays(29))
      expect((await asha.depositOf(r.id)).status).toBe("held")
      await sweepEnquiryDeposits(getContainer(), inDays(30.1))
      expect((await asha.depositOf(r.id)).refund_reason).toBe("quote_expired")
    })

    it("accepted at the very moment the job runs: credited or refunded, never both", async () => {
      const seen = new Set<string>()
      for (let i = 0; i < 6; i++) {
        const r = await paidRequest()
        const q = await quote(r.id, 10)
        // The job believes the quote has just run out while the buyer accepts it.
        const job = async () => {
          await new Promise((ok) => setTimeout(ok, i * 120))
          return reviewEnquiryDeposit(getContainer(), r.id, inDays(10.1))
        }
        const [accepted] = await Promise.all([accept(q.token), job()])
        expect([accepted.status, accepted.data?.message]).toEqual([201, undefined])
        const deposit = await asha.depositOf(r.id)
        const onCart = await credits(accepted.data.acceptance.cart_id)
        seen.add(deposit.status)
        expect([deposit.status, onCart, refundsOf(r).length]).toEqual(
          deposit.status === "credited" ? ["credited", 1, 0] : ["refunded", 0, 1]
        )
        // What is asked for matches what is on the cart.
        const cart = await cartOf(accepted.data.acceptance.cart_id)
        const [schedule] = await getContainer().resolve("payment_schedule").listPaymentSchedules({ cart_id: cart.id })
        expect(Number(schedule.total_due)).toBeCloseTo(Number(cart.total), 2)
      }
      expect(seen.size).toBeGreaterThan(0)
    })

    it("accepted while the refund is half way: the deposit is not also taken off the order", async () => {
      const r = await paidRequest()
      const q = await quote(r.id, 10)
      const quotes = service()
      const real = quotes.updatePartnerQuoteEnquiryDeposits.bind(quotes)
      let accepting: Promise<any> | null = null
      const spy = jest.spyOn(quotes, "updatePartnerQuoteEnquiryDeposits").mockImplementation(async (values: any) => {
        if (values?.status === "refunding" && !accepting) {
          accepting = accept(q.token)
          await new Promise((ok) => setTimeout(ok, 2500))
        }
        return real(values)
      })
      try {
        expect(await reviewEnquiryDeposit(getContainer(), r.id, inDays(10.1))).toBe("quote_expired")
        const accepted = await accepting!
        expect(accepted.status).toBe(201)
        expect((await asha.depositOf(r.id)).status).toBe("refunded")
        expect([await credits(accepted.data.acceptance.cart_id), refundsOf(r).length]).toEqual([0, 1])
      } finally {
        spy.mockRestore()
      }
    })

    it("accepted but never paid: off the cart and back, and the cart asks for the full price", async () => {
      const r = await paidRequest()
      const q = await quote(r.id, 2)
      const cartId = (await accept(q.token)).data.acceptance.cart_id
      const before = await cartOf(cartId)
      const collection = await answer(api.post("/store/payment-collections", { cart_id: cartId }, asha.store))
      const collectionId = collection.data.payment_collection.id
      await api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: "pp_payu_payu" }, asha.store)

      // The quote is over, but a week has not passed since they accepted.
      await sweepEnquiryDeposits(getContainer(), inDays(5))
      expect((await asha.depositOf(r.id)).status).toBe("credited")
      // Payment page opened a moment ago, seen from a job that thinks it is late.
      const pg: any = getContainer().resolve("__pg_connection__")
      await service().updatePartnerQuotes({ id: q.id, accepted_at: inDays(-9), expires_at: inDays(-3) })
      expect(await reviewEnquiryDeposit(getContainer(), r.id)).toBeNull()
      expect(await credits(cartId)).toBe(1)

      await pg.raw(`update payment_session set created_at = now() - interval '2 days', updated_at = now() - interval '2 days' where payment_collection_id = ?`, [collectionId])
      expect(await reviewEnquiryDeposit(getContainer(), r.id)).toBe("quote_expired")
      expect(refundsOf(r)).toHaveLength(1)
      const after = await cartOf(cartId)
      expect(after.credit_lines ?? []).toHaveLength(0)
      expect(Number(after.total)).toBeCloseTo(Number(before.total) + FULL_DEPOSIT, 2)
      const [schedule] = await getContainer().resolve("payment_schedule").listPaymentSchedules({ cart_id: cartId })
      expect(Number(schedule.total_due)).toBeCloseTo(Number(after.total), 2)
      expect(Number(schedule.deposit_amount) + Number(schedule.balance_amount)).toBeCloseTo(Number(after.total), 2)
      expect(Number(after.payment_collection.amount)).toBeCloseTo(Number(schedule.deposit_amount), 2)
    })

    it("an order was placed: the deposit stays with it for good", async () => {
      const r = await paidRequest()
      const q = await quote(r.id, 2)
      const cartId = (await accept(q.token)).data.acceptance.cart_id
      const collection = await answer(api.post("/store/payment-collections", { cart_id: cartId }, asha.store))
      const collectionId = collection.data.payment_collection.id
      await api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: "pp_payu_payu" }, asha.store)
      const session = await asha.sessionOf(collectionId, "pp_payu_payu")
      env.paid.set(session.data.txnid, { amount: Number(session.amount), udf1: session.id })
      await service().updatePartnerQuotes({ id: q.id, accepted_at: inDays(-9), expires_at: inDays(-3) })
      // Checkout and the job at the same moment.
      const [done] = await Promise.all([
        completeCartWorkflow(getContainer()).run({ input: { id: cartId } }),
        reviewEnquiryDeposit(getContainer(), r.id),
        sweepEnquiryDeposits(getContainer()),
      ])
      expect((done.result as any).id).toBeTruthy()
      await sweepEnquiryDeposits(getContainer(), inDays(90))
      expect((await asha.depositOf(r.id)).status).toBe("credited")
      expect(refundsOf(r)).toEqual([])
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "order",
        fields: ["id", "credit_line_total"],
        filters: { id: (done.result as any).id },
      })
      expect(Number(data[0].credit_line_total)).toBe(FULL_DEPOSIT)
    })

    it("accepted one, then accepted the newer one: the deposit moves along", async () => {
      const r = await paidRequest()
      const first = await quote(r.id, 10)
      const one = (await accept(first.token)).data.acceptance.cart_id
      const second = await quote(r.id, 10)
      const two = (await accept(second.token)).data.acceptance.cart_id
      expect(two).not.toBe(one)
      expect([await credits(one), await credits(two)]).toEqual([0, 1])
      expect(await asha.depositOf(r.id)).toMatchObject({ status: "credited", credited_cart_id: two, credited_quote_id: second.id })
      expect(refundsOf(r)).toEqual([])
      expect(await getContainer().resolve(Modules.CART).listCreditLines({ cart_id: [one, two] } as any)).toHaveLength(1)
    })
  })
})
