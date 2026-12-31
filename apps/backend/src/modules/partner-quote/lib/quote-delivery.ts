/**
 * #2608: a quote whose price already includes delivery.
 *
 * 🔑 0 is not a freight price in this module: a plain 0 is refused at mint, and
 * a stored 0 is read back as "not given". `delivery_included` is the only thing
 * that makes 0 mean 0, so every `buildQuoteView` of a stored quote passes it on.
 */
export const DELIVERY_INCLUDED_NAME = "Delivery included"

/** What is wrong with the delivery fields staff sent together, in words. Null = fine. */
export const deliveryProblem = (b: {
  delivery_included?: boolean | null
  freight_override_amount?: number | null
}): string | null =>
  b.delivery_included && b.freight_override_amount != null
    ? "Delivery is either included in the price or charged on top. Send delivery_included or freight_override_amount, not both."
    : null

/** A quote as its partner may see it: without what we expect the courier to cost us. */
export const quoteForPartner = <T extends Record<string, any>>(quote: T): T => {
  if (!quote) return quote
  const { courier_cost_estimate: _c, raw_courier_cost_estimate: _r, ...rest } = quote
  return rest as unknown as T
}
