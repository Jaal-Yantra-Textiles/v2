/**
 * Pure helpers for the enquiry screens (#2856). No React, no SDK, so they can
 * be unit-tested on their own.
 */

export type PartnerPick = { id: string; name: string }

export type SupplierRowLike = {
  supplier_partner_id: string
  status: "invited" | "quoted" | "declined"
  supplier_partner?: { id: string; name: string } | null
}

/** The producer is the buyer; it can never be its own supplier. Also drops repeats. */
export const withoutProducer = <T extends { id: string }>(picks: T[], producerId?: string | null): T[] => {
  const seen = new Set<string>()
  return picks.filter((p) => {
    if (!p.id || p.id === producerId || seen.has(p.id)) return false
    seen.add(p.id)
    return true
  })
}

/** Empty → null; otherwise a positive whole number, or NaN when it isn't one. */
export const parseQuantity = (raw: string): number | null => {
  const t = raw.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isInteger(n) && n > 0 ? n : NaN
}

/** Empty → null; otherwise a lower-case ISO-2 code, or undefined when malformed. */
export const parseCountry = (raw: string): string | null | undefined => {
  const t = raw.trim().toLowerCase()
  if (!t) return null
  return /^[a-z]{2}$/.test(t) ? t : undefined
}

export type EnquiryFormValues = {
  producer: PartnerPick | null
  title: string
  details: string
  quantity: string
  country: string
  /** The producer's own customer the goods are for, and where they ship. */
  forCustomer: string
  /**
   * The customer's email. Filled in = every supplier's quote goes to HER (she
   * buys from the supplier directly); blank = quotes go to the producer.
   */
  forCustomerEmail?: string
  forCustomerPhone?: string
  shipAddress?: string
  shipCity: string
  shipPostcode: string
  suppliers: PartnerPick[]
}

export type EnquiryFormErrors = Partial<
  Record<"producer" | "title" | "quantity" | "country" | "forCustomerEmail" | "suppliers", string>
>

/** Empty → null; otherwise a lower-case email, or undefined when it doesn't look like one. */
export const parseEmail = (raw: string | null | undefined): string | null | undefined => {
  const t = (raw ?? "").trim().toLowerCase()
  if (!t) return null
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? t : undefined
}

export const validateEnquiryForm = (v: EnquiryFormValues): EnquiryFormErrors => {
  const errors: EnquiryFormErrors = {}
  if (!v.producer) errors.producer = "Pick the producer the buying request is for"
  if (!v.title.trim()) errors.title = "Give the buying request a title"
  if (Number.isNaN(parseQuantity(v.quantity))) errors.quantity = "Quantity must be a whole number above 0"
  if (parseCountry(v.country) === undefined) errors.country = "Use a two-letter country code, e.g. in or au"
  if (parseEmail(v.forCustomerEmail) === undefined) errors.forCustomerEmail = "That doesn't look like an email"
  if (v.producer && v.suppliers.some((s) => s.id === v.producer!.id)) {
    errors.suppliers = "The producer can't also be a supplier on its own buying request"
  } else if (!withoutProducer(v.suppliers, v.producer?.id).length) {
    errors.suppliers = "Invite at least one supplier"
  }
  return errors
}

/** The POST /admin/quote-enquiries body. Call only after validateEnquiryForm passes. */
export const toCreateEnquiryBody = (v: EnquiryFormValues) => ({
  buyer_partner_id: v.producer!.id,
  title: v.title.trim(),
  details: v.details.trim() || null,
  quantity: parseQuantity(v.quantity),
  destination_country_code: parseCountry(v.country) ?? null,
  for_customer_name: v.forCustomer?.trim() || null,
  for_customer_email: parseEmail(v.forCustomerEmail) ?? null,
  for_customer_phone: v.forCustomerPhone?.trim() || null,
  ship_to_address_1: v.shipAddress?.trim() || null,
  ship_to_city: v.shipCity?.trim() || null,
  ship_to_postal_code: v.shipPostcode?.trim() || null,
  supplier_partner_ids: withoutProducer(v.suppliers, v.producer?.id).map((s) => s.id),
})

/**
 * Suppliers who already quoted or declined are never removed by the server
 * (their quote or answer is history). Split the rows so the edit drawer can
 * show those as fixed and let the operator change only the invited ones.
 */
export const splitSuppliers = <T extends SupplierRowLike>(rows: T[]) => ({
  locked: rows.filter((r) => r.status !== "invited"),
  editable: rows.filter((r) => r.status === "invited"),
})

/**
 * The supplier_partner_ids to send: the locked rows (sent explicitly, so the
 * request says what we mean) plus the operator's picks, minus the producer.
 */
export const nextSupplierIds = (rows: SupplierRowLike[], picked: PartnerPick[], producerId?: string | null): string[] => {
  const locked = splitSuppliers(rows).locked.map((r) => ({ id: r.supplier_partner_id }))
  return withoutProducer([...locked, ...picked], producerId).map((p) => p.id)
}

/** What a supplier save will do, in words for the drawer. */
export const supplierChangeSummary = (rows: SupplierRowLike[], nextIds: string[]) => {
  const current = new Set(rows.map((r) => r.supplier_partner_id))
  const next = new Set(nextIds)
  return {
    added: nextIds.filter((id) => !current.has(id)),
    removed: rows.filter((r) => r.status === "invited" && !next.has(r.supplier_partner_id)).map((r) => r.supplier_partner_id),
  }
}
