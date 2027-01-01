/**
 * The record of a design order being sent to its buyer, kept on the cart
 * (`metadata.buyer_sends`) the way a cancel is stamped there: when, by whom,
 * to which address. It is a trail to read and the two-minute double-click
 * guard; nothing about money is decided from it.
 */

/** A second send inside this window is a double click, not a decision. */
export const RESEND_GUARD_MS = 2 * 60_000
/** How many sends the order remembers. */
const KEPT_SENDS = 20
export const SENDS_METADATA_KEY = "buyer_sends"

export type BuyerSend = { at: string; by: string | null; to: string }

/** PURE: the sends recorded on the cart, oldest first. Bad rows are dropped. */
export function readBuyerSends(metadata: unknown): BuyerSend[] {
  const raw = (metadata as any)?.[SENDS_METADATA_KEY]
  if (!Array.isArray(raw)) return []
  return raw
    .filter((r) => r && typeof r.at === "string" && typeof r.to === "string")
    .map((r) => ({ at: r.at, by: typeof r.by === "string" ? r.by : null, to: r.to }))
}

/** PURE: the trail with one more send on it, capped. */
export function withBuyerSend(metadata: unknown, send: BuyerSend): BuyerSend[] {
  return [...readBuyerSends(metadata), send].slice(-KEPT_SENDS)
}

