import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { WEBSITE_MODULE } from "../../modules/website"
import { dedicatedInstanceFor } from "../instance-pass"
import { ORDER_DESK_EMAIL } from "../order-approval/order-approval"

/**
 * May a buyer type a price for JYT's eyes only in this shop (#2984)?
 *
 * 🔴 A partner can put scripts of their own on every page of their shop
 * (website analytics "custom"). Such a script reads what is typed there and
 * what the browser keeps, which includes the tokens that read an ask back. So
 * where one runs, or ran within a day (cached pages, open tabs), nothing about
 * a price is taken or shown, and the buyer is sent to JYT instead.
 *
 * Whatever we cannot check counts as such a shop: no website on record, or a
 * shop on the partner's own server, whose settings we do not see.
 */
export type ShopPrivacy = {
  /** Price boxes may be shown, and a price taken. */
  open: boolean
  /** Asks from before this were readable by a script. Never shown to a buyer again. */
  hiddenBefore: Date | null
}

const STILL_OPEN_MS = 24 * 60 * 60 * 1000

/** Where a buyer writes to when the box is not offered. */
export const PRICE_CONTACT = ORDER_DESK_EMAIL
export const WRITE_TO_JYT = `A price cannot be sent from this shop. Please write to JYT at ${PRICE_CONTACT} instead.`

export async function shopPrivacy(container: MedusaContainer, partnerId: string, now = new Date()): Promise<ShopPrivacy> {
  const closed: ShopPrivacy = { open: false, hiddenBefore: null }
  if (dedicatedInstanceFor(partnerId)) return closed
  const { data } = await (container.resolve(ContainerRegistrationKeys.QUERY) as any).graph({
    entity: "partners",
    fields: ["id", "website_id", "storefront_domain", "custom_domain", "metadata"],
    filters: { id: partnerId },
  })
  const websites = data?.[0] ? await websitesOf(container, data[0]) : []
  if (!websites.length) return closed
  const last = Math.max(...websites.map((w) => (w.own_code_last_at ? +new Date(w.own_code_last_at) : 0)))
  return {
    open: websites.every((w) => w.analytics_provider !== "custom") && now.getTime() - last > STILL_OPEN_MS,
    hiddenBefore: last ? new Date(last) : null,
  }
}

/** Every website the shop's address can resolve to, the way the storefront finds one. */
async function websitesOf(container: MedusaContainer, partner: any): Promise<any[]> {
  const service: any = container.resolve(WEBSITE_MODULE)
  const meta = partner.metadata ?? {}
  const hosts = [partner.storefront_domain, partner.custom_domain, meta.storefront_domain, meta.custom_domain]
    .filter((d): d is string => typeof d === "string" && !!d.trim())
    .map((d) => d.trim().toLowerCase().replace(/^www\./, ""))
    .flatMap((d) => [d, `www.${d}`])
  const [byHost, aliases] = hosts.length
    ? await Promise.all([service.listWebsites({ domain: hosts }), service.listWebsiteDomains({ domain: hosts })])
    : [[], []]
  const ids = [partner.website_id, meta.website_id, ...aliases.map((a: any) => a.website_id)].filter(Boolean)
  const byId = ids.length ? await service.listWebsites({ id: ids }) : []
  return [...byHost, ...byId]
}

/** JYT opened this shop for requests and private prices, and it is still the same partner's. */
export async function shopIsAllowed(container: MedusaContainer, storeId: string | null, partnerId: string | null): Promise<boolean> {
  if (!storeId || !partnerId) return false
  const [row] = await (container.resolve(PARTNER_QUOTE_MODULE) as any).listPartnerQuoteStoreSettings({ store_id: storeId }, { take: 1 })
  return row?.is_allowed === true && row.partner_id === partnerId
}
