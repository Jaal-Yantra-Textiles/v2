/**
 * Settings → Providers, the Payments row, over the real routes: each way a
 * buyer can pay with its owner, held against what checkout itself offers
 * (`/store/payment-providers`) and whose PayU account it would use.
 * The providers are rows switched on in a region; nothing is charged.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { dedicatedWorld, resetDedicatedEnv, startNet, type Net } from "../helpers/dedicated-server-world"
import { __resetLinkJtis, linkRequest } from "../../src/lib/jyt-link"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { resolvePartnerPayuCredentials } from "../../src/modules/payu-payment/lib/resolve-partner-creds"
import { resolvePartnerConnect } from "../../src/modules/stripe-connect-payment/lib/resolve-connect"

jest.setTimeout(240 * 1000)

const ENV = {
  STRIPE_API_KEY: "sk_live_inventedjyt", PAYU_MERCHANT_KEY: "invented_jyt_key", PAYU_MERCHANT_SALT: "invented_jyt_salt", PAYU_MODE: "live",
}
const SECRETS = /invented|merchant_key|salt|sk_|encrypted/

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const saved: Record<string, string | undefined> = {}
  let net: Net
  let w: Awaited<ReturnType<typeof dedicatedWorld>>

  beforeEach(async () => {
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k]
      process.env[k] = v
    }
    net = await startNet()
    w = await dedicatedWorld(api, getContainer(), net)
  })
  afterEach(async () => {
    for (const k of Object.keys(ENV)) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
    resetDedicatedEnv()
    await net.close()
  })

  type Who = { id: string; headers: any }
  /** A shop of theirs whose region has exactly these switched on. */
  const shop = async (who: Who, providers: string[]) => {
    const tail = Math.random().toString(36).slice(2, 7)
    const res = await api.post("/partners/stores", {
      store: { name: `Shop ${tail}`, supported_currencies: [{ currency_code: "inr", is_default: true }] },
      sales_channel: { name: `Channel ${tail}`, description: "x" },
      region: { name: `Region ${tail}`, currency_code: "inr", countries: ["in"] },
      location: { name: "Workshop", address: { address_1: "1 Test Lane", city: "Testpur", postal_code: "560001", country_code: "IN" } },
    }, who.headers)
    const region_id = res.data.region.id as string
    const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "region", filters: { id: region_id }, fields: ["payment_providers.id"] })
    const row = (id: string) => ({ [Modules.REGION]: { region_id }, [Modules.PAYMENT]: { payment_provider_id: id } })
    for (const p of data[0].payment_providers ?? []) await link.dismiss(row(p.id))
    for (const id of providers) {
      await pg.raw("insert into payment_provider (id, is_enabled) values (?, true) on conflict (id) do update set is_enabled = true, deleted_at = null", [id])
      await link.create(row(id))
    }
    return { region_id, channel: res.data.sales_channel.id as string }
  }
  const payments = async (who: Who) => {
    const { data } = await api.get("/partners/providers", who.headers)
    const row = data.categories.find((c: any) => c.category === "payment")
    expect(JSON.stringify(row)).not.toMatch(SECRETS)
    return row
  }
  const lines = async (who: Who) => (await payments(who)).methods.map((m: any) => [m.name, m.owner, m.mode, m.reason].join("/"))
  const payu = (who: Who, mode: string) =>
    api.post("/partners/payment-config", { provider_id: "pp_payu_payu", credentials: { merchant_key: `invented_${mode}`, merchant_salt: "invented_salt", mode } }, who.headers)

  describe("the Payments row says who owns each way to pay", () => {
    it("shared shop: JYT's both, then own PayU beside JYT's Stripe, and checkout picks the same account", async () => {
      const s = await shop(w.shared, ["pp_payu_payu", "pp_stripe_stripe"])
      expect(await lines(w.shared)).toEqual(["PayU/jyt/live/", "Stripe/jyt/live/"])
      expect(await resolvePartnerPayuCredentials(getContainer(), s.channel)).toBeNull()

      await payu(w.shared, "test")
      expect(await lines(w.shared)).toEqual(["PayU/own/test/test", "Stripe/jyt/live/"])
      // Even in test mode it is their account that checkout uses.
      expect(await resolvePartnerPayuCredentials(getContainer(), s.channel)).toMatchObject({ partner_id: w.shared.id, mode: "test" })

      await payu(w.shared, "live")
      expect(await payments(w.shared)).toMatchObject({ status: "own", mode: "own" })
      expect(await lines(w.shared)).toEqual(["PayU/own/live/", "Stripe/jyt/live/"])
    })

    /** What a buyer in that shop is offered, asked with the shop's own key. */
    const offered = async (...shops: { region_id: string; channel: string }[]) => {
      const key: any = await getContainer().resolve(Modules.API_KEY).createApiKeys({ title: "t", type: "publishable", created_by: "t" } as any)
      for (const s of shops) {
        await getContainer().resolve(ContainerRegistrationKeys.LINK).create({ [Modules.API_KEY]: { publishable_key_id: key.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: s.channel } })
      }
      const res = await api.get(`/store/payment-providers?region_id=${shops[0].region_id}`, { headers: { "x-publishable-api-key": key.token } })
      return res.data.payment_providers.map((p: any) => p.id)
    }
    const STRIPES = ["pp_stripe_stripe", "pp_stripe-connect_stripe-connect"]
    const connect = (who: Who, over: any = {}) =>
      (getContainer().resolve("partner_payment_config") as any).createPartnerPaymentConfigs({
        partner_id: who.id, provider_id: "pp_stripe_stripe", credentials: {}, connect_account_id: `acct_invented_${who.id}`, connect_charges_enabled: true, ...over,
      })

    it("an unfinished or switched-off Connect account: JYT's Stripe takes the money, as the buyer is offered", async () => {
      const s = await shop(w.shared, STRIPES)
      const configs: any = getContainer().resolve("partner_payment_config")
      const row = await connect(w.shared, { connect_account_id: null, connect_charges_enabled: false })
      expect(await lines(w.shared)).toEqual(["Stripe/jyt/live/"]) // no account id: never started

      await configs.updatePartnerPaymentConfigs({ id: row.id, connect_account_id: "acct_invented" })
      expect(await lines(w.shared)).toEqual(["Stripe/own/live/unfinished", "Stripe/jyt/live/"])
      expect(await offered(s)).toEqual(["pp_stripe_stripe"])

      await configs.updatePartnerPaymentConfigs({ id: row.id, connect_charges_enabled: true })
      expect(await lines(w.shared)).toEqual(["Stripe/own/live/"])
      expect(await offered(s)).toEqual(["pp_stripe-connect_stripe-connect"])

      await configs.updatePartnerPaymentConfigs({ id: row.id, is_active: false })
      expect(await offered(s)).toEqual(["pp_stripe_stripe"])
    })

    it("one region, three partners: each shop's own answer, whatever the link order", async () => {
      const mine = await shop(w.shared, STRIPES)
      const second = { ...(await shop(w.other, STRIPES)), region_id: mine.region_id }
      const plain = { ...(await shop(w.seller, STRIPES)), region_id: mine.region_id }
      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      const at = (id: string) => ({ [PARTNER_MODULE]: { partner_id: id }, [Modules.REGION]: { region_id: mine.region_id } })
      await connect(w.shared)
      const account = async (s: { channel: string }) =>
        (await resolvePartnerConnect(getContainer(), s.channel))?.connect_account_id ?? null

      for (const order of [[w.shared, w.other, w.seller], [w.seller, w.other, w.shared]]) {
        for (const p of order) await link.dismiss(at(p.id)).catch(() => undefined)
        for (const p of order) await link.create(at(p.id))
        expect(await offered(mine)).toEqual(["pp_stripe-connect_stripe-connect"])
        expect(await offered(second)).toEqual(["pp_stripe_stripe"])
        expect(await offered(plain)).toEqual(["pp_stripe_stripe"])
      }
      expect([await account(mine), await account(second), await account(plain)]).toEqual([`acct_invented_${w.shared.id}`, null, null])

      await connect(w.other)
      expect(await offered(second)).toEqual(["pp_stripe-connect_stripe-connect"])
      expect(await account(second)).toBe(`acct_invented_${w.other.id}`)
      expect(await account(mine)).toBe(`acct_invented_${w.shared.id}`)
      // A key opened to two shops, or to none: no one account is right.
      expect(await offered(mine, second)).toEqual(["pp_stripe_stripe"])
    })

    it("another partner's account never shows", async () => {
      await shop(w.shared, ["pp_payu_payu"])
      await payu(w.other, "live")
      expect(await lines(w.shared)).toEqual(["PayU/jyt/live/"])
    })

    it("a dedicated server: own PayU, and never JYT's Stripe on the stand-in key", async () => {
      await shop(w.seller, ["pp_payu_payu", "pp_stripe_stripe"])
      process.env.JYT_INSTANCE_PROFILE = "store"
      process.env.STRIPE_API_KEY = "sk_test_placeholder_tenant_shop"
      expect(await payments(w.seller)).toMatchObject({ status: "not_set_up", methods: [] })
      await payu(w.seller, "test")
      expect(await lines(w.seller)).toEqual(["PayU/own/test/test"])
    })

    it("through the link: JYT says whose account, and silence is said as silence", async () => {
      __resetLinkJtis()
      expect(await linkRequest("/link/payu/account")).toEqual({ ready: true, merchant: "jyt", mode: "live" })
      await shop(w.seller, ["pp_jyt-link-payu_jyt-link-payu"])
      expect(await lines(w.seller)).toEqual(["PayU/jyt/live/"])

      await payu(w.seller, "test")
      expect(await linkRequest("/link/payu/account")).toEqual({ ready: true, merchant: "partner", mode: "test" })

      const url = process.env.JYT_LINK_URL
      process.env.JYT_LINK_URL = "http://127.0.0.1:9"
      expect(await lines(w.seller)).toContain("PayU/jyt//no_answer")
      process.env.JYT_LINK_URL = url
      expect((await api.get("/link/payu/account").catch((e: any) => e.response)).status).toBe(401)
    })
  })
})
