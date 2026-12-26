import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import partnerRegionLink from "../links/partner-region"
import partnerStockLocationLink from "../links/partner-stock-location"
import { isPartnerSalesChannel } from "./partner-sales-channel"

/**
 * Which default ids a partner may put on their own store.
 *
 * A store's `default_sales_channel_id`, `default_region_id` and
 * `default_location_id` are what the other partner routes read to decide what
 * belongs to the store. So a store update may only point them at things that
 * are already the partner's:
 *
 *   - sales channel — the one the store already has. A store has exactly one
 *     channel, made with the store. Only a store with no channel at all may
 *     take one, and only the channel store setup stamped for this partner.
 *   - region — one linked to the partner (`partner_region`), or none.
 *   - location — one linked to the partner (`partner_stock_location`), or one
 *     attached to the store's own sales channel.
 *
 * An id that does not exist and an id that belongs elsewhere get the same
 * answer. Sending the current value back (the portal's edit form does) passes.
 */

export const STORE_DEFAULT_MESSAGES = {
  sales_channel: "Sales channel not found for this store",
  region: "Region not found for this store",
  location: "Location not found for this store",
  clear_sales_channel: "A store's sales channel can't be removed",
  clear_location: "A store's default location can't be removed here",
} as const

export type PartnerStoreDefaultsStore = {
  id: string
  default_sales_channel_id?: string | null
  default_region_id?: string | null
  default_location_id?: string | null
}

export type PartnerStoreDefaultsUpdate = {
  default_sales_channel_id?: unknown
  default_region_id?: unknown
  default_location_id?: unknown
}

const notFound = (message: string) => new MedusaError(MedusaError.Types.NOT_FOUND, message)
const notAllowed = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

/** PURE: the value a field is being changed to, or `undefined` when it is left alone. */
export const changedDefault = (
  current: string | null | undefined,
  next: unknown
): string | null | undefined => {
  if (next === undefined) return undefined
  if ((next ?? null) === (current ?? null)) return undefined
  return next as string | null
}

const assertSalesChannel = async (
  query: any,
  partnerId: string,
  store: PartnerStoreDefaultsStore,
  next: string | null
) => {
  if (next === null) throw notAllowed(STORE_DEFAULT_MESSAGES.clear_sales_channel)
  // The store has its one channel already; nothing else can take its place.
  if (store.default_sales_channel_id || typeof next !== "string" || !next) {
    throw notFound(STORE_DEFAULT_MESSAGES.sales_channel)
  }

  const { data: channels } = await query.graph({
    entity: "sales_channels",
    fields: ["id", "metadata"],
    filters: { id: next },
  })
  const channel = (channels || []).find((c: any) => c?.id === next)
  if (!channel || !isPartnerSalesChannel(channel) || channel.metadata?.partner_id !== partnerId) {
    throw notFound(STORE_DEFAULT_MESSAGES.sales_channel)
  }

  const { data: users } = await query.graph({
    entity: "stores",
    fields: ["id"],
    filters: { default_sales_channel_id: next },
  })
  if ((users || []).some((s: any) => s?.id && s.id !== store.id)) {
    throw notFound(STORE_DEFAULT_MESSAGES.sales_channel)
  }
}

const assertRegion = async (query: any, partnerId: string, next: string | null) => {
  if (next === null) return
  if (typeof next !== "string" || !next) throw notFound(STORE_DEFAULT_MESSAGES.region)

  const { data: links } = await query.graph({
    entity: partnerRegionLink.entryPoint,
    fields: ["partner_id", "region_id"],
    filters: { partner_id: partnerId, region_id: next },
  })
  const linked = (links || []).some(
    (l: any) => l?.partner_id === partnerId && l?.region_id === next
  )
  if (!linked) throw notFound(STORE_DEFAULT_MESSAGES.region)

  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id"],
    filters: { id: next },
  })
  if (!(regions || []).some((r: any) => r?.id === next)) {
    throw notFound(STORE_DEFAULT_MESSAGES.region)
  }
}

const assertLocation = async (
  query: any,
  partnerId: string,
  store: PartnerStoreDefaultsStore,
  next: string | null
) => {
  if (next === null) throw notAllowed(STORE_DEFAULT_MESSAGES.clear_location)
  if (typeof next !== "string" || !next) throw notFound(STORE_DEFAULT_MESSAGES.location)

  const { data: locations } = await query.graph({
    entity: "stock_locations",
    fields: ["id", "metadata", "sales_channels.id"],
    filters: { id: next },
  })
  const location = (locations || []).find((l: any) => l?.id === next)
  if (!location) throw notFound(STORE_DEFAULT_MESSAGES.location)

  const { data: links } = await query.graph({
    entity: partnerStockLocationLink.entryPoint,
    fields: ["partner_id", "stock_location_id"],
    filters: { stock_location_id: next },
  })
  const holders = new Set<string>(
    ((links || []) as any[])
      .filter((l) => l?.stock_location_id === next && l?.partner_id)
      .map((l) => String(l.partner_id))
  )
  // Linked to a different partner: theirs, whatever else it is attached to.
  if ([...holders].some((id) => id !== partnerId)) {
    throw notFound(STORE_DEFAULT_MESSAGES.location)
  }
  if (holders.has(partnerId)) return

  // Attached to the store's own channel — how store setup wires the first
  // location. A supplier's drop-ship point sits on the channel too and is not
  // the store's.
  const supplier = (location.metadata as any)?.dropship_supplier_partner_id
  const onOwnChannel =
    !!store.default_sales_channel_id &&
    ((location.sales_channels || []) as any[]).some(
      (c) => c?.id === store.default_sales_channel_id
    )
  if (!onOwnChannel || (supplier && supplier !== partnerId)) {
    throw notFound(STORE_DEFAULT_MESSAGES.location)
  }
}

/**
 * Throws unless every default id in `update` is unchanged or the partner's own.
 * Reads only; call it before the store is written.
 */
export const assertPartnerStoreDefaults = async (
  container: MedusaContainer,
  input: { partnerId: string; store: PartnerStoreDefaultsStore; update: PartnerStoreDefaultsUpdate }
): Promise<void> => {
  const { partnerId, store } = input
  const update = input.update || {}
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any

  const channel = changedDefault(store.default_sales_channel_id, update.default_sales_channel_id)
  if (channel !== undefined) await assertSalesChannel(query, partnerId, store, channel)

  const region = changedDefault(store.default_region_id, update.default_region_id)
  if (region !== undefined) await assertRegion(query, partnerId, region)

  const location = changedDefault(store.default_location_id, update.default_location_id)
  if (location !== undefined) await assertLocation(query, partnerId, store, location)
}
