import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

/**
 * Storefront (publishable) keys a partner may see and manage.
 *
 * Core keys have no owner column. What ties a key to a partner is the sales
 * channels on it, and a partner's channels are their stores' default channels.
 * One rule set, used by every `/partners/api-keys` route:
 *
 *   READ    the key carries at least one of the partner's channels
 *   MANAGE  (rename, revoke, delete, change channels) EVERY channel on the key
 *           is the partner's. A key that also carries someone else's channel is
 *           read-only for the partner.
 *   CHANNEL CHANGES  every id added or removed is one of the partner's own.
 */

type KeyLike = { sales_channels?: Array<{ id?: string | null } | null> | null } | null | undefined

const notFound = (apiKeyId: string) =>
  new MedusaError(MedusaError.Types.NOT_FOUND, `API key ${apiKeyId} not found`)

/** PURE — the channel ids on a key. */
export const keyChannelIds = (key: KeyLike): string[] =>
  ((key?.sales_channels || []) as any[]).map((c) => c?.id).filter(Boolean)

/** PURE — may the partner see this key? */
export const canReadApiKey = (key: KeyLike, ownChannelIds: string[]): boolean => {
  const own = new Set(ownChannelIds.filter(Boolean))
  return keyChannelIds(key).some((id) => own.has(id))
}

/** PURE — may the partner change this key? Every channel on it must be theirs. */
export const canManageApiKey = (key: KeyLike, ownChannelIds: string[]): boolean => {
  const own = new Set(ownChannelIds.filter(Boolean))
  const onKey = keyChannelIds(key)
  return onKey.length > 0 && onKey.every((id) => own.has(id))
}

/** PURE — ids in a channel change that are not the partner's own. */
export const foreignChannelIds = (
  ids: Array<string | null | undefined> | null | undefined,
  ownChannelIds: string[]
): string[] => {
  const own = new Set(ownChannelIds.filter(Boolean))
  return [...new Set((ids || []).filter((id): id is string => !!id && !own.has(id)))]
}

/** PURE — refuse a channel change that names a channel the partner does not own. */
export function assertOwnChannelChange(
  change: { add?: string[] | null; remove?: string[] | null } | null | undefined,
  ownChannelIds: string[]
): void {
  const foreign = foreignChannelIds([...(change?.add || []), ...(change?.remove || [])], ownChannelIds)
  if (foreign.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Sales channel not found: ${foreign.join(", ")}`
    )
  }
}

// ───────────────────────────── reads ─────────────────────────────

/** The default sales channel of each of the partner's stores. */
export async function listPartnerSalesChannelIds(
  container: MedusaContainer,
  partnerId: string
): Promise<string[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "stores.id", "stores.default_sales_channel_id"],
    filters: { id: partnerId },
  })
  const stores = (data?.[0]?.stores || []) as any[]
  return [...new Set(stores.map((s) => s?.default_sales_channel_id).filter(Boolean))] as string[]
}

/** The publishable keys that carry at least one of these channels. */
export async function listApiKeysForChannels(
  container: MedusaContainer,
  ownChannelIds: string[]
): Promise<any[]> {
  if (!ownChannelIds.length) return []
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  // Ask the key ↔ channel link for these channels only, then load those keys.
  const { data: links } = await query.graph({
    entity: "publishable_api_key_sales_channel",
    fields: ["publishable_key_id"],
    filters: { sales_channel_id: ownChannelIds },
  })
  const keyIds = [
    ...new Set(((links || []) as any[]).map((l) => l?.publishable_key_id).filter(Boolean)),
  ] as string[]
  if (!keyIds.length) return []

  const { data: apiKeys } = await query.graph({
    entity: "api_keys",
    fields: ["*", "sales_channels.*"],
    filters: { id: keyIds, type: "publishable" },
  })
  // The link rows are the scope; this keeps the answer right even if a link
  // row outlives its channel.
  return ((apiKeys || []) as any[]).filter((key) => canReadApiKey(key, ownChannelIds))
}

async function loadKeyForPartner(container: MedusaContainer, partnerId: string, apiKeyId: string) {
  const ownChannelIds = await listPartnerSalesChannelIds(container, partnerId)
  if (!ownChannelIds.length) throw notFound(apiKeyId)

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "api_keys",
    fields: ["*", "sales_channels.*"],
    filters: { id: apiKeyId, type: "publishable" },
  })
  const apiKey = data?.[0]
  // Same answer for "no such key" and "not yours".
  if (!apiKey || !canReadApiKey(apiKey, ownChannelIds)) throw notFound(apiKeyId)
  return { apiKey, ownChannelIds }
}

/** The key, if the partner may see it; otherwise NOT_FOUND. */
export async function assertPartnerCanReadApiKey(
  container: MedusaContainer,
  partnerId: string,
  apiKeyId: string
): Promise<{ apiKey: any; ownChannelIds: string[] }> {
  return loadKeyForPartner(container, partnerId, apiKeyId)
}

/** The key, if the partner may change it; NOT_FOUND if they cannot see it, NOT_ALLOWED if it is shared. */
export async function assertPartnerCanManageApiKey(
  container: MedusaContainer,
  partnerId: string,
  apiKeyId: string
): Promise<{ apiKey: any; ownChannelIds: string[] }> {
  const loaded = await loadKeyForPartner(container, partnerId, apiKeyId)
  if (!canManageApiKey(loaded.apiKey, loaded.ownChannelIds)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This key is shared with another store, so it can be viewed here but not changed. Create your own key, or contact JYT support."
    )
  }
  return loaded
}
