/** A partner with a shop, and a shopper's trip through Google or Facebook in it. */
import { Modules } from "@medusajs/framework/utils"
import { createApiKeysWorkflow, linkSalesChannelsToApiKeyWorkflow } from "@medusajs/medusa/core-flows"

import { SOCIALS_MODULE } from "../../src/modules/socials"
import { FACEBOOK, GOOGLE, type createSocialSim } from "./social-providers-sim"

type Api = any
type Sim = ReturnType<typeof createSocialSim>
let ip = 0

export const status = (e: any) => {
  if (!e?.response) throw e
  return e.response
}

export async function createShop(api: Api, container: any, tag: string) {
  const unique = `${tag}-${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  const login = { email: `${unique}@medusa-test.com`, password: "supersecret" }
  await api.post("/auth/partner/emailpass/register", login)
  const first = await api.post("/auth/partner/emailpass", login)
  const created = await api.post(
    "/partners",
    { name: `Looms ${unique}`, handle: unique, admin: { email: login.email, first_name: "A", last_name: "B" } },
    { headers: { Authorization: `Bearer ${first.data.token}` } }
  )
  const second = await api.post("/auth/partner/emailpass", login)
  const h = { headers: { Authorization: `Bearer ${second.data.token}` } }
  const store = await api.post(
    "/partners/stores",
    {
      store: { name: `Shop ${unique}`, supported_currencies: [{ currency_code: "usd", is_default: true }] },
      sales_channel: { name: `Channel ${unique}`, description: "Default" },
      region: { name: `Region ${unique}`, currency_code: "usd", countries: [tag.endsWith("b") ? "ca" : "us"] },
      location: {
        name: "Workshop",
        address: { address_1: "1 Invented Lane", city: "Dharamshala", province: "HP", postal_code: "176215", country_code: "IN", phone: "9800000000" },
      },
    },
    h
  )
  const channelId = store.data.sales_channel.id as string
  const { result: keys } = await createApiKeysWorkflow(container).run({
    input: { api_keys: [{ type: "publishable", title: unique, created_by: "test" }] },
  })
  await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: keys[0].id, add: [channelId] } })
  return {
    partnerId: created.data.partner.id as string,
    storeId: store.data.store.id as string,
    regionId: store.data.region.id as string,
    channelId,
    key: keys[0].token as string,
    host: `${unique}.cicilabel.com`,
    h,
  }
}
export type Shop = Awaited<ReturnType<typeof createShop>>

/** JYT's own apps, saved the way staff save them under External Platforms. */
export async function addJytApps(container: any, which: ("google" | "facebook")[] = ["google", "facebook"]) {
  const socials: any = container.resolve(SOCIALS_MODULE)
  const encryption: any = container.resolve("encryption")
  for (const provider of which) {
    const keys = provider === "google" ? GOOGLE : FACEBOOK
    await socials.createSocialPlatforms({
      name: `JYT ${provider}`,
      category: "authentication",
      auth_type: "oauth2",
      status: "active",
      api_config: { provider, client_id: keys.client_id, client_secret_encrypted: encryption.encrypt(keys.secret) },
      metadata: { provider },
    })
  }
}

export function shopper(api: Api, sim: Sim) {
  const headers = (shop: Shop, token?: string) => ({
    headers: { "x-publishable-api-key": shop.key, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  })
  const providers = (shop: Shop, host = shop.host) =>
    api.get(`/store/custom/auth/social?host=${encodeURIComponent(host)}`, headers(shop)).then((r: any) => r.data.providers)
  const start = (shop: Shop, provider: string, more: Record<string, unknown> = {}) =>
    api
      .post(
        "/store/custom/auth/social/start",
        { provider, host: shop.host, country_code: "us", return_to: "/us/checkout?step=address", ...more },
        { headers: { ...headers(shop).headers, "x-forwarded-for": `10.77.${Math.floor(++ip / 250)}.${(ip % 250) + 1}` } }
      )
      .catch(status)
  /** The browser arrives at our callback. Redirects are read, not followed. */
  const callback = (params: Record<string, string>) =>
    api
      .get(`/social-sign-in/callback?${new URLSearchParams(params)}`, { maxRedirects: 0, validateStatus: () => true })
      .then((r: any) => ({ status: r.status, body: r.data, to: r.headers.location ? new URL(r.headers.location) : null }))
  const exchange = (shop: Shop, code: string, browser_key: string) =>
    api.post("/store/custom/auth/social/exchange", { code, browser_key }, headers(shop)).catch(status)
  const confirm = (shop: Shop, code: string, browser_key: string, token?: string) =>
    api.post("/store/custom/auth/social/confirm", { code, browser_key }, headers(shop, token)).catch(status)

  /** Up to the shop holding the one-time code. */
  const arrive = async (shop: Shop, provider: "google" | "facebook", person: any) => {
    const s = await start(shop, provider)
    if (s.status !== 200) throw new Error(`start: ${s.status} ${JSON.stringify(s.data)}`)
    const back = await callback(sim.approve(s.data.url, person))
    return { browser_key: s.data.browser_key as string, code: back.to?.searchParams.get("code") ?? "", back, url: s.data.url as string }
  }
  const signIn = async (shop: Shop, provider: "google" | "facebook", person: any) => {
    const a = await arrive(shop, provider, person)
    return { ...(await exchange(shop, a.code, a.browser_key)).data, browser_key: a.browser_key }
  }
  const me = (shop: Shop, token: string, query = "") => api.get(`/store/customers/me${query}`, headers(shop, token)).catch(status)
  const orders = (shop: Shop, token: string) => api.get("/store/orders", headers(shop, token)).catch(status)
  return { headers, providers, start, callback, exchange, confirm, arrive, signIn, me, orders }
}

/** Reads the emailed sign-in codes from what is handed to the notification module. */
export function watchCodes(container: any) {
  const notifications: any = container.resolve(Modules.NOTIFICATION)
  const sent: { to: string; code: string }[] = []
  const original = notifications.createNotifications.bind(notifications)
  const spy = jest.spyOn(notifications, "createNotifications").mockImplementation(async (data: any, ...rest: any[]) => {
    for (const n of Array.isArray(data) ? data : [data]) {
      if (n?.template === "customer-login-code") sent.push({ to: n.to, code: n.data?.code })
    }
    return original(data, ...rest)
  })
  return {
    stop: () => spy.mockRestore(),
    /** The existing emailed-code sign-in, up to its token. */
    async prove(api: any, email: string): Promise<string> {
      const before = sent.length
      const h = { headers: { "x-forwarded-for": `10.78.0.${(++ip % 250) + 1}` } }
      await api.post("/auth/customer/email-otp", { email }, h).catch(status)
      for (let i = 0; i < 80 && !sent.slice(before).some((s) => s.to === email); i++) await new Promise((r) => setTimeout(r, 100))
      const code = [...sent].reverse().find((s) => s.to === email)?.code
      if (!code) throw new Error(`no code reached ${email}`)
      return (await api.post("/auth/customer/email-otp", { email, code }, h)).data.token
    },
  }
}

export async function placeOrder(api: Api, container: any, admin: any, shop: Shop, customerId: string, email: string) {
  const [order] = await (container.resolve(Modules.ORDER) as any).createOrders([
    { currency_code: "usd", email, customer_id: customerId, sales_channel_id: shop.channelId, region_id: shop.regionId, items: [{ title: "Stole", quantity: 1, unit_price: 10 }] },
  ])
  return order.id as string
}
