import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { WEBSITE_MODULE } from "../../src/modules/website"
import type { QuoteFixture } from "./setup-quote-fixture"

/**
 * A buyer on a partner's shop sending a buying request and paying its deposit
 * (#2984). PayU and the exchange rate are faked at `fetch`; Stripe is
 * `stripe-stub`. Everything else is the real server.
 *
 * Call `depositEnv()` at the top level of a spec: providers are registered
 * from env at boot.
 */
const ENV: Record<string, string> = {
  STRIPE_API_KEY: "sk_test_buyreq_stub",
  STRIPE_WEBHOOK_SECRET: "whsec_buyreq_stub",
  STRIPE_PUBLISHABLE_KEY: "pk_test_buyreq_stub",
  PAYU_MERCHANT_KEY: "it_payu_key",
  PAYU_MERCHANT_SALT: "it_payu_salt",
  PAYU_MODE: "test",
  ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("base64"),
}

/** `status` is what PayU says about it now, `null` when it does not list it. */
export type PayuRefundCall = { mihpayid: string; amount: string; key: string; token: string; status: string | null }

export function depositEnv() {
  const saved = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]))
  Object.assign(process.env, ENV)
  const realFetch = global.fetch
  /** What PayU says it was paid: txnid → amount and its own `udf1`. */
  const paid = new Map<string, { amount: number; udf1: string }>()
  /**
   * `refundStatus` is where PayU says a new refund stands at once. In life that
   * is "queued" for hours; most specs are not about that, so it is "success".
   * `answerLost`: PayU takes the refund and the answer never arrives.
   */
  const state = { refunds: [] as PayuRefundCall[], refundsFail: false, refundStatus: "success" as string | null, answerLost: false, rate: 0.018 as number | null }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

  return {
    state,
    paid,
    install() {
      global.fetch = (async (url: any, init?: any) => {
        const u = String(url)
        if (u.includes("api.frankfurter.app")) {
          const to = new URL(u).searchParams.get("to") as string
          return state.rate === null ? json({}, 503) : json({ base: "INR", date: "2026-01-01", rates: { [to]: state.rate } })
        }
        if (!u.includes("payu.in/merchant/postservice")) return realFetch(url, init)
        const form = new URLSearchParams(String(init?.body ?? ""))
        if (form.get("command") === "cancel_refund_transaction") {
          if (state.refundsFail) return json({ status: 0, msg: "Refund not possible right now", error_code: 105 })
          const token = form.get("var2")!
          if (state.refunds.some((r) => r.token === token)) return json({ status: 0, msg: "Token already used", error_code: 106 })
          state.refunds.push({ mihpayid: form.get("var1")!, amount: form.get("var3")!, key: form.get("key")!, token, status: state.refundStatus })
          if (state.answerLost) throw new Error("socket hang up")
          return json({ status: 1, msg: "Refund Request Queued", error_code: 102, request_id: `rq_${state.refunds.length}` })
        }
        if (form.get("command") === "check_action_status") {
          const id = form.get("var1")!
          const rows = state.refunds.filter((x) => x.mihpayid === id && x.status !== null)
          const actions = rows.map((x, i) => [`rq_${i}`, { action: "refund", request_id: `rq_${i}`, token: x.token, amt: x.amount, status: x.status }])
          return json({ status: 1, transaction_details: { [id]: Object.fromEntries(actions) } })
        }
        const txn = form.get("var1") || ""
        const hit = paid.get(txn)
        return json(
          hit
            ? { status: 1, transaction_details: { [txn]: { status: "success", mihpayid: `mih_${txn}`, amt: String(hit.amount), udf1: hit.udf1 } } }
            : { status: 0, transaction_details: {} }
        )
      }) as any
    },
    restore() {
      global.fetch = realFetch
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    },
  }
}

export type DepositEnv = ReturnType<typeof depositEnv>

export const answer = async (p: Promise<any>): Promise<{ status: number; data: any; headers?: any }> => {
  try {
    const r = await p
    return { status: r.status, data: r.data, headers: r.headers }
  } catch (e: any) {
    return { status: e.response?.status ?? -1, data: e.response?.data, headers: e.response?.headers }
  }
}

/** 5% of the usual request (25 at the tier price, 4 of the other) is far over the limit. */
export const FULL_DEPOSIT = 5000

export function requestBody(shop: QuoteFixture, over: Record<string, any> = {}) {
  return {
    lines: [
      { variant_id: shop.variantA.id, quantity: 25, note: "Two shades if you can" },
      { variant_id: shop.variantB.id, quantity: 4 },
    ],
    message: "For a hotel shop, delivery before March.",
    name: "Asha Verma",
    email: `Asha-${shop.unique}@Buyer.Test`,
    phone: "+91 90000 00000",
    company: "Verma Interiors",
    tax_id: "TAX-0001",
    address: { address_1: "12 Test Road", city: "Mumbai", province: "MH", postal_code: "400001", country_code: "in" },
    country_code: "in",
    ...over,
  }
}

