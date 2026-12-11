/**
 * PURE: the refund fields a partner may pass to `refundPaymentWorkflow`.
 *
 * The route used to spread the raw body into the workflow input, so a body
 * `payment_id` overrode the URL's (refunding a payment whose ownership was
 * never checked) and `created_by` could be forged (2026-12-11 audit).
 *
 * Kept: `amount` (number), `note` (string) and `refund_reason_id` (string) —
 * partner-ui's refund form sends exactly these three. `payment_id` and
 * `created_by` always come from the URL and the auth context.
 */
export const pickRefundInput = (
  body: unknown,
  paymentId: string,
  actorId: string | undefined
): {
  payment_id: string
  created_by?: string
  amount?: number
  note?: string
  refund_reason_id?: string
} => {
  const raw = (body ?? {}) as Record<string, unknown>
  const out: ReturnType<typeof pickRefundInput> = { payment_id: paymentId }
  if (actorId) out.created_by = actorId
  if (typeof raw.amount === "number" && Number.isFinite(raw.amount)) {
    out.amount = raw.amount
  }
  if (typeof raw.note === "string") out.note = raw.note
  if (typeof raw.refund_reason_id === "string" && raw.refund_reason_id) {
    out.refund_reason_id = raw.refund_reason_id
  }
  return out
}
