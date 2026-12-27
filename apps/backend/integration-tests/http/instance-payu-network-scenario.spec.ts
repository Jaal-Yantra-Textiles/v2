/**
 * #343 #3062 #3090 — a DEDICATED store and JYT, through the real routes, in
 * one process that plays both sides (same set-up as instance-maker-scenario):
 *
 *   1. PayU THROUGH JYT: the store starts a payment on JYT's PayU account
 *      over the signed link; PayU's own answer (stubbed) decides whether it
 *      is paid; refunds stay inside what was captured; the money then waits
 *      7 days and is paid on to the seller less JYT's 2% gateway fee.
 *   2. The JYT NETWORK switches the seller sets on their own store
 *      (`/partners/jyt-network`): share products, report JYT-brought sales.
 *      JYT shows a store's products and sends it buyers only while it is
 *      reporting and has been heard from in 3 days.
 *
 * Fees, the payout batch, "never twice", the staff mark and COD are covered
 * in instance-maker-scenario; this file covers what that one does not.
 * PayU itself is a stand-in: no real PayU call is made.
 */
import { generateKeyPairSync } from "node:crypto"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { __resetLinkJtis, linkRequest } from "../../src/lib/jyt-link"
import { sendNetworkStatus } from "../../src/lib/jyt-network"
import { reportOrderReferral } from "../../src/lib/jyt-order-referral"
import { JYT_LINK_MODULE } from "../../src/modules/jyt_link"
import { JYT_NETWORK_MODULE } from "../../src/modules/jyt_network"

const mockVerify = jest.fn()
const mockRefund = jest.fn()
jest.mock("../../src/api/store/payu/lib/verify-payment", () => ({
  ...jest.requireActual("../../src/api/store/payu/lib/verify-payment"),
  verifyPayuTransaction: (...args: unknown[]) => mockVerify(...args),
}))
jest.mock("../../src/lib/payments/payu-refund", () => ({
  ...jest.requireActual("../../src/lib/payments/payu-refund"),
  refundPayuPayment: (...args: unknown[]) => mockRefund(...args),
}))

jest.setTimeout(240 * 1000)

const ENV_KEYS = [
  "JYT_INSTANCE_PROFILE",
  "JYT_DEDICATED_INSTANCES",
  "JYT_LINK_PRIVATE_KEY",
  "JYT_INSTANCE_AUDIENCE",
  "JYT_LINK_PARTNER_ID",
  "JYT_LINK_URL",
  "JYT_LINK_STOREFRONT_URL",
  "PAYU_MERCHANT_KEY",
  "PAYU_MERCHANT_SALT",
  "PAYU_MODE",
] as const
const SAVED = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))
const AUDIENCE = "seller-instance.test"
const SHOP = "shop.seller.test"

