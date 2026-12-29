/**
 * Who has the money when a buyer pays a partner's store in cash.
 *
 *   - Collected at the partner's own place: the partner took it. JYT pays
 *     nothing for the sale, and its 15% goes on the partner's monthly bill,
 *     as for a sale into the partner's own payment account.
 *   - Collected there, but JYT staff wrote the payment down: it may have been a
 *     transfer to JYT, so it is shown for staff to decide and never dropped.
 *   - Courier cash on delivery: it comes to JYT, which pays the partner.
 *   - Collected at JYT's pickup point, or paid to JYT by a PayU link that the
 *     cash provider only records: JYT has it, and pays the partner.
 *
 * Every sale is read through the admin's "settleable store sales". Delhivery
 * is faked (`DELHIVERY_STUB=1`); nothing outside is called.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { completeCartFromExternalPayment } from "../../src/api/store/payu/lib/complete-from-external"
import { runPartnerBills } from "../../src/lib/partner-bill-run"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { createPickupOption } from "../helpers/pickup-option"
import { setupQuoteFixture, VARIANT_A_PRICE, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

const ENV = {
  DELHIVERY_API_TOKEN: "test-delhivery-token",
  DELHIVERY_STUB: "1",
  COD_COURIER_MAX_ORDER_TOTAL_INR: "100000",
}
const saved: Record<string, string | undefined> = {}

setupSharedTestSuite(() => {
  describe("cash on a partner's store: who has it", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()
    const query = () => container().resolve(ContainerRegistrationKeys.QUERY) as any
    const knex = () => container().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
    const fail = (e: any) => e.response

    let seller: QuoteFixture
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let ownPickup: string
    let jytPickup: string

    beforeAll(async () => {
      for (const [k, v] of Object.entries(ENV)) {
        saved[k] = process.env[k]
        process.env[k] = v
      }
      await createAdminUser(container())
      admin = await getAuthHeaders(api())
      await ensureHouseStoreRegion(container())
      seller = await setupQuoteFixture(api(), container)
      store = { headers: { "x-publishable-api-key": seller.publishableKey } }
      ownPickup = await createPickupOption(
        container(),
        seller.locationId,
        `own ${seller.unique}`,
        seller.productId
      )

      // JYT's own pickup point, offered on the partner's store.
      const jyt = await (container().resolve(Modules.STOCK_LOCATION) as any).createStockLocations({
        name: `JYT counter ${seller.unique}`,
        address: { address_1: "1 Temple Road", city: "Dharamshala", country_code: "IN", postal_code: "176215" },
      })
      await (container().resolve("link") as any).create({
        [Modules.SALES_CHANNEL]: { sales_channel_id: seller.salesChannelId },
        [Modules.STOCK_LOCATION]: { stock_location_id: jyt.id },
      })
      jytPickup = await createPickupOption(container(), jyt.id, `jyt ${seller.unique}`, seller.productId)
    })

    afterAll(() => {
      for (const k of Object.keys(ENV)) {
        if (saved[k] === undefined) delete process.env[k]
        else process.env[k] = saved[k]
      }
    })

    const cartWith = async (optionId: string) => {
      const cart = (
        await api().post(
          "/store/carts",
          {
            region_id: seller.regionId,
            email: `buyer-${Math.random().toString(36).slice(2, 8)}@jaalyantra.test`,
            items: [{ variant_id: seller.variantA.id, quantity: 1 }],
            shipping_address: {
              first_name: "Cash",
              last_name: "Buyer",
              address_1: "4 Lal Chowk",
              city: "Srinagar",
              province: "JK",
              postal_code: "190002",
              country_code: "in",
              phone: "+919000000001",
            },
          },
          store
        )
      ).data.cart
      const added = await api()
        .post(`/store/carts/${cart.id}/shipping-methods`, { option_id: optionId }, store)
        .catch(fail)
      expect([added.status, added.data?.message]).toEqual([200, undefined])
      return cart.id as string
    }

    /** The buyer chooses cash at checkout. */
    const placeCash = async (optionId: string) => {
      const cartId = await cartWith(optionId)
      const pc = (await api().post("/store/payment-collections", { cart_id: cartId }, store)).data.payment_collection
      await api().post(
        `/store/payment-collections/${pc.id}/payment-sessions`,
        { provider_id: "pp_system_default" },
        store
      )
      const done = await api().post(`/store/carts/${cartId}/complete`, {}, store).catch(fail)
      expect([done.data?.type, done.data?.error?.message]).toEqual(["order", undefined])
      return done.data.order.id as string
    }

    const read = async (orderId: string) =>
      (
        await query().graph({
          entity: "order",
          fields: [
            "id",
            "metadata",
            "items.id",
            "items.quantity",
            "payment_collections.payments.id",
            "fulfillments.id",
          ],
          filters: { id: orderId },
        })
      ).data[0]

    /** The payment is recorded, the goods handed over, and eight days pass. */
    const handOver = async (orderId: string, recordedBy: "staff" | "seller" = "staff") => {
      const order = await read(orderId)
      const paid = await api()
        .post(
          `/${recordedBy === "staff" ? "admin" : "partners"}/payments/${order.payment_collections[0].payments[0].id}/capture`,
          {},
          recordedBy === "staff" ? admin : { headers: seller.headers }
        )
        .catch(fail)
      expect(paid.status).toBe(200)
      const items = order.items.map((i: any) => ({ id: i.id, quantity: i.quantity }))
      const made = await api()
        .post(`/admin/orders/${orderId}/fulfillments`, { location_id: seller.locationId, items }, admin)
        .catch(fail)
      expect(made.status).toBe(200)
      const fid = (await read(orderId)).fulfillments[0].id
      const done = await api()
        .post(`/admin/orders/${orderId}/fulfillments/${fid}/mark-as-delivered`, {}, admin)
        .catch(fail)
      expect(done.status).toBe(200)
      await knex()("fulfillment")
        .where({ id: fid })
        .update({ delivered_at: new Date(Date.now() - 8 * 86400000) })
    }

    const sale = async (orderId: string) =>
      (
        await api().get(
          `/admin/payment-submissions/settleable-store-sales?partner_id=${seller.partnerId}&include_pending=true&include_paid=true`,
          admin
        )
      ).data.store_sales.find((r: any) => r.order_id === orderId)

    const pay = (orderId: string) =>
      api()
        .post(
          "/admin/payment-submissions",
          { partner_id: seller.partnerId, store_sale_lines: [{ order_id: orderId }] },
          admin
        )
        .catch(fail)

    const feeOf = async (orderId: string) => {
      const billing: any = container().resolve("partner_billing")
      for (let i = 0; i < 40; i++) {
        const [row] = await billing.listPartnerFees({ order_id: orderId })
        if (row) return row
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error("no fee was accrued")
    }

    it("collected at the partner's own place: JYT owes nothing, and bills its 15%", async () => {
      const orderId = await placeCash(ownPickup)
      const fee = await feeOf(orderId)
      expect(await sale(orderId)).toMatchObject({ status: "seller_collected", collected_by: "seller", payable: 0 })

      await handOver(orderId, "seller")
      const theirs = { status: "seller_collected", collected_by: "seller", payable: 0 }
      expect(await sale(orderId)).toMatchObject(theirs)
      const refused = await pay(orderId)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/in cash at their pickup point/)

      // On a paid plan, the fee is on the month's bill, as for an own-account sale.
      const plans: any = container().resolve(PARTNER_PLAN_MODULE)
      const plan = await plans.createPartnerPlans({
        name: "Own account",
        slug: `own-${seller.unique}`,
        price: 1000,
        currency_code: "inr",
        features: {},
      })
      await plans.createPartnerSubscriptions({
        partner_id: seller.partnerId,
        plan_id: plan.id,
        status: "active",
        current_period_start: new Date(),
      })
      const now = new Date()
      const { rows } = await runPartnerBills(container(), {
        dryRun: true,
        partnerIds: [seller.partnerId],
        runAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
      })
      expect(rows[0].bill?.lines.filter((l: any) => l.type === "fee")).toEqual([
        expect.objectContaining({ order_id: orderId, amount: Number(fee.commission_amount) }),
      ])

      // A courier brings a return back: it was still collected in person.
      const order = await read(orderId)
      await (container().resolve(Modules.ORDER) as any).createReturn({
        order_id: orderId,
        items: [{ id: order.items[0].id, quantity: 1 }],
        shipping_method: { name: "Courier back", amount: 0, shipping_option_id: seller.shippingOptionId },
      })
      expect(await sale(orderId)).toMatchObject(theirs)

      // The pickup option is taken off the store later: the order does not change hands.
      await (container().resolve(Modules.FULFILLMENT) as any).softDeleteShippingOptions([ownPickup])
      expect(await sale(orderId)).toMatchObject(theirs)
    })

    const listed = async (orderId: string) =>
      (
        await api().get(`/admin/payment-submissions/settleable-store-sales?partner_id=${seller.partnerId}`, admin)
      ).data.store_sales.find((r: any) => r.order_id === orderId)
    const decide = (orderId: string, held_by: string, who: any = admin) =>
      api().post(`/admin/orders/${orderId}/cash-holder`, { held_by }, who).catch(fail)

    it("a payment staff recorded: flagged with its amount until staff say who has it", async () => {
      const orderId = await placeCash(ownPickup)
      await feeOf(orderId)
      await handOver(orderId, "staff")

      // On the plain list, which hides sales that owe nothing.
      const row = await listed(orderId)
      expect(row).toMatchObject({ status: "check_payment", collected_by: "unsure", payable: 0 })
      expect(row.amount).toBeGreaterThan(0)
      const owed = (await api().get("/admin/payment-submissions/partners-owed", admin)).data
      const mine = owed.partners_owed.find((p: any) => p.partner_id === seller.partnerId)
      expect(mine).toMatchObject({ check_first_count: 1, check_first_amount: row.amount })
      const refused = await pay(orderId)
      expect([refused.status, refused.data.message]).toEqual([400, expect.stringMatching(/Say who holds it first/)])

      expect((await decide(orderId, "nobody")).status).toBe(400)
      expect((await decide(orderId, "seller", { headers: seller.headers })).status).toBe(401)
      expect((await decide(orderId, "seller")).status).toBe(200)
      expect(await listed(orderId)).toBeUndefined()
      expect(await sale(orderId)).toMatchObject({ status: "seller_collected", collected_by: "seller", payable: 0 })

      // Said wrong: it can be put right until it is on a payout.
      expect((await decide(orderId, "jyt")).status).toBe(200)
      expect(await listed(orderId)).toMatchObject({ status: "payable", collected_by: "jyt", payable: row.amount })
      expect((await pay(orderId)).status).toBe(201)
      expect((await decide(orderId, "seller")).data.message).toMatch(/already on a payout/)
    })

    it("courier cash on delivery comes to JYT, which pays the partner", async () => {
      const orderId = await placeCash(seller.shippingOptionId)
      await feeOf(orderId)
      let mode: unknown
      for (let i = 0; i < 40 && mode !== "cod"; i++) {
        mode = (await read(orderId)).metadata?.payment_mode
        if (mode !== "cod") await new Promise((r) => setTimeout(r, 250))
      }
      expect(mode).toBe("cod")
      await handOver(orderId)
      const row = await sale(orderId)
      expect(row).toMatchObject({ status: "payable", collected_by: "jyt", goods: VARIANT_A_PRICE })
      expect(row.payable).toBe(row.amount)
      expect(row.payable).toBeGreaterThan(0)
      expect((await pay(orderId)).status).toBe(201)
      expect((await decide(orderId, "seller")).data.message).toMatch(/nothing to decide/)
    })

    it("cash taken at JYT's own pickup point is JYT's to pay out", async () => {
      const orderId = await placeCash(jytPickup)
      await feeOf(orderId)
      await handOver(orderId)
      const row = await sale(orderId)
      expect(row).toMatchObject({ status: "payable", collected_by: "jyt" })
      expect(row.payable).toBeGreaterThan(0)
    })

    const paidByLink = async (txnid: string) => {
      const cartId = await cartWith(ownPickup)
      const { order_id } = await completeCartFromExternalPayment(container(), cartId, { provider: "payu_link", txnid })
      expect(order_id).toBeTruthy()
      await feeOf(order_id!)
      return { cartId, orderId: order_id! }
    }

    it("a PayU link paid to JYT is not cash, though the cash provider records it", async () => {
      const { cartId, orderId } = await paidByLink("test-link-txn")
      // Even when the seller is the one who records it as paid.
      await handOver(orderId, "seller")
      const theirs = { status: "payable", collected_by: "jyt" }
      const row = await sale(orderId)
      expect(row).toMatchObject(theirs)
      expect(row.payable).toBeGreaterThan(0)

      // The mark is missing: the cart still says a link placed this order.
      const payment: any = container().resolve(Modules.PAYMENT)
      const pc = (
        await query().graph({ entity: "order", fields: ["payment_collections.id", "payment_collections.metadata"], filters: { id: orderId } })
      ).data[0].payment_collections[0]
      expect(pc.metadata.external_payment).toMatchObject({ txnid: "test-link-txn" })
      await payment.updatePaymentCollections(pc.id, { metadata: { external_payment: null } })
      expect(await sale(orderId)).toMatchObject({ ...theirs, payable: row.payable })

      // The buyer cannot take that away: a completed cart is closed to them.
      const touched = await api().post(`/store/carts/${cartId}`, { metadata: { payu_order_id: null } }, store).catch(fail)
      expect(touched.status).toBeGreaterThanOrEqual(400)
      expect(await sale(orderId)).toMatchObject(theirs)
    })

    it("no order is placed for a paid link that cannot be marked as paid to JYT", async () => {
      const cartId = await cartWith(ownPickup)
      const payment: any = container().resolve(Modules.PAYMENT)
      const write = jest.spyOn(payment, "updatePaymentCollections").mockRejectedValue(new Error("down"))
      const ref = { provider: "payu_link", txnid: "test-link-retry" }
      await expect(completeCartFromExternalPayment(container(), cartId, ref)).rejects.toThrow("down")
      write.mockRestore()
      const again = await completeCartFromExternalPayment(container(), cartId, ref)
      expect(again).toMatchObject({ already_completed: false, order_id: expect.any(String) })
    })
  })
})
