/**
 * What Settings → Providers says about payments: one entry per way a buyer can
 * pay, and whose account the money goes to.
 *
 * Read from what checkout itself uses, never assumed:
 *  - what is offered: the payment providers switched on in the shop's regions,
 *    after the same Stripe choice `/store/payment-providers` makes;
 *  - whose account: the same rules the payment-session route follows. A complete
 *    PayU account of the partner's own is used even in test mode; an incomplete
 *    one is passed over for JYT's (on a dedicated server: refused).
 *  - a dedicated server holds a made-up Stripe key only so it can start. That
 *    can charge nobody, so Stripe is not listed there.
 *
 * No key, salt or account id is in the answer.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import partnerRegionLink from "../links/partner-region"
import { PARTNER_PAYMENT_CONFIG_MODULE } from "../modules/partner-payment-config"
import { readPayuSalt } from "../modules/partner-payment-config/lib/credentials"
import { BTCPAY_CONFIG_PROVIDER_ID } from "../modules/btcpay-payment/lib/resolve-partner-store"
import { PAYU_CONFIG_PROVIDER_ID } from "../modules/payu-payment/lib/resolve-partner-creds"
import { resolveShippingProvider } from "../modules/shipping-providers/resolver"
import type { ProviderStatus } from "../modules/socials/lib/partner-providers"
import {
  CONNECT_CHECKOUT_PROVIDER_ID,
  CONNECT_CONFIG_PROVIDER_ID,
  dedupeStripeProviders,
} from "../modules/stripe-connect-payment/lib/resolve-connect"
import { courierCodMaxTotal, isCodProvider } from "./cod/courier-cod"
import { isStoreInstance } from "./instance-profile"
import { isLinkConfigured, linkRequest } from "./jyt-link"
import { askLinkCod } from "./jyt-link-courier"
import { isStripeAuProvider } from "./payments/stripe-accounts"

const LINK_PAYU_PREFIX = "pp_jyt-link-payu"
const LINK_TIMEOUT_MS = 4000

type Env = Record<string, string | undefined>
type Mode = "test" | "live" | null

export type PaymentMethod = {
  provider: "payu" | "stripe" | "bitcoin" | "cash"
  name: string
  owner: "own" | "jyt"
  /** A buyer can use it at checkout now. In test mode that takes no real money. */
  ready: boolean
  mode: Mode
  /** Why it is not taking real payments; null when it is. */
  reason: "test" | "unfinished" | "not_at_checkout" | "no_answer" | null
}

export type PaymentFacts = {
  store: boolean
  env: Env
  /** The shop's regions, with the provider ids their buyers are really offered. */
  regions: { currency: string; countries: string[]; providers: string[] }[]
  /** The partner's own active rows of `partner_payment_config`. */
  configs: any[]
  /** Dedicated server: whose PayU account JYT would use. Null: JYT did not answer, or has none. */
  link: { merchant: "partner" | "jyt"; mode: "test" | "live" } | null
  /**
   * Who collects cash: always JYT's Delhivery, on a dedicated server over the
   * link. Null: nobody can, so checkout refuses cash. `reason`: why checkout
   * refuses it for now although JYT is connected.
   */
  courier: { owner: "jyt"; reason?: "no_answer" | "not_at_checkout" } | null
}

export type PaymentSummary = {
  mode: "own" | "default"
  status: ProviderStatus
  methods: PaymentMethod[]
  /** The partner's own ones only: what a portal from before `methods` reads. */
  accounts: Pick<PaymentMethod, "provider" | "name" | "ready" | "mode">[]
}

const NAMES = { payu: "PayU", stripe: "Stripe", bitcoin: "Bitcoin", cash: "Cash on delivery" } as const

const payuMode = (m: unknown): "test" | "live" => (m === "live" ? "live" : "test")

/** PURE: test or live, or null for a key that can charge nobody. */
export function stripeKeyMode(key: string | undefined): "test" | "live" | null {
  const m = /^(?:sk|rk)_(live|test)_\w+$/.exec(String(key ?? "").trim())
  return m && !/placeholder|dummy|changeme/i.test(key!) ? (m[1] as "test" | "live") : null
}

