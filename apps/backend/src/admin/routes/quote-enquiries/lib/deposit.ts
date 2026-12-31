import type { EnquiryDeposit } from "../../../hooks/api/quote-enquiries"

type Color = "grey" | "blue" | "orange" | "green" | "red" | "purple"

const STATUS: Record<string, { label: string; color: Color }> = {
  awaiting_payment: { label: "Not paid", color: "grey" },
  held: { label: "Held", color: "blue" },
  credited: { label: "Taken off the order", color: "green" },
  refunding: { label: "Refunding", color: "orange" },
  refunded: { label: "Refunded", color: "grey" },
  refund_failed: { label: "Refund failed", color: "red" },
}
export const depositStatus = (s: string) => STATUS[s] ?? { label: s, color: "grey" as Color }

const REASON: Record<string, string> = {
  declined: "the shop said no",
  no_quote: "nobody quoted in time",
  quote_expired: "the quote ran out and they did not buy",
  quote_withdrawn: "the quote was taken back and no other came",
  closed: "the request was closed without a quote",
  replaced: "the buyer sent a changed request instead",
  order_cancelled: "the order was cancelled",
  not_creditable: "it could not be taken off the order (another currency, or an order smaller than the deposit)",
  staff: "refunded by us",
}

const day = (v: string | null) => (v ? new Date(v).toLocaleDateString() : "")

export const depositCanGoBack = (status: string) => ["held", "credited", "refunding", "refund_failed"].includes(status)

/** PURE: one line that says where the money is and what happens next. */
export const depositNote = (d: EnquiryDeposit): string => {
  const why = d.refund_reason ? REASON[d.refund_reason] ?? d.refund_reason : null
  switch (d.status) {
    case "awaiting_payment":
      return "The buyer has not paid it, so no partner has seen this request."
    case "held":
      return `Paid on ${day(d.paid_at)}. ${
        d.quoted
          ? `It comes off their order, or goes back by itself on ${day(d.refund_due_at)}, after the quote runs out.`
          : `It goes back by itself on ${day(d.refund_due_at)} if nobody has quoted.`
      }`
    case "credited":
      return "The buyer accepted a quote and pays that much less. Not paying in time, or cancelling the order, returns it."
    case "refunded":
      return `Returned on ${day(d.refunded_at)}${why ? `: ${why}` : ""}.`
    case "refund_failed":
      return `Not returned yet${why ? ` (${why})` : ""}. The payment provider said: ${d.refund_error ?? "no reason"}.`
    default:
      return `Refund asked for${why ? `: ${why}` : ""}. It counts as returned once the payment provider confirms it. We ask every hour.`
  }
}
