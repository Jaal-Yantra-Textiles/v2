/**
 * PURE: which product ids in a sales-channel batch the partner may NOT touch.
 *
 * `add` may only name products the partner already owns — in their store's
 * default channel, or linked to them through the partner ↔ product ownership
 * link (artisan proposals). Without this a partner could pull JYT's or another
 * partner's product into their own shop by id. `remove` may only name products
 * already in this channel.
 */
export type SalesChannelBatchInput = {
  add: string[]
  remove: string[]
  /** product id → the sales channel ids it is in (only products that exist). */
  productChannels: Record<string, string[]>
  /** product ids linked to the acting partner via partner-product. */
  linkedProductIds: string[]
  /** the store's default sales channel (= the channel in the URL). */
  channelId: string
}

export const unownedSalesChannelBatchIds = ({
  add,
  remove,
  productChannels,
  linkedProductIds,
  channelId,
}: SalesChannelBatchInput): string[] => {
  const linked = new Set(linkedProductIds)
  const inChannel = (id: string) => (productChannels[id] || []).includes(channelId)
  const exists = (id: string) => Object.prototype.hasOwnProperty.call(productChannels, id)

  const bad = new Set<string>()
  for (const id of add) {
    if (!id || !exists(id) || !(inChannel(id) || linked.has(id))) bad.add(id)
  }
  for (const id of remove) {
    if (!id || !inChannel(id)) bad.add(id)
  }
  return [...bad]
}
