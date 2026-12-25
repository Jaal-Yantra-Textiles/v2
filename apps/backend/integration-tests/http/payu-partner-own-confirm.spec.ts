/**
 * A payment to a partner's OWN PayU account must place the order even when
 * the buyer closes the page after paying:
 *   1. POST /webhooks/payu/partner (hash checked with the partner's salt,
 *      PayU verify_payment, shared completion) places it, once, even when
 *      PayU sends the webhook twice.
 *   2. The reconcile-pending-payu-payments job places it when no webhook came.
 *
 * Real DB, real routes and workflows; PayU is faked at fetch.
 */
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("base64")

// The PayU provider only registers when these exist at boot (medusa-config.ts).
process.env.PAYU_MERCHANT_KEY = process.env.PAYU_MERCHANT_KEY || "it_payu_key"
process.env.PAYU_MERCHANT_SALT = process.env.PAYU_MERCHANT_SALT || "it_payu_salt"
process.env.PAYU_MODE = "test"

import { Modules } from "@medusajs/utils"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { createTestCustomer } from "../helpers/create-customer"
import { setupCheckoutInfrastructure } from "../helpers/setup-checkout-infrastructure"
import crypto from "crypto"
import { sealSecret } from "../../src/lib/secrets/secret-box"
import reconcilePendingPayuPayments from "../../src/jobs/reconcile-pending-payu-payments"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

/** txnids PayU's (fake) verify_payment reports as paid in full. */
const PAID = new Set<string>()

const realFetch = global.fetch
function installFakePayu() {
  global.fetch = (async (url: any, init?: any) => {
    const u = String(url)
    if (u.includes("payu.in/merchant/postservice")) {
      const txn = new URLSearchParams(String(init?.body ?? "")).get("var1") || ""
      const body = PAID.has(txn)
        ? { status: 1, msg: "ok", transaction_details: { [txn]: { status: "success", mihpayid: `mih_${txn}`, amt: "100000.00" } } }
        : { status: 0, msg: "0 out of 1 Transactions Fetched Successfully", transaction_details: {} }
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })
    }
    return realFetch(url, init)
  }) as any
}

