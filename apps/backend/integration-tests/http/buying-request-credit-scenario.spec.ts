/**
 * The deposit comes off the order (#2984): the shop quotes, the buyer accepts
 * from the ordinary quote link, and pays that much less. Then the ways that can go
 * wrong: another currency, a cancelled order, an abandoned cart, the fee.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow, createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"

import { installStripeStub, stripeFake } from "../helpers/stripe-stub"
import { depositPaidBeforeOrder, sweepEnquiryDeposits } from "../../src/lib/buying-requests/deposit"
import { listStoreSaleSettlements } from "../../src/lib/seller-store-settlement"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { FULL_DEPOSIT, answer, buyer, depositEnv, openShop } from "../helpers/buying-request-world"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
const env = depositEnv()

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("buying request deposit taken off the order", () => {
    let admin: any
    let shop: QuoteFixture
    let asha: ReturnType<typeof buyer>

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
      stripeFake.reset()
    })
    afterAll(() => env.restore())

    const cartOf = async (id: string) =>
      (
        await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "cart",
          fields: ["id", "total", "currency_code", "credit_line_total", "credit_lines.*", "payment_collection.*"],
          filters: { id },
        })
      ).data[0]

    const quoteAndAccept = async (enquiryId: string, over: Record<string, any> = {}) => {
      const minted = await answer(
        api.post("/partners/quotes", { ...mintBody(shop, over), enquiry_id: enquiryId }, { headers: shop.headers })
      )
      expect([minted.status, minted.data?.message]).toEqual([201, undefined])
      // The buyer on the request, not whatever the form sent.
      expect(minted.data.quote.recipient_name).toBe("Asha Verma")
      const accepted = await answer(api.post(`/store/b2b/quotes/${minted.data.token}/accept`, {}, asha.store))
      expect([accepted.status, accepted.data?.message]).toEqual([201, undefined])
      return { minted: minted.data, token: minted.data.token as string, cartId: accepted.data.acceptance.cart_id as string }
    }

    it("lowers what is left to pay by exactly the deposit, once", async () => {
      const { id } = await asha.sendPaid()
      const { cartId, token, minted } = await quoteAndAccept(id)
      const cart = await cartOf(cartId)
      expect(cart.credit_lines).toHaveLength(1)
      expect(Number(cart.credit_lines[0].amount)).toBe(FULL_DEPOSIT)
      expect(Number(cart.credit_line_total)).toBe(FULL_DEPOSIT)
      expect(minted.quote.recipient_company).toBeTruthy()

      // The same goods without a deposit cost that much more.
      const plain = await answer(api.post("/partners/quotes", mintBody(shop), { headers: shop.headers }))
      const other = await answer(api.post(`/store/b2b/quotes/${plain.data.token}/accept`, {}, asha.store))
      const full = Number((await cartOf(other.data.acceptance.cart_id)).total)
      expect(Number(cart.total)).toBeCloseTo(full - FULL_DEPOSIT, 2)

      expect(await asha.depositOf(id)).toMatchObject({ status: "credited", credited_cart_id: cartId, credited_quote_id: minted.quote.id })

      // Pressing accept again does not take it off twice, and the job leaves it alone.
      await answer(api.post(`/store/b2b/quotes/${token}/accept`, {}, asha.store))
      await sweepEnquiryDeposits(getContainer(), new Date(Date.now() + 5 * 24 * 60 * 60 * 1000))
      expect((await cartOf(cartId)).credit_lines).toHaveLength(1)
      expect(env.state.refunds).toEqual([])

      // What is owed now and later adds up to the lowered total.
      const schedule = (
        await getContainer().resolve("payment_schedule").listPaymentSchedules({ cart_id: cartId })
      )[0]
      expect(Number(schedule.total_due)).toBeCloseTo(Number(cart.total), 2)
    })

    it("staff take it back off an abandoned cart, then refund it", async () => {
      const { id } = await asha.sendPaid()
      const { cartId } = await quoteAndAccept(id)
      const r = await answer(api.post(`/admin/quote-enquiries/${id}/refund-deposit`, {}, { headers: admin }))
      expect([r.status, r.data.enquiry?.deposit?.status]).toEqual([200, "refunded"])
      expect((await cartOf(cartId)).credit_lines ?? []).toHaveLength(0)
      expect(env.state.refunds).toHaveLength(1)
    })

    it("JYT's tax invoice for it counts the deposit as money paid, not as a discount", async () => {
      const staff = { headers: admin }
      const tax: any = getContainer().resolve(Modules.TAX)
      const [region] = await tax.listTaxRegions({ country_code: "in", parent_id: null })
      if (region) await tax.updateTaxRegions({ id: region.id, provider_id: "tp_in-gst_in-gst" })
      else {
        await createTaxRegionsWorkflow(getContainer()).run({
          input: [{ country_code: "in", provider_id: "tp_in-gst_in-gst", default_tax_rate: { name: "GST", code: "IN-GST", rate: 5 } } as any],
        })
      }
      await api.post(
        "/admin/platform-tax-identities/ptid_jyt_in/registered-address",
        { address_1: "1 Test Road", city: "New Delhi", province: "Delhi", postal_code: "110001" },
        staff
      )

      const { id } = await asha.sendPaid()
      const { cartId } = await quoteAndAccept(id, { deposit_pct: 100 })
      const { data } = await api.post("/store/payment-collections", { cart_id: cartId }, asha.store)
      const collectionId = data.payment_collection.id
      await api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: "pp_payu_payu" }, asha.store)
      const session = await asha.sessionOf(collectionId, "pp_payu_payu")
      env.paid.set(session.data.txnid, { amount: Number(session.amount), udf1: session.id })
      const { result } = await completeCartWorkflow(getContainer()).run({ input: { id: cartId } })
      const orderId = (result as any).id

      // GST needs the buyer's state; the quote's address has none.
      await api.post(`/admin/orders/${orderId}`, { shipping_address: { province: "Maharashtra" } }, staff)

      const bill = () => answer(api.post(`/admin/orders/${orderId}/tax-invoices`, { preview: true }, staff))
      expect((await bill()).data.message).toContain("partner's store")
      await api.post(`/admin/orders/${orderId}/jyt-seller`, { jyt_is_seller: true, reason: "Sold by JYT" }, staff)
      const res = await asha.until(bill, (r) => r.status === 200)
      expect([res.status, res.data?.message]).toEqual([200, undefined])

      const order = (await api.get(`/admin/orders/${orderId}?fields=id,total,item_tax_total,shipping_tax_total`, staff)).data.order
      const { totals } = res.data.preview
      expect(totals.grand_total).toBeCloseTo(Number(order.total) + FULL_DEPOSIT, 1)
      expect(totals.tax).toBeCloseTo(Number(order.item_tax_total) + Number(order.shipping_tax_total), 1)
      expect(totals.tax).toBeGreaterThan(0)
      expect(totals.paid).toBeCloseTo(totals.grand_total, 1)
    })

    it("an order placed with it: the fee is on the whole sale, and a cancel gives it back", async () => {
      const { id } = await asha.sendPaid()
      const { cartId } = await quoteAndAccept(id)
      const cart = await cartOf(cartId)

      const collection = await answer(api.post("/store/payment-collections", { cart_id: cartId }, asha.store))
      expect([collection.status, collection.data?.message]).toEqual([200, undefined])
      const collectionId = collection.data.payment_collection.id
      await api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: "pp_payu_payu" }, asha.store)
      const session = await asha.sessionOf(collectionId, "pp_payu_payu")
      expect(Number(session.amount)).toBeLessThan(Number(cart.total) + FULL_DEPOSIT)
      env.paid.set(session.data.txnid, { amount: Number(session.amount), udf1: session.id })
      const { result } = await completeCartWorkflow(getContainer()).run({ input: { id: cartId } })
      const orderId = (result as any).id
      const order = (await api.get(`/admin/orders/${orderId}?fields=id,total,credit_line_total`, { headers: admin })).data.order
      expect(Number(order.total)).toBeCloseTo(Number(cart.total), 2)
      expect(await depositPaidBeforeOrder(getContainer(), orderId)).toBe(FULL_DEPOSIT)

      const billing: any = getContainer().resolve("partner_billing")
      const fee = await asha.until(() => billing.findFeeForOrder(orderId), (f) => Boolean(f))
      expect(Number((fee as any).order_total)).toBeCloseTo(Number(order.total) + FULL_DEPOSIT, 2)

      // JYT has the deposit whoever took the rest. Were that forgotten, a sale
      // paid into the shop's own account would read as "nothing for JYT to pay".
      const sale = async () => (await listStoreSaleSettlements(getContainer(), shop.partnerId, { orderId, includePending: true, includePaid: true }))[0]
      expect(await sale()).toMatchObject({ collected_by: "jyt", seller_has: 0 })
      const payments: any = getContainer().resolve(Modules.PAYMENT)
      const [payment] = await payments.listPayments({ payment_collection_id: collectionId })
      await payments.updatePayment({ id: payment.id, data: { ...payment.data, partner_merchant_key: "shop_key" } })
      const mixed = await sale()
      expect(mixed.collected_by).toBe("jyt")
      expect(mixed.status).not.toBe("seller_collected")
      expect(mixed.seller_has).toBeCloseTo(Number(payment.amount), 0)
      // Never more than what JYT holds: the deposit.
      expect(mixed.amount).toBeLessThanOrEqual(FULL_DEPOSIT)
      await payments.updatePayment({ id: payment.id, data: payment.data })

      // It belongs to an order now: staff cancel that instead.
      const no = await answer(api.post(`/admin/quote-enquiries/${id}/refund-deposit`, {}, { headers: admin }))
      expect([no.status, /Cancel that order/.test(no.data.message)]).toEqual([400, true])
      expect(env.state.refunds).toEqual([])

      await api.post(`/admin/orders/${orderId}/cancel`, {}, { headers: admin })
      const deposit = await asha.until(() => asha.depositOf(id), (d) => d.status === "refunded")
      expect(deposit).toMatchObject({ status: "refunded", refund_reason: "order_cancelled" })
      // The deposit once, and the order's own payment once.
      const back = await asha.until(async () => env.state.refunds, (r) => r.length > 1)
      expect(back.map((r) => Number(r.amount)).sort((a, b) => a - b)).toEqual(
        [FULL_DEPOSIT, Number(session.amount)].sort((a, b) => a - b)
      )
    })
  })
})
