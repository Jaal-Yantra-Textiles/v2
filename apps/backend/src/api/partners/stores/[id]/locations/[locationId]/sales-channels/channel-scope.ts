/**
 * The sales channels a partner store owns. A store has exactly one channel of
 * its own — `default_sales_channel_id` (the `[channelId]` routes accept only
 * that one too). Any other channel (JYT's main store channel, another
 * partner's) must never be linked to or unlinked from a location by a
 * partner: linking JYT's channel would put the partner's stock on sale in
 * JYT's store; unlinking it would break drop-ship fulfilment JYT set up.
 */
export const storeOwnedSalesChannelIds = (store: {
  default_sales_channel_id?: string | null
}): Set<string> => {
  const ids = new Set<string>()
  if (store?.default_sales_channel_id) ids.add(store.default_sales_channel_id)
  return ids
}

/** PURE: the ids in add/remove that the store does NOT own. */
export const foreignSalesChannelIds = (
  body: { add?: unknown; remove?: unknown } | null | undefined,
  owned: Set<string>
): string[] => {
  const all = [
    ...(Array.isArray(body?.add) ? body!.add : []),
    ...(Array.isArray(body?.remove) ? body!.remove : []),
  ] as unknown[]
  return [...new Set(all.filter((id) => typeof id !== "string" || !owned.has(id)).map(String))]
}
