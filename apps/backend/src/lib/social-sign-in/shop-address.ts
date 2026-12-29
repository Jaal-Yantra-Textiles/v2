/**
 * Where a shopper may be sent back to after Google or Facebook.
 *
 * The shop says which address it was opened on. That is public input, so it is
 * only accepted when it is, exactly, an address the store that asks is known
 * to own. No prefix, suffix or handle matching: `shop.example.evil.test` and
 * `<handle>.evil.test` are nobody's.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import PartnerStoreLink from "../../links/partner-stores-link"
import { PARTNER_MODULE } from "../../modules/partner"
import { cleanStoreHost, ownRootDomain } from "../auth/customer-reset-link"
import { platformFallbackOrigin } from "../carts/resolve-cart-link"
import { isStoreInstance } from "../instance-profile"

const bare = (host: string | null) => host?.replace(/^www\./, "") ?? null
const hostOf = (v: unknown): string | null =>
  cleanStoreHost(String(v ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, ""))

export type ShopAddresses = {
  storefront_domain?: string | null
  custom_domain?: string | null
  custom_domain_verified?: boolean | null
  handle?: string | null
}

/** PURE: is `host` one of this partner's own shop addresses? */
export function isPartnerShopHost(host: string, partner: ShopAddresses, rootDomain: string): boolean {
  const asked = bare(host)
  if (!asked) return false
  if (asked === bare(hostOf(partner.storefront_domain))) return true
  if (partner.handle && asked === `${String(partner.handle).toLowerCase()}.${rootDomain}`) return true
  return partner.custom_domain_verified === true && asked === bare(hostOf(partner.custom_domain))
}

export async function partnerIdOfStore(container: any, storeId: string): Promise<{ partnerId: string | null; clear: boolean }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: PartnerStoreLink.entryPoint,
    fields: ["partner_id", "store_id"],
    filters: { store_id: storeId },
  })
  const ids = [...new Set((data ?? []).map((l: any) => l?.partner_id).filter(Boolean))] as string[]
  return { partnerId: ids.length === 1 ? ids[0] : null, clear: ids.length <= 1 }
}

/** `https://<host>` when the address is this store's own, else null. */
export async function shopOrigin(container: any, partnerId: string | null, rawHost: unknown): Promise<string | null> {
  // A developer's own machine. Never in production.
  if (process.env.NODE_ENV !== "production" && typeof rawHost === "string" && /^localhost(:\d{1,5})?$/.test(rawHost)) {
    return `http://${rawHost}`
  }
  const host = cleanStoreHost(rawHost)
  if (!host) return null
  const origin = `https://${host}`

  // A dedicated server does not hold the shop's address in its own database.
  if (isStoreInstance()) {
    const own = String(process.env.STOREFRONT_HOSTS ?? "").split(",").map(hostOf).filter(Boolean)
    if (own.includes(host)) return origin
  }
  if (!partnerId) return bare(host) === bare(hostOf(platformFallbackOrigin())) ? origin : null

  const partner = await (container.resolve(PARTNER_MODULE) as any)
    .retrievePartner(partnerId, { select: ["id", "handle", "storefront_domain", "custom_domain", "custom_domain_verified"] })
    .catch(() => null)
  return partner && isPartnerShopHost(host, partner, ownRootDomain()) ? origin : null
}

/** PURE: a path inside the shop, or the account page. */
export function safeShopPath(raw: unknown): string {
  const path = typeof raw === "string" ? raw : ""
  // Browsers drop tabs and newlines, so "/\t/evil.test" would become a host.
  return path.length <= 500 && /^\/(?![/\\])[\x21-\x7e]*$/.test(path) && !path.includes("\\") ? path : "/account"
}
