/**
 * #2732 — made-to-order carts ask the buyer to accept "no change of mind".
 *
 * Mirrors the backend rule (apps/backend/src/lib/made-to-order-terms.ts): a
 * line is made to order when it carries a design or a made-to-spec choice.
 * The server records its own canonical wording and timestamp; this copy is
 * only what the buyer reads at the tick. Keep the two in step.
 */
export const MADE_TO_ORDER_TERMS_VERSION = "2026-12-09"

export const MADE_TO_ORDER_TERMS_TEXT =
  "This piece is made to order for me. Once JYT's quality check passes and I approve the photos, " +
  "I cannot cancel or return it because I changed my mind. Damage in transit, or a piece that does not " +
  "match the approved photos, can be reported with photos within 7 days of delivery."

type Line = { metadata?: Record<string, unknown> | null }

export function isMadeToOrderLine(item: Line | null | undefined): boolean {
  const md = (item?.metadata || {}) as Record<string, unknown>
  return Boolean(md.design_id) || Boolean(md.made_to_spec)
}

export function needsMadeToOrderTerms(
  items: Line[] | null | undefined
): boolean {
  return Array.isArray(items) && items.some(isMadeToOrderLine)
}

/** Already ticked for the CURRENT wording. */
export function madeToOrderTermsAccepted(
  metadata: Record<string, any> | null | undefined
): boolean {
  const r = metadata?.made_to_order_terms
  return Boolean(
    r && r.accepted === true && r.version === MADE_TO_ORDER_TERMS_VERSION
  )
}
