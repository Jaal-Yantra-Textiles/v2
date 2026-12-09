/**
 * #2732 — buyer safeguard: "made to order, no change of mind".
 *
 * A made-to-order piece is made for one buyer (a design, or a catalogue piece
 * in a colour / option they chose). Once our quality check passes and they
 * approve the photos (order_approval), they cannot cancel or return it because
 * they changed their mind. Transit damage and a mismatch with the approved
 * photos stay claimable for 7 days after delivery (delivery-claim.ts).
 *
 * The buyer ticks this at checkout. The tick is recorded on the CART metadata
 * with a server timestamp, and Medusa copies cart metadata onto the order, so
 * the order carries what was agreed and when.
 *
 * Founder decision 2026-12-09: only made-to-order carts ask; ready stock keeps
 * normal returns.
 */

export const MADE_TO_ORDER_TERMS_KEY = "made_to_order_terms"

/** Bump when the wording changes; the order keeps the version it was agreed at. */
export const MADE_TO_ORDER_TERMS_VERSION = "2026-12-09"

export const MADE_TO_ORDER_TERMS_TEXT =
  "This piece is made to order for me. Once JYT's quality check passes and I approve the photos, " +
  "I cannot cancel or return it because I changed my mind. Damage in transit, or a piece that does not " +
  "match the approved photos, can be reported with photos within 7 days of delivery."

/** PURE — a line made for this buyer: a design, or a made-to-spec choice. */
export function isMadeToOrderLine(item: any): boolean {
  const md = item?.metadata || {}
  return Boolean(md.design_id) || Boolean(md.made_to_spec)
}

/** PURE — whether this cart (or order) has to carry the made-to-order tick. */
export function needsMadeToOrderTerms(items: any[] | null | undefined): boolean {
  return Array.isArray(items) && items.some(isMadeToOrderLine)
}

export type MadeToOrderTermsRecord = {
  accepted: true
  version: string
  accepted_at: string
  text: string
}

/** PURE — what is written under MADE_TO_ORDER_TERMS_KEY. */
export function madeToOrderTermsRecord(now: Date): MadeToOrderTermsRecord {
  return {
    accepted: true,
    version: MADE_TO_ORDER_TERMS_VERSION,
    accepted_at: now.toISOString(),
    text: MADE_TO_ORDER_TERMS_TEXT,
  }
}

/** PURE — the tick as stored on cart/order metadata, or null when absent. */
export function readMadeToOrderTerms(metadata: any): MadeToOrderTermsRecord | null {
  const r = metadata?.[MADE_TO_ORDER_TERMS_KEY]
  return r && r.accepted === true && typeof r.accepted_at === "string" ? r : null
}
