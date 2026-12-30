type Color = "grey" | "blue" | "orange" | "green" | "red" | "purple"

/** #2856 — enquiry lifecycle, as badges. */
export const ENQUIRY_STATUS: Record<string, { label: string; color: Color }> = {
  open: { label: "Open", color: "green" },
  awaiting_deposit: { label: "Deposit not paid", color: "orange" },
  closed: { label: "Closed", color: "grey" },
  cancelled: { label: "Cancelled", color: "red" },
}

/** One supplier's answer to an enquiry. */
export const SUPPLIER_STATUS: Record<string, { label: string; color: Color }> = {
  invited: { label: "Invited", color: "blue" },
  quoted: { label: "Quoted", color: "green" },
  declined: { label: "Declined", color: "grey" },
}

/** Same words and colours as the Quotes list (expired/superseded are not failures). */
export const QUOTE_STATUS: Record<string, { label: string; color: Color }> = {
  active: { label: "Active", color: "green" },
  accepted: { label: "Accepted", color: "blue" },
  expired: { label: "Expired", color: "grey" },
  superseded: { label: "Superseded", color: "orange" },
  revoked: { label: "Revoked", color: "red" },
}

/**
 * Rupees group the Indian way (₹3,15,000.00), as the partner app shows them
 * (#2858); other currencies keep en-US grouping.
 */
export const money = (amount?: number | null, currency?: string | null) => {
  if (amount === null || amount === undefined) return "—"
  const code = (currency || "usd").toUpperCase()
  return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", { style: "currency", currency: code }).format(amount)
}

/**
 * #2858 (founder, 2026-12-15): a quote shows its GST and the total the producer
 * pays, not only the ex-GST landed total. Inclusive prices already contain the
 * GST, so it is shown as "incl." and never added again. No figure is invented
 * when the quote never worked tax out.
 */
export const quoteGstLine = (q: {
  tax: { status: string; total: number | null; inclusive: boolean } | null
  gross_total: number | null
  currency_code: string
}): { label: string; value: string; total: string; note: string | null } => {
  const t = q.tax
  if (t?.status === "zero_rated_export") {
    return { label: "GST", value: "None (export)", total: money(q.gross_total, q.currency_code), note: null }
  }
  if (t?.status === "not_applicable") {
    return { label: "GST", value: "Not applicable", total: money(q.gross_total, q.currency_code), note: null }
  }
  if (t?.status === "calculated" && t.total !== null && q.gross_total !== null) {
    return t.inclusive
      ? { label: "GST (included above)", value: money(t.total, q.currency_code), total: money(q.gross_total, q.currency_code), note: null }
      : { label: "GST", value: `+ ${money(t.total, q.currency_code)}`, total: money(q.gross_total, q.currency_code), note: null }
  }
  return { label: "GST", value: "Worked out at payment", total: "—", note: "This quote has no GST figure; the payment link will add it." }
}
