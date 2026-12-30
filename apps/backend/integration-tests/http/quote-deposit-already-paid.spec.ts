/**
 * A shop buyer who paid the small deposit with their request (#2984) sees on
 * the quote page exactly what accepting will charge: that deposit comes off the
 * total first, then the quote's percentage.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow, createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"

import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { answer, buyer, depositEnv, openShop } from "../helpers/buying-request-world"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { installStripeStub, stripeFake } from "../helpers/stripe-stub"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
const env = depositEnv()

jest.setTimeout(300 * 1000)

const PAID = 500

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("the quote page and a deposit already paid", () => {
    let shop: QuoteFixture
    let asha: ReturnType<typeof buyer>
    let n = 0

    beforeAll(async () => {
      env.install()
      await createAdminUser(getContainer())
      const admin = (await getAuthHeaders(api)).headers
      shop = await setupQuoteFixture(api, getContainer)
      await openShop(api, admin, shop)
      asha = buyer(api, getContainer, env, shop)
      const [region] = await (getContainer().resolve(Modules.TAX) as any).listTaxRegions({ country_code: "in", parent_id: null })
      if (!region) {
        await createTaxRegionsWorkflow(getContainer()).run({
          input: [{ country_code: "in", provider_id: "tp_system", default_tax_rate: { name: "Tax", code: "TAX", rate: 25 } } as any],
        })
      }
    })
    beforeEach(() => {
      env.paid.clear()
      env.state.refunds = []
      stripeFake.reset()
    })
    afterAll(() => env.restore())

    const service = (): any => getContainer().resolve(PARTNER_QUOTE_MODULE)
    const setDeposit = async (enquiryId: string, values: Record<string, unknown>) =>
      service().updatePartnerQuoteEnquiryDeposits({ id: (await asha.depositOf(enquiryId)).id, ...values })
    const paidRequest = async () => {
      const { id } = await asha.sendPaid({ email: `already-${++n}-${shop.unique}@buyer.test` })
      await setDeposit(id, { amount: PAID })
      return id
    }
    /** One line at 7,200 and 800 freight, plus 25% tax: 10,000 in all. */
    const quote = async (over: Record<string, any> = {}) => {
      const body = mintBody(shop, {
        lines: [{ variant_id: shop.variantB.id, quantity: 1, override_unit_amount: 7200 }],
        freight_override_amount: 800,
        deposit_pct: 30,
        buyer_email: `already-${++n}-${shop.unique}@buyer.test`,
        ...over,
      })
      const r = await answer(api.post("/partners/quotes", body, { headers: shop.headers }))
      expect([r.status, r.data?.message]).toEqual([201, undefined])
      return r.data.token as string
    }
    const shown = async (token: string) => {
      const r = await answer(api.get(`/store/b2b/quotes/${token}`, asha.store))
      expect(r.status).toBe(200)
      return r.data.quote.acceptance
    }
    const accept = async (token: string) => {
      const r = await answer(api.post(`/store/b2b/quotes/${token}/accept`, {}, asha.store))
      expect([r.status, r.data?.message]).toEqual([201, undefined])
      return r.data.acceptance.cart_id as string
    }
    /** What the cart, its schedule and checkout itself ask for. */
    const charged = async (cartId: string) => {
      const { data } = await getContainer()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({ entity: "cart", fields: ["id", "total"], filters: { id: cartId } })
      const [schedule] = await getContainer().resolve("payment_schedule").listPaymentSchedules({ cart_id: cartId })
      const terms = (await api.get(`/store/carts/${cartId}/quote-terms`, asha.store)).data.quote_terms
      const { payment_collection } = (await api.post("/store/payment-collections", { cart_id: cartId }, asha.store)).data
      return {
        cart: Number(data[0].total),
        total_due: Number(schedule.total_due),
        now: Number(schedule.deposit_amount),
        later: Number(schedule.balance_amount),
        terms: [terms.deposit_due_now, terms.balance_due_later],
        collected: Number(payment_collection.amount),
        collection_id: payment_collection.id as string,
      }
    }
    const pay = async (cartId: string, collectionId: string) => {
      await api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: "pp_payu_payu" }, asha.store)
      const session = await asha.sessionOf(collectionId, "pp_payu_payu")
      env.paid.set(session.data.txnid, { amount: Number(session.amount), udf1: session.id })
      await completeCartWorkflow(getContainer()).run({ input: { id: cartId } })
      return Number(session.amount)
    }

    it("10,000 at 30% with 500 paid: 2,850 shown, 2,850 charged, and it adds up", async () => {
      const token = await quote({ enquiry_id: await paidRequest() })
      const page = await shown(token)
      expect(page).toMatchObject({
        can_accept: true,
        total_due: 10000,
        already_paid: 500,
        deposit_pct: 30,
        deposit_amount: 2850,
        balance_amount: 6650,
      })
      // Looking takes nothing off yet.
      const cartId = await accept(token)
      const after = await charged(cartId)
      expect(after).toMatchObject({ cart: 9500, total_due: 9500, now: 2850, later: 6650, terms: [2850, 6650], collected: 2850 })

      // Accepted: the page still says the same, before and after paying.
      const same = { accepted: true, total_due: 10000, already_paid: 500, deposit_amount: 2850, balance_amount: 6650 }
      expect(await shown(token)).toMatchObject(same)
      expect(await pay(cartId, after.collection_id)).toBe(2850)
      expect(await shown(token)).toMatchObject(same)
    })

    it("nothing paid before: the percentage of the whole total, 30 when none is named", async () => {
      const token = await quote({ deposit_pct: undefined })
      expect(await shown(token)).toMatchObject({ total_due: 10000, already_paid: 0, deposit_pct: 30, deposit_amount: 3000, balance_amount: 7000 })
      expect(await charged(await accept(token))).toMatchObject({ cart: 10000, now: 3000, later: 7000, collected: 3000 })
    })

    it.each(["awaiting_payment", "refunding", "refunded", "refund_failed"])("a deposit that is %s does not count", async (status) => {
      const id = await paidRequest()
      const token = await quote({ enquiry_id: id })
      expect((await shown(token)).already_paid).toBe(500)
      await setDeposit(id, { status })
      expect(await shown(token)).toMatchObject({ already_paid: 0, deposit_amount: 3000, balance_amount: 7000 })
      expect(await charged(await accept(token))).toMatchObject({ cart: 10000, now: 3000, later: 7000, collected: 3000 })
      expect((await asha.depositOf(id)).status).toBe(status)
    })

    it("a deposit in another currency, or as large as the order, does not count", async () => {
      const id = await paidRequest()
      const token = await quote({ enquiry_id: id })
      await setDeposit(id, { currency_code: "usd" })
      expect(await shown(token)).toMatchObject({ already_paid: 0, deposit_amount: 3000 })
      await setDeposit(id, { currency_code: "inr", amount: 10000 })
      expect(await shown(token)).toMatchObject({ already_paid: 0, deposit_amount: 3000 })
    })

    it("already used on another quote: counted while it can still move, not once that one was ordered", async () => {
      const id = await paidRequest()
      const first = await quote({ enquiry_id: id })
      const one = await accept(first)
      const second = await quote({ enquiry_id: id })
      // The first was never paid, so accepting the second moves the deposit there.
      expect(await shown(second)).toMatchObject({ already_paid: 500, deposit_amount: 2850 })
      expect((await asha.depositOf(id)).credited_cart_id).toBe(one)
      const two = await accept(second)
      const now = await charged(two)
      expect(now).toMatchObject({ cart: 9500, now: 2850, later: 6650, collected: 2850 })
      expect((await charged(one)).cart).toBe(10000)
      expect((await shown(first)).already_paid).toBe(0)

      const third = await quote({ enquiry_id: id })
      // The buyer opened the payment page of the second a moment ago.
      await api.post(`/store/payment-collections/${now.collection_id}/payment-sessions`, { provider_id: "pp_payu_payu" }, asha.store)
      expect((await shown(third)).already_paid).toBe(0)
      await pay(two, now.collection_id)
      expect(await shown(third)).toMatchObject({ already_paid: 0, deposit_amount: 3000 })
      expect(await charged(await accept(third))).toMatchObject({ cart: 10000, now: 3000, later: 7000, collected: 3000 })
      expect(await asha.depositOf(id)).toMatchObject({ status: "credited", credited_cart_id: two })
      expect(env.state.refunds).toEqual([])
    })
  })
})