const payuComplete = (credentials: any): boolean => {
  try {
    return Boolean(credentials?.merchant_key && readPayuSalt(credentials))
  } catch {
    return false // sealed with a key this server does not have: checkout can't open it either
  }
}

/** PURE. */
export function summarizePayments(f: PaymentFacts): PaymentSummary {
  const methods: PaymentMethod[] = []
  const add = (
    provider: PaymentMethod["provider"],
    owner: PaymentMethod["owner"],
    mode: Mode,
    reason: PaymentMethod["reason"] = mode === "test" ? "test" : null
  ) => {
    if (methods.some((m) => m.provider === provider && m.owner === owner && m.mode === mode && m.reason === reason)) return
    methods.push({ provider, name: NAMES[provider], owner, ready: reason === null || reason === "test", mode, reason })
  }
  const offered = new Set(f.regions.flatMap((r) => r.providers))
  const has = (prefix: string) => [...offered].some((id) => id.startsWith(prefix))
  const config = (id: string) => f.configs.find((c) => c?.provider_id === id && c?.is_active !== false)

  // PayU.
  const payu = config(PAYU_CONFIG_PROVIDER_ID)
  const payuReady = payuComplete(payu?.credentials)
  const payuOffered = offered.has(PAYU_CONFIG_PROVIDER_ID)
  if (payu) {
    const mode = payuMode(payu.credentials?.mode)
    if (!payuReady) add("payu", "own", mode, "unfinished")
    else if (!payuOffered) add("payu", "own", mode, "not_at_checkout")
    else add("payu", "own", mode)
  }
  if (payuOffered && !payuReady && !f.store && f.env.PAYU_MERCHANT_KEY && f.env.PAYU_MERCHANT_SALT) {
    add("payu", "jyt", payuMode(f.env.PAYU_MODE))
  }
  if (has(LINK_PAYU_PREFIX)) {
    if (f.link) add("payu", f.link.merchant === "partner" ? "own" : "jyt", f.link.mode)
    else add("payu", "jyt", null, "no_answer")
  }

  // Stripe. A row without an account id was never started.
  const connect = config(CONNECT_CONFIG_PROVIDER_ID)
  const stripeMode = stripeKeyMode(f.env.STRIPE_API_KEY)
  const connected = Boolean(connect?.connect_account_id && connect.connect_charges_enabled === true)
  if (connect?.connect_account_id && connect.connect_status !== "disconnected") {
    if (!connected) add("stripe", "own", stripeMode, "unfinished")
    else if (!offered.has(CONNECT_CHECKOUT_PROVIDER_ID) || !stripeMode) add("stripe", "own", stripeMode, "not_at_checkout")
    else add("stripe", "own", stripeMode)
  }
  for (const id of offered) {
    if (!id.startsWith("pp_stripe")) continue
    if (id === CONNECT_CHECKOUT_PROVIDER_ID) {
      if (!connected && stripeMode && f.env.STRIPE_CONNECT_PLATFORM_FALLBACK === "true") add("stripe", "jyt", stripeMode)
      continue
    }
    const mode = isStripeAuProvider(id) ? stripeKeyMode(f.env.STRIPE_AU_KEY) : stripeMode
    if (mode) add("stripe", "jyt", mode)
  }

  // Bitcoin: one BTCPay server, the partner's own store in it or JYT's.
  if (offered.has(BTCPAY_CONFIG_PROVIDER_ID)) {
    const own = String(config(BTCPAY_CONFIG_PROVIDER_ID)?.credentials?.store_id ?? "").trim()
    add("bitcoin", own ? "own" : "jyt", null)
  }

  // Cash, collected by the courier: only in rupees and in India (`decideCourierCod`).
  const cashRegion = f.regions.some(
    (r) => r.currency === "inr" && r.countries.includes("in") && r.providers.some(isCodProvider)
  )
  if (cashRegion && f.courier && courierCodMaxTotal(f.env) !== null) {
    add("cash", f.courier.owner, null, f.courier.reason ?? null)
  }

  const own = methods.filter((m) => m.owner === "own")
  const usable = methods.filter((m) => m.ready)
  const ownUsable = own.some((m) => m.ready)
  const status: ProviderStatus =
    own.some((m) => !m.ready) || methods.some((m) => m.reason === "no_answer")
      ? "needs_attention"
      : ownUsable
        ? "own"
        : usable.length
          ? "default"
          : "not_set_up"
  return {
    mode: ownUsable ? "own" : "default",
    status,
    methods,
    accounts: own.map(({ provider, name, ready, mode }) => ({ provider, name, ready, mode })),
  }
}

