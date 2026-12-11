type Color = "grey" | "blue" | "orange" | "green" | "red" | "purple"

/** #2856 — enquiry lifecycle, as badges. */
export const ENQUIRY_STATUS: Record<string, { label: string; color: Color }> = {
  open: { label: "Open", color: "green" },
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

export const money = (amount?: number | null, currency?: string | null) =>
  amount === null || amount === undefined
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: (currency || "usd").toUpperCase() }).format(amount)
