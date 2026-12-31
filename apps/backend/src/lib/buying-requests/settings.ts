import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import {
  depositAmount,
  depositRefundDays,
  depositRules,
  regionTakesDeposit,
  type DepositBasis,
} from "../../modules/partner-quote/lib/buying-request"
import { fetchExchangeRate } from "../fx/exchange-rate"

/** "Receive B2B buying requests", per shop. JYT allows a shop first; then its partner has a switch. No row = off. */

const service = (container: MedusaContainer): any => container.resolve(PARTNER_QUOTE_MODULE)
const graph = (container: MedusaContainer): any => container.resolve(ContainerRegistrationKeys.QUERY)

export type StoreRequestSetting = { store_id: string; name: string | null; allowed: boolean; receives_b2b_requests: boolean }

/** Every shop of this partner with its switch. */
export async function listRequestSettings(container: MedusaContainer, partnerId: string): Promise<StoreRequestSetting[]> {
  const { data } = await graph(container).graph({
    entity: "partners",
    fields: ["id", "stores.id", "stores.name"],
    filters: { id: partnerId },
  })
  const stores = ((data?.[0]?.stores ?? []) as any[]).filter((s) => s?.id)
  if (!stores.length) return []
  const rows: any[] = await service(container).listPartnerQuoteStoreSettings({ store_id: stores.map((s) => s.id) })
  // A row left by the shop's previous owner says nothing about this one.
  const own = new Map(rows.filter((r) => r.partner_id === partnerId).map((r) => [r.store_id, r]))
  return stores.map((s) => ({
    store_id: s.id,
    name: s.name ?? null,
    allowed: own.get(s.id)?.is_allowed === true,
    receives_b2b_requests: own.get(s.id)?.receives_b2b_requests === true,
  }))
}

/** 🔴 `allowed` comes from JYT staff only; the partner route never passes it. */
export async function saveRequestSetting(
  container: MedusaContainer,
  partnerId: string,
  input: { store_id: string; allowed?: boolean; receives_b2b_requests?: boolean }
): Promise<void> {
  const now = (await listRequestSettings(container, partnerId)).find((s) => s.store_id === input.store_id)
  if (!now) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found")
  const is_allowed = input.allowed ?? now.allowed
  if (input.receives_b2b_requests && !is_allowed) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "JYT has not opened buying requests for this store yet.")
  }
  const [row] = await service(container).listPartnerQuoteStoreSettings({ store_id: input.store_id }, { take: 1 })
  const values = {
    partner_id: partnerId,
    is_allowed,
    // Taking the permission away switches it off, so giving it back later opens nothing by itself.
    receives_b2b_requests: is_allowed && (input.receives_b2b_requests ?? now.receives_b2b_requests),
  }
  if (row) await service(container).updatePartnerQuoteStoreSettings({ id: row.id, ...values })
  else await service(container).createPartnerQuoteStoreSettings({ store_id: input.store_id, ...values })
}

export type CallingShop = {
  store_id: string
  sales_channel_id: string
  partner: { id: string; name: string | null }
}

/** The partner's shop behind the calling publishable key, or null. */
export async function callingShop(req: any): Promise<CallingShop | null> {
  const channels: string[] = req.publishable_key_context?.sales_channel_ids ?? []
  if (!channels.length) return null
  const { data } = await graph(req.scope).graph({
    entity: "store",
    fields: ["id", "default_sales_channel_id", "partner.id", "partner.name"],
    filters: { default_sales_channel_id: channels },
  })
  const store = data?.[0]
  if (!store?.id || !store.partner?.id) return null
  return {
    store_id: store.id,
    sales_channel_id: store.default_sales_channel_id,
    partner: { id: store.partner.id, name: store.partner.name ?? null },
  }
}

export async function shopTakesRequests(container: MedusaContainer, shop: CallingShop): Promise<boolean> {
  const [row] = await service(container).listPartnerQuoteStoreSettings({ store_id: shop.store_id }, { take: 1 })
  // The partner is checked too: a shop handed to someone else starts off.
  return row?.is_allowed === true && row.receives_b2b_requests === true && row.partner_id === shop.partner.id
}

export type DepositOffer = {
  region_id: string
  amount: number
  currency_code: string
  refund_days: number
  basis: DepositBasis
  percent: number
  min_amount: number
  max_amount: number
}

/** What a buyer may see of it. */
export const publicOffer = ({ region_id: _region, ...offer }: DepositOffer) => offer

/**
 * The deposit a buyer in this country pays for these pieces, or null when the
 * shop cannot take one there. `listed` works out the listed price once the
 * currency is known; left out, this is the smallest deposit.
 */
export async function depositOffer(
  container: MedusaContainer,
  countryCode: string,
  listed?: (region: { region_id: string; currency_code: string }) => Promise<number | null>
): Promise<DepositOffer | null> {
  const country = String(countryCode ?? "").trim().toLowerCase()
  if (!/^[a-z]{2}$/.test(country)) return null
  const { data } = await graph(container).graph({
    entity: "region",
    fields: ["id", "currency_code", "countries.iso_2", "payment_providers.id"],
  })
  const region = ((data ?? []) as any[]).find((r) => (r.countries ?? []).some((c: any) => c?.iso_2 === country))
  if (!region) return null
  const providers = ((region.payment_providers ?? []) as any[]).map((p) => p?.id).filter(Boolean)
  if (!regionTakesDeposit(providers, region.currency_code)) return null
  const currency_code: string = region.currency_code
  const total = listed ? await listed({ region_id: region.id, currency_code }) : null
  try {
    const rate = await fetchExchangeRate("inr", currency_code)
    const rules = depositRules()
    const all = (share: number) => depositAmount(rate, currency_code, share, rules).amount
    return {
      region_id: region.id,
      ...depositAmount(rate, currency_code, total, rules),
      currency_code,
      refund_days: depositRefundDays(),
      percent: rules.percent,
      min_amount: all(0),
      max_amount: all(Number.MAX_SAFE_INTEGER),
    }
  } catch (e: any) {
    // Never guess a rate: without one the shop asks the buyer to try later.
    ;(container.resolve(ContainerRegistrationKeys.LOGGER) as any).error(
      `[buying-request] no deposit amount in ${region.currency_code}: ${e?.message ?? e}`
    )
    return null
  }
}