/** The partner's own Stripe account takes payments: what `resolvePartnerConnect` asks at checkout. */
const stripeConnected = (configs: any[]): boolean => {
  const row = configs.find((c) => c?.provider_id === CONNECT_CONFIG_PROVIDER_ID && c?.is_active !== false)
  return Boolean(row?.connect_account_id && row.connect_charges_enabled)
}

async function shopRegions(
  container: MedusaContainer,
  partnerId: string,
  store: boolean,
  connected: boolean
): Promise<PaymentFacts["regions"]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  let filters: Record<string, unknown> = {}
  if (!store) {
    const [{ data: links }, { data: partners }] = await Promise.all([
      query.graph({ entity: partnerRegionLink.entryPoint, filters: { partner_id: partnerId }, fields: ["region_id"] }),
      query.graph({ entity: "partners", filters: { id: partnerId }, fields: ["stores.default_region_id"] }),
    ])
    const ids = new Set<string>([
      ...(links ?? []).map((l: any) => l?.region_id),
      ...(partners?.[0]?.stores ?? []).map((s: any) => s?.default_region_id),
    ].filter(Boolean))
    if (!ids.size) return []
    filters = { id: [...ids] }
  }
  const { data } = await query.graph({
    entity: "region",
    filters,
    fields: ["id", "currency_code", "countries.iso_2", "payment_providers.id", "payment_providers.is_enabled"],
  })
  return (data ?? []).map((r: any) => {
    const on = (r.payment_providers ?? []).filter((p: any) => p?.id && p.is_enabled !== false)
    return {
      currency: String(r.currency_code ?? "").toLowerCase(),
      countries: (r.countries ?? []).map((c: any) => String(c?.iso_2 ?? "").toLowerCase()),
      providers: dedupeStripeProviders<{ id: string }>(on, connected).map((p) => p.id),
    }
  })
}

/** Ask JYT whose PayU account this server's buyers pay into. It must not hold the page up. */
async function askLinkPayu(): Promise<PaymentFacts["link"]> {
  let timer: NodeJS.Timeout | undefined
  try {
    const answer: any = await Promise.race([
      linkRequest("/link/payu/account"),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), LINK_TIMEOUT_MS)
      }),
    ])
    if (answer?.ready !== true) return null
    return { merchant: answer.merchant === "partner" ? "partner" : "jyt", mode: payuMode(answer.mode) }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function cashCourier(container: MedusaContainer, store: boolean): Promise<PaymentFacts["courier"]> {
  if (store) {
    // Cash parcels go on JYT's Delhivery over the link, never the partner's own.
    if (!isLinkConfigured()) return null
    const answer = await askLinkCod(undefined, { timeoutMs: LINK_TIMEOUT_MS })
    if (!answer) return { owner: "jyt", reason: "no_answer" }
    return answer.ready ? { owner: "jyt" } : { owner: "jyt", reason: "not_at_checkout" }
  }
  try {
    await resolveShippingProvider(container, "delhivery")
  } catch {
    return null
  }
  return { owner: "jyt" }
}

export async function partnerPaymentSummary(container: MedusaContainer, partnerId: string): Promise<PaymentSummary> {
  const store = isStoreInstance()
  const configs: any[] =
    (await (container.resolve(PARTNER_PAYMENT_CONFIG_MODULE) as any).listPartnerPaymentConfigs({
      partner_id: partnerId,
      is_active: true,
    })) ?? []
  const regions = await shopRegions(container, partnerId, store, stripeConnected(configs))
  const ids = regions.flatMap((r) => r.providers)
  const [link, courier] = await Promise.all([
    ids.some((id) => id.startsWith(LINK_PAYU_PREFIX)) ? askLinkPayu() : null,
    ids.some(isCodProvider) ? cashCourier(container, store) : null,
  ])
  return summarizePayments({ store, env: process.env, regions, configs, link, courier })
}
