/**
 * The key a caller gave to `refundPayment`, or null.
 *
 * Medusa always hands the provider one: the caller's `idempotency_key`, else
 * the id of the refund row (`ref_…`), which is new for every refund. Only the
 * first says "this is the same refund as before".
 */
export const callersRefundKey = (key: unknown): string | null =>
  typeof key === "string" && key && !key.startsWith("ref_") ? key : null
