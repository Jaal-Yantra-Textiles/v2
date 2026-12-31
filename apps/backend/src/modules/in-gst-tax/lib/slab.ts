/**
 * India GST slab for clothing and textiles (#2973).
 *
 * Rule (CBIC Notification 9/2025-CT(Rate), from 22 Sept 2025):
 * - Apparel, made-ups, shawls: 5% when the value of ONE PIECE before GST is
 *   ₹2,500 or less, 18% above.
 * - Fabric (HS chapters 50–60, incl. handloom fabric, sarees, carpets): 5% at
 *   any price.
 * - Handloom garments get NO exemption: they follow the per-piece rule.
 * - Handmade / hand-embroidered shawls (HSN 6117, 6214): 5% at any price
 *   (Notification 13/2025-CT(Rate), same date). Only for a product JYT staff
 *   marked (`lib/handmade.ts`): the HSN alone also covers machine-made shawls,
 *   which follow the per-piece rule.
 *
 * "Value of one piece" is the price the buyer actually pays for it: list price
 * less that piece's share of any discount on the invoice. Our INR prices
 * INCLUDE GST, so the pre-GST value is price ÷ 1.05 when we test for the 5%
 * band (founder decision 2026-12-20): a piece shown at ₹2,625 is 5%, ₹2,626
 * is 18%. Design-order prices are GST-exclusive and compare as they are.
 */

export const IN_GST_PIECE_LIMIT_INR = 2500
export const IN_GST_LOW_RATE = 5
export const IN_GST_HIGH_RATE = 18

/** HS chapters 50–60 are fabrics: 5% at any price. */
export const isFabricHsCode = (hsCode: string | null | undefined): boolean => {
  const digits = String(hsCode ?? "").replace(/\D/g, "")
  if (digits.length < 2) return false
  const chapter = Number(digits.slice(0, 2))
  return chapter >= 50 && chapter <= 60
}

/** HSN 6117 and 6214: shawls, scarves and the like, made by hand or not. */
export const isShawlHsCode = (hsCode: string | null | undefined): boolean =>
  /^(6117|6214)/.test(String(hsCode ?? "").replace(/\D/g, ""))

export type SlabInput = {
  /** List price of one piece, in rupees, as stored on the line. */
  unit_price: number
  quantity: number
  /** Total discount on the whole line (all pieces), same tax basis as unit_price. */
  line_discount?: number | null
  /** True when unit_price already contains GST (our INR store prices). */
  is_tax_inclusive: boolean
  hs_code?: string | null
  /** Staff confirmed it (`confirmedHandmadeShawls`). Never worked out from the title or HSN. */
  handmade_shawl?: boolean
}

export type SlabDecision = {
  rate: number
  /** Pre-GST value of one piece used for the test (null when the price does not matter). */
  piece_value: number | null
  reason: "fabric" | "handmade_shawl" | "at_or_under_limit" | "over_limit"
}

export function pieceValueBeforeGst(input: SlabInput): number {
  const qty = Number(input.quantity) > 0 ? Number(input.quantity) : 1
  const discountPerPiece = Math.max(0, Number(input.line_discount ?? 0)) / qty
  const paid = Math.max(0, Number(input.unit_price) - discountPerPiece)
  return input.is_tax_inclusive ? paid / (1 + IN_GST_LOW_RATE / 100) : paid
}

export function decideInGstSlab(input: SlabInput): SlabDecision {
  if (isFabricHsCode(input.hs_code)) {
    return { rate: IN_GST_LOW_RATE, piece_value: null, reason: "fabric" }
  }
  if (input.handmade_shawl) {
    return { rate: IN_GST_LOW_RATE, piece_value: null, reason: "handmade_shawl" }
  }
  const value = pieceValueBeforeGst(input)
  // Round to paise so ₹2,625 ÷ 1.05 = 2500.0000001 does not tip into 18%.
  const rounded = Math.round(value * 100) / 100
  return rounded <= IN_GST_PIECE_LIMIT_INR
    ? { rate: IN_GST_LOW_RATE, piece_value: rounded, reason: "at_or_under_limit" }
    : { rate: IN_GST_HIGH_RATE, piece_value: rounded, reason: "over_limit" }
}

/** Shipping follows the highest rate of the goods it carries. */
export function shippingRate(itemRates: number[]): number {
  return itemRates.length ? Math.max(...itemRates) : IN_GST_LOW_RATE
}