/** The shop's own website, as provisioning makes one. Without it no private price is taken. */
export async function giveWebsite(getContainer: () => any, shop: QuoteFixture) {
  const container = getContainer()
  const website = await container.resolve(WEBSITE_MODULE).createWebsites({ domain: `${shop.unique}.shop.test`.toLowerCase(), name: "Test shop" })
  await container.resolve("partner").updatePartners({ id: shop.partnerId, website_id: website.id })
  return website.id as string
}

/** JYT opens the shop, its partner switches it on, both providers in the shop's region. */
export async function openShop(api: any, adminHeaders: any, shop: QuoteFixture) {
  await api.post(
    `/admin/regions/${shop.regionId}`,
    { payment_providers: ["pp_payu_payu", "pp_stripe_stripe", "pp_system_default"] },
    { headers: adminHeaders }
  )
  await api.post(
    `/admin/partners/${shop.partnerId}/b2b-request-settings`,
    { store_id: shop.storeId, allowed: true },
    { headers: adminHeaders }
  )
  await api.post(
    "/partners/b2b-request-settings",
    { store_id: shop.storeId, receives_b2b_requests: true },
    { headers: shop.headers }
  )
}

let sends = 1

export function buyer(api: any, getContainer: () => any, env: DepositEnv, shop: QuoteFixture) {
  const store = { headers: { "x-publishable-api-key": shop.publishableKey } }
  const service = (): any => getContainer().resolve(PARTNER_QUOTE_MODULE)
  const depositOf = async (id: string) => (await service().listPartnerQuoteEnquiryDeposits({ enquiry_id: id }))[0]
  const enquiryOf = async (id: string) =>
    (await service().listPartnerQuoteEnquiries({ id }, { relations: ["suppliers", "lines"] }))[0]
  const collectionIdOf = (payUrl: string) => payUrl.split("/").pop() as string

  /** The newest payment session of one provider on a collection. */
  const sessionOf = async (collectionId: string, provider: string) => {
    const { data } = await getContainer()
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({ entity: "payment_collection", fields: ["id", "payment_sessions.*"], filters: { id: collectionId } })
    return (data[0].payment_sessions as any[])
      .filter((s) => s.provider_id === provider)
      .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))[0]
  }

  return {
    store,
    depositOf,
    enquiryOf,
    collectionIdOf,
    sessionOf,
    /** What the page shows before sending. */
    deposit: (over: Record<string, any> = {}) => {
      const { lines, country_code } = requestBody(shop, over)
      return answer(api.post("/store/b2b/buying-requests/deposit", { lines, country_code }, store))
    },
    /** As the page does it: ask for the deposit, then send with that amount. */
    async send(over: Record<string, any> = {}) {
      const shown = "shown_deposit" in over ? null : (await this.deposit(over)).data?.deposit?.amount
      return answer(
        api.post("/store/b2b/buying-requests", requestBody(shop, shown ? { shown_deposit: shown, ...over } : over), {
          // A visitor of its own each time: the limit per address is not under test.
          headers: { ...store.headers, "x-forwarded-for": `10.9.${sends >> 8}.${sends++ & 255}` },
        })
      )
    },
    status: (token: string, headers = store) => answer(api.get(`/store/b2b/buying-requests/${token}`, headers)),
    /** Presses "Pay with PayU" on the hosted page and pays there. */
    async payuPays(collectionId: string, amount?: number) {
      await api.post(`/stripe/pay/collection/${collectionId}/payu`, {}, { maxRedirects: 0 })
      const session = await sessionOf(collectionId, "pp_payu_payu")
      env.paid.set(session.data.txnid, { amount: amount ?? Number(session.data.amount), udf1: session.id })
      return session
    },
    payuHook: (session: any) =>
      answer(
        api.post("/webhooks/payu/link", {
          status: "success",
          udf1: session.id,
          txnid: session.data.txnid,
          mihpayid: `mih_${session.data.txnid}`,
        })
      ),
    /** Sent and paid, the ordinary way. */
    async sendPaid(over: Record<string, any> = {}) {
      const sent = await this.send(over)
      if (sent.status !== 201) throw new Error(`send failed: ${JSON.stringify(sent.data)}`)
      const id = sent.data.request.id as string
      const collectionId = collectionIdOf(sent.data.request.pay_url)
      const session = await this.payuPays(collectionId)
      await this.payuHook(session)
      return { id, token: sent.data.token as string, collectionId, session }
    },
    /** Payment events run after the answer. */
    async until<T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> {
      let v = await read()
      for (let i = 0; i < 60 && !ok(v); i++) {
        await new Promise((r) => setTimeout(r, 250))
        v = await read()
      }
      return v
    },
    notes: async (match: (n: any) => boolean): Promise<any[]> =>
      (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({}, { take: 1000 })).filter(match),
  }
}