setupSharedTestSuite(() => {
  describe("PayU on a partner's own account confirms without the buyer (webhook + reconcile)", () => {
    const { api, getContainer } = getSharedTestEnv()

    let pk: string
    let regionId: string
    let variantId: string
    let adminHeaders: any

    beforeAll(() => installFakePayu())
    afterAll(() => {
      global.fetch = realFetch
    })

    beforeEach(async () => {
      PAID.clear()
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)
      const { apiKey } = await createTestCustomer(container)
      pk = apiKey.token

      const region = await api.post(
        "/admin/regions",
        { name: "US", currency_code: "usd", countries: ["us"] },
        adminHeaders
      )
      regionId = region.data.region.id
      const infra = await setupCheckoutInfrastructure(container, regionId)
      // INR regions in prod have PayU enabled → link completion picks pp_payu_payu.
      await api.post(`/admin/regions/${regionId}`, { payment_providers: ["pp_payu_payu"] }, adminHeaders)

      const storeService: any = container.resolve(Modules.STORE)
      const store = (await storeService.listStores({}))?.[0]
      const salesChannelId = store?.default_sales_channel_id
      try {
        await (container.resolve("link") as any).create({
          [Modules.SALES_CHANNEL]: { sales_channel_id: salesChannelId },
          [Modules.STOCK_LOCATION]: { stock_location_id: infra.stockLocation.id },
        })
      } catch {
        /* exists */
      }

      const product = await api.post(
        "/admin/products",
        {
          title: `PayU verify ${Date.now()}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "Size", values: ["M"] }],
          variants: [
            { title: "M", options: { Size: "M" }, prices: [{ amount: 499, currency_code: "usd" }], manage_inventory: false },
          ],
        },
        adminHeaders
      )
      variantId = product.data.product.variants[0].id
    })

    const sh = () => ({ headers: { "x-publishable-api-key": pk } })

    const buildCart = async (): Promise<string> => {
      const cartRes = await api.post(
        "/store/carts",
        {
          region_id: regionId,
          email: "buyer@jyt.test",
          items: [{ variant_id: variantId, quantity: 1 }],
          shipping_address: {
            first_name: "Asha",
            last_name: "Buyer",
            address_1: "1 Market St",
            city: "New York",
            postal_code: "10001",
            country_code: "us",
          },
        },
        sh()
      )
      const cartId = cartRes.data.cart.id
      const so = await api.get(`/store/shipping-options?cart_id=${cartId}`, sh())
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: so.data.shipping_options[0].id }, sh())
      return cartId
    }

    const startPayuCheckout = async (cartId: string, data?: Record<string, unknown>) => {
      const pc = await api.post("/store/payment-collections", { cart_id: cartId }, sh())
      const pcId = pc.data.payment_collection.id
      const res = await api.post(
        `/store/payment-collections/${pcId}/payment-sessions`,
        { provider_id: "pp_payu_payu", ...(data ? { data } : {}) },
        sh()
      )
      return res.data.payment_collection.payment_sessions.find((s: any) => s.provider_id === "pp_payu_payu")
    }

    const P_KEY = "partner_own_key"
    const P_SALT = "partner_own_salt"

    /** Turn the buyer's session into a partner-account one, as the payment-sessions route would have. */
    const asPartnerSession = async (session: any) => {
      const container = getContainer()
      await (container.resolve("partner_payment_config") as any).createPartnerPaymentConfigs({
        partner_id: "partner_it_1",
        provider_id: "pp_payu_payu",
        is_active: true,
        credentials: { merchant_key: P_KEY, merchant_salt_sealed: sealSecret(P_SALT), mode: "test" },
      })
      const paymentModule: any = container.resolve(Modules.PAYMENT)
      await paymentModule.updatePaymentSession({
        id: session.id,
        currency_code: session.currency_code,
        amount: session.amount,
        data: {
          ...session.data,
          key: P_KEY,
          partner_merchant_key: P_KEY,
          partner_merchant_salt_sealed: sealSecret(P_SALT),
          partner_mode: "test",
        },
      })
    }

    const signedPayload = (session: any, salt: string) => {
      const d: Record<string, string> = {
        key: P_KEY,
        status: "success",
        txnid: session.data.txnid,
        amount: String(session.data.amount),
        productinfo: String(session.data.productinfo),
        firstname: String(session.data.firstname),
        email: String(session.data.email),
        udf1: session.id,
        mihpayid: `mih_${session.data.txnid}`,
      }
      d.hash = crypto
        .createHash("sha512")
        .update(
          `${salt}|${d.status}||||||||||${d.udf1}|${d.email}|${d.firstname}|${d.productinfo}|${d.amount}|${d.txnid}|${d.key}`
        )
        .digest("hex")
      return new URLSearchParams(d).toString()
    }

    const postWebhook = (body: string) =>
      api.post("/webhooks/payu/partner", body, {
        headers: { "content-type": "application/x-www-form-urlencoded" },
      })

    const cartState = async (cartId: string) => {
      const { data } = await (getContainer().resolve("query") as any).graph({
        entity: "cart",
        fields: ["id", "completed_at"],
        filters: { id: cartId },
      })
      return data[0]
    }

    it("the partner webhook places the order once, and PayU's second webhook changes nothing", async () => {
      const cartId = await buildCart()
      const session = await startPayuCheckout(cartId)
      await asPartnerSession(session)
      PAID.add(session.data.txnid)

      const first = await postWebhook(signedPayload(session, P_SALT))
      expect(first.data).toMatchObject({ received: true, completed: true, reason: "completed" })
      expect(typeof first.data.order_id).toBe("string")

      const second = await postWebhook(signedPayload(session, P_SALT))
      expect(second.data).toMatchObject({ completed: true, already_completed: true, order_id: first.data.order_id })
      expect((await cartState(cartId)).completed_at).toBeTruthy()
    })

    it("the partner webhook refuses a payload signed with another salt, and places nothing", async () => {
      const cartId = await buildCart()
      const session = await startPayuCheckout(cartId)
      await asPartnerSession(session)
      PAID.add(session.data.txnid)

      const res = await postWebhook(signedPayload(session, "it_payu_salt"))
      expect(res.data).toMatchObject({ completed: false, reason: "bad_hash" })
      expect((await cartState(cartId)).completed_at).toBeFalsy()
    })

    it("the partner webhook places nothing PayU has not verified as paid", async () => {
      const cartId = await buildCart()
      const session = await startPayuCheckout(cartId)
      await asPartnerSession(session)
      // not in PAID

      const res = await postWebhook(signedPayload(session, P_SALT))
      expect(res.data).toMatchObject({ completed: false, reason: "not_verified" })
      expect((await cartState(cartId)).completed_at).toBeFalsy()
    })

    it("the reconcile job places a paid partner-account order nobody confirmed, and leaves an unpaid one", async () => {
      const container = getContainer()
      const pg: any = container.resolve("__pg_connection__")

      const paidCart = await buildCart()
      const paidSession = await startPayuCheckout(paidCart)
      await asPartnerSession(paidSession)
      PAID.add(paidSession.data.txnid)

      const unpaidCart = await buildCart()
      const unpaidSession = await startPayuCheckout(unpaidCart)

      const freshCart = await buildCart()
      const freshSession = await startPayuCheckout(freshCart)
      PAID.add(freshSession.data.txnid) // paid, but only 2 minutes old: the buyer may still be coming back

      await pg.raw(`update payment_session set created_at = now() - interval '30 minutes' where id in (?, ?)`, [
        paidSession.id,
        unpaidSession.id,
      ])
      await pg.raw(`update payment_session set created_at = now() - interval '2 minutes' where id = ?`, [
        freshSession.id,
      ])

      await reconcilePendingPayuPayments(container)

      expect((await cartState(paidCart)).completed_at).toBeTruthy()
      expect((await cartState(unpaidCart)).completed_at).toBeFalsy()
      expect((await cartState(freshCart)).completed_at).toBeFalsy()

      // A second run finds nothing left to do for the placed cart.
      await reconcilePendingPayuPayments(container)
      expect((await cartState(paidCart)).completed_at).toBeTruthy()
    })
  })
})