setupSharedTestSuite(() => {
  describe("a dedicated store and JYT: PayU through JYT and the JYT network switches", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()
    const attempt = async (p: Promise<any>) => {
      try {
        const r = await p
        return { status: r.status as number, data: r.data }
      } catch (e: any) {
        return { status: e.response?.status as number, data: e.response?.data }
      }
    }
    /** A link call from the store's side; failures come back as a status, not a throw. */
    const link = async (path: string, body?: unknown) => {
      try {
        return { status: 200, data: await linkRequest<any>(path, body === undefined ? {} : { body }) }
      } catch (e: any) {
        return { status: Number(e?.status) || 0, data: e?.data ?? { message: e?.message } }
      }
    }

    let seller: QuoteFixture
    let sellerHeaders: { headers: Record<string, string> }
    let storeHeaders: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let jytUrl: string

    const linkUp = () => {
      process.env.JYT_LINK_URL = jytUrl
    }
    const linkDown = () => {
      process.env.JYT_LINK_URL = "http://127.0.0.1:9"
    }
    /**
     * As JYT's own server: no link key. (The store-side calls run on the full
     * profile in this file, like instance-maker-scenario: in store profile
     * JYT's `/link/*` routes do not exist, and here both sides share a process.)
     */
    const asJyt = async <T>(run: () => Promise<T>): Promise<T> => {
      const key = process.env.JYT_LINK_PRIVATE_KEY
      delete process.env.JYT_LINK_PRIVATE_KEY
      try {
        return await run()
      } finally {
        process.env.JYT_LINK_PRIVATE_KEY = key
      }
    }

    beforeAll(async () => {
      jytUrl = String((api() as any).defaults?.baseURL || "").replace(/\/+$/, "")
      expect(jytUrl).toMatch(/^http/)
      seller = await setupQuoteFixture(api(), container)
      sellerHeaders = { headers: seller.headers }
      storeHeaders = { headers: { "x-publishable-api-key": seller.publishableKey } }
      await createAdminUser(container())
      admin = await getAuthHeaders(api())

      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
      delete process.env.JYT_INSTANCE_PROFILE
      process.env.JYT_LINK_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString()
      process.env.JYT_INSTANCE_AUDIENCE = AUDIENCE
      process.env.JYT_LINK_PARTNER_ID = seller.partnerId
      process.env.JYT_LINK_STOREFRONT_URL = `https://${SHOP}`
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        {
          partner_id: seller.partnerId,
          audience: AUDIENCE,
          api_url: `https://${AUDIENCE}`,
          storefront_hosts: [SHOP],
          instance_public_key: publicKey.export({ type: "spki", format: "pem" }).toString(),
        },
      ])
      // JYT's own PayU account (values are stand-ins; PayU is mocked).
      process.env.PAYU_MERCHANT_KEY = "jyt_test_key"
      process.env.PAYU_MERCHANT_SALT = "jyt_test_salt"
      process.env.PAYU_MODE = "test"
      linkUp()
      __resetLinkJtis()
    })
    afterAll(() => {
      for (const k of ENV_KEYS) {
        if (SAVED[k] === undefined) delete process.env[k]
        else process.env[k] = SAVED[k]
      }
    })
    beforeEach(() => {
      linkUp()
      delete process.env.JYT_INSTANCE_PROFILE
      mockVerify.mockReset()
      mockRefund.mockReset()
    })

    it("PayU through JYT: started on JYT's account, PayU's answer decides, refunds stay inside the capture, then 7 days and paid on less 2%", async () => {
      const svc: any = container().resolve(JYT_LINK_MODULE)
      const session = (over: Record<string, unknown> = {}) =>
        link("/link/payu/session", {
          amount: 2500,
          currency_code: "inr",
          reference: "payses_buyer_1",
          firstname: "Asha",
          email: "asha@buyer.test",
          surl: `https://${AUDIENCE}/hooks/payu/success`,
          furl: `https://${AUDIENCE}/hooks/payu/failure`,
          ...over,
        })

      // Refused before anything is written: another currency, or a return
      // address that is not this store (PayU's form would be an open redirect).
      expect((await session({ currency_code: "usd" })).status).toBe(400)
      expect((await session({ surl: "https://evil.example/steal" })).status).toBe(400)
      expect(await svc.listLinkPayments({ partner_id: seller.partnerId })).toHaveLength(0)

      const started = await session()
      expect(started.status).toBe(200)
      expect(started.data).toMatchObject({ merchant: "jyt", key: "jyt_test_key", amount: "2500.00" })
      expect(started.data.hash).toMatch(/^[a-f0-9]{128}$/)
      const txnid = started.data.txnid as string
      const row = async (t = txnid) => (await svc.listLinkPayments({ txnid: t }))[0]
      expect(await row()).toMatchObject({ partner_id: seller.partnerId, merchant: "jyt", status: "pending", reference: "payses_buyer_1" })

      // PayU has not settled it yet: still pending, never "paid" on our word.
      mockVerify.mockResolvedValue({ paid: false, status: "pending", amount: null, raw: {} })
      const notYet = await link("/link/payu/verify", { txnid })
      expect(notYet.data).toMatchObject({ paid: false, status: "pending", latest: true })
      expect((await row()).status).toBe("pending")
      // JYT asked PayU with JYT's own key, for the full amount.
      expect(mockVerify.mock.calls[0][0]).toMatchObject({ key: "jyt_test_key", txnid, minAmount: 2500 })

      // PayU says paid.
      mockVerify.mockResolvedValue({ paid: true, status: "success", amount: 2500, raw: { mihpayid: "mih_2500" } })
      const paid = await link("/link/payu/verify", { txnid })
      expect(paid.data).toMatchObject({ paid: true, status: "captured", mihpayid: "mih_2500" })
      expect(await row()).toMatchObject({ status: "captured", mihpayid: "mih_2500" })
      expect(Number((await row()).verified_amount)).toBe(2500)
      // A later "failure" from PayU never takes a capture back.
      mockVerify.mockResolvedValue({ paid: false, status: "failure", amount: null, raw: {} })
      await link("/link/payu/verify", { txnid })
      expect((await row()).status).toBe("captured")

      // A txnid JYT never issued, or a made-up one: not found, nothing asked of PayU.
      mockVerify.mockClear()
      expect((await link("/link/payu/verify", { txnid: "made_up_txn" })).status).toBe(404)
      expect(mockVerify).not.toHaveBeenCalled()

      // Refunds: never more than is left of the capture.
      mockRefund.mockResolvedValue({ accepted: true, request_id: "rf_1", error_code: null, message: "queued", check_tomorrow: false, token: "tok_1" })
      expect((await link("/link/payu/refund", { txnid, amount: 3000 })).status).toBe(400)
      expect(mockRefund).not.toHaveBeenCalled()
      const refunded = await link("/link/payu/refund", { txnid, amount: 1000 })
      expect(refunded.data).toMatchObject({ accepted: true, request_id: "rf_1" })
      expect(mockRefund.mock.calls[0][1]).toEqual({ mihpayid: "mih_2500", amount: 1000 })
      expect((await link("/link/payu/refund", { txnid, amount: 1600 })).status).toBe(400)
      expect((await row()).refunds).toHaveLength(1)

      // A cart change starts a new txnid for the same session: the old one is no longer "latest".
      mockVerify.mockResolvedValue({ paid: false, status: "pending", amount: null, raw: {} })
      const again = await session({ amount: 2700 })
      expect((await link("/link/payu/verify", { txnid })).data.latest).toBe(false)
      expect((await link("/link/payu/verify", { txnid: again.data.txnid })).data.latest).toBe(true)

      // What the seller is owed: paid 2500 − refunded 1000 − 2% of 2500 (50) = 1450.
      const owed = async () =>
        ((await api().get(`/admin/partners/${seller.partnerId}/link-payments`, admin)).data.payments as any[]).find(
          (p) => p.txnid === txnid
        )
      // Inside the 7-day refund window: on hold.
      expect(await owed()).toMatchObject({ status: "hold", paid: 2500, gateway_fee: 50, commission: 0, owed: 1450 })
      // 8 days on: payable, and paid on once.
      await svc.updateLinkPayments({ id: (await row()).id, verified_at: new Date(Date.now() - 8 * 86_400_000) })
      expect(await owed()).toMatchObject({ status: "payable", owed: 1450 })
      const payout = await attempt(
        api().post(`/admin/partners/${seller.partnerId}/link-payments/payout`, { txnids: [txnid], reference: "UTR-PAYU-1" }, admin)
      )
      expect(payout.status).toBe(201)
      expect(payout.data.payout).toMatchObject({ amount: 1450, payments: [{ txnid, amount: 1450, gateway_fee: 50 }] })
      expect(Number((await row()).seller_paid_amount)).toBe(1450)
    })

    it("the JYT network switches: the seller shares products and reports sales; JYT shows them only while the store reports and is heard from", async () => {
      const jyt: any = container().resolve(JYT_LINK_MODULE)
      const network: any = container().resolve(JYT_NETWORK_MODULE)
      const settings = () => attempt(api().get("/partners/jyt-network", sellerHeaders))
      const set = (body: Record<string, boolean>) => attempt(api().post("/partners/jyt-network", body, sellerHeaders))
      const account = async () => (await jyt.listLinkAccounts({ partner_id: seller.partnerId }))[0]
      const listings = async () => jyt.listLinkListings({ partner_id: seller.partnerId })
      const shown = async () =>
        (await attempt(api().get(`/store/partner-listings?partner_id=${seller.partnerId}`, storeHeaders))).data

      // Not on JYT's own server.
      expect((await asJyt(() => attempt(api().get("/partners/jyt-network", sellerHeaders)))).status).toBe(404)
      // A new store: sharing off, reporting on, and JYT has heard nothing.
      expect((await settings()).data.jyt_network).toMatchObject({ linked: true, share_products: false, report_sales: true })
      expect(await listings()).toHaveLength(0)
      expect((await shown()).listings).toEqual([])
      // Needs a signed-in seller.
      expect((await attempt(api().get("/partners/jyt-network"))).status).toBe(401)

      // The seller allows sharing: JYT hears the switches and gets the products straight away.
      const on = await set({ share_products: true })
      expect(on.status).toBe(200)
      expect(on.data.jyt_network).toMatchObject({ share_products: true, report_sales: true, last_error: null })
      expect(on.data.jyt_network.shared_count).toBeGreaterThan(0)
      expect(await account()).toMatchObject({ network_share_products: true, network_report_sales: true })
      const rows = await listings()
      expect(rows.length).toBe(on.data.jyt_network.shared_count)
      expect(rows.map((r: any) => r.product_ref)).toContain(seller.productId)
      for (const r of rows) expect(r.url.startsWith(`https://${SHOP}/products/`)).toBe(true)

      // JYT's page shows them, each link carrying JYT's code for this seller and place.
      const page = await shown()
      expect(page.count).toBe(rows.length)
      expect(page.listings[0].url.startsWith(`https://${SHOP}/products/`)).toBe(true)
      expect(page.listings[0].url).toMatch(/\?ref=jyt-[a-z2-9]{10}$/)
      // The code is the seller's own, made for this place (read the row back).
      const refs: any[] = await jyt.listLinkReferrals({ partner_id: seller.partnerId })
      const code = page.listings[0].url.split("ref=")[1]
      expect(refs.find((r) => r.code === code)).toMatchObject({ created_by: "system:auto", metadata: { place: "cicilabel-showcase" } })

      // A store cannot point JYT's pages at another site: that product is skipped, the rest kept.
      const sneaky = await link("/link/listings", {
        products: [
          { product_ref: "prod_sneaky", handle: "sneaky", title: "Sneaky", url: "https://evil.example/products/sneaky" },
          { product_ref: seller.productId, handle: "kept", title: "Kept", url: `https://${SHOP}/products/kept` },
        ],
      })
      expect(sneaky.data).toMatchObject({ shared: 1, skipped: 1 })
      expect((await listings()).map((r: any) => r.product_ref)).toEqual([seller.productId])

      // The seller switches reporting OFF: JYT shows nothing and the store reports no sale.
      const off = await set({ report_sales: false })
      expect(off.data.jyt_network.report_sales).toBe(false)
      expect(await account()).toMatchObject({ network_report_sales: false })
      expect((await shown()).listings).toEqual([])
      const report = jest.fn(async () => ({ jyt_brought: true, marked: [] }))
      const order = { id: "order_x", metadata: { ref: page.listings[0].url.split("ref=")[1] }, payment_collections: [] }
      expect(await reportOrderReferral(container(), order, report as any)).toBeNull()
      expect(report).not.toHaveBeenCalled()

      // Reporting back on: shown again. A store JYT has not heard from in 3 days: hidden.
      await set({ report_sales: true })
      expect((await shown()).count).toBe(1)
      await jyt.updateLinkAccounts({ id: (await account()).id, network_reported_at: new Date(Date.now() - 4 * 86_400_000) })
      expect((await shown()).listings).toEqual([])

      // JYT unreachable while the seller changes a switch: kept for the seller to see, sent later.
      linkDown()
      const offline = await set({ share_products: true })
      expect(offline.status).toBe(200)
      expect(offline.data.jyt_network.last_error).toBeTruthy()
      linkUp()
      expect(await sendNetworkStatus(container(), { force: true })).toMatchObject({ sent: true })
      const [row] = await network.listJytNetworkSettings({})
      expect(row.last_error).toBeNull()
      expect((await shown()).count).toBe(1)

      // Sharing OFF: the store withdraws every product from JYT.
      const unshare = await set({ share_products: false })
      expect(unshare.data.jyt_network).toMatchObject({ share_products: false, shared_count: null })
      expect(await listings()).toHaveLength(0)
      expect((await shown()).listings).toEqual([])
      expect(await account()).toMatchObject({ network_share_products: false })
    })

    // 🔴 Known gap (#3090): a JYT-brought sale paid with the store's OWN PayU or
    // Stripe keys leaves no record on JYT — the claim only marks payments that
    // went through JYT's PayU — so its 15% commission is never counted.
    it.todo("a JYT-brought sale paid with the store's own keys is recorded on JYT with its amount, and owes the commission")
  })
})
