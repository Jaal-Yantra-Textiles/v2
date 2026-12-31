/**
 * Producer enquiries (#2856) — the PURE rules.
 *
 * Everything that decides who may see or change what lives here, without a
 * container, so it can be tested exhaustively. The routes and workflow steps
 * read rows and hand them to these functions; none of them re-derive a rule.
 *
 * 🔴 The one that matters most is `shapeEnquiry` for a SUPPLIER: it must never
 * carry another supplier's row or another supplier's quote. A supplier learning
 * who else was asked — or their prices — is exactly the cross-partner leak the
 * ownership audit (#2853) closed ~40 of.
 */

import {
  readQuoteExtras,
  type AcceptedQuoteExtra,
  type QuoteExtra,
} from "./quote-extras"

/** `awaiting_deposit`: sent from a shop, not paid yet; no partner can see it (#2984). */
export type EnquiryStatus = "awaiting_deposit" | "open" | "closed" | "cancelled"
export type EnquiryCreatorType = "admin" | "partner" | "customer"
export type EnquirySupplierStatus = "invited" | "quoted" | "declined"
export type EnquiryRole = "buyer" | "supplier"

export type EnquirySupplierRow = {
  id: string
  supplier_partner_id: string
  status: EnquirySupplierStatus
  quote_id: string | null
}

export type EnquiryLineRow = {
  id: string
  product_id: string | null
  variant_id: string | null
  title: string
  variant_title: string | null
  options: { label: string; value: string }[] | null
  thumbnail: string | null
  quantity: number
  note: string | null
  position: number
}

export type EnquiryFile = { url: string; name: string; type: string; size: number }

export type EnquiryDepositRow = {
  status: string
  amount: number | string
  currency_code: string
  paid_at: Date | string | null
  refund_due_at: Date | string | null
  /** A quote is on offer, so `refund_due_at` is when that quote runs out. */
  quoted?: boolean
  refunded_at: Date | string | null
  refund_reason: string | null
  refund_error: string | null
}

export type EnquiryRow = {
  id: string
  /** Null = no producer: a person asked from a partner's shop (#2984). */
  buyer_partner_id: string | null
  title: string
  details: string | null
  quantity: number | null
  destination_country_code: string | null
  for_customer_name?: string | null
  /** Set = suppliers' quotes go to this customer, not the producer. */
  for_customer_email?: string | null
  for_customer_phone?: string | null
  ship_to_address_1?: string | null
  ship_to_city?: string | null
  ship_to_postal_code?: string | null
  ship_to_address_2?: string | null
  ship_to_province?: string | null
  for_customer_company?: string | null
  for_customer_tax_id?: string | null
  store_id?: string | null
  files?: EnquiryFile[] | null
  wants_jyt_help?: boolean | null
  status: EnquiryStatus
  created_by_type: EnquiryCreatorType
  created_at: Date | string
  updated_at: Date | string
  suppliers?: EnquirySupplierRow[] | null
  lines?: EnquiryLineRow[] | null
  deposits?: EnquiryDepositRow[] | null
}

export type PartnerRef = { id: string; name: string | null; handle: string | null }

export type QuoteSummaryLine = {
  variant_id: string
  product_id: string | null
  title: string
  thumbnail: string | null
  quantity: number
  quoted_unit_amount: number | null
  quoted_subtotal: number | null
}

export type QuoteSummary = {
  id: string
  partner_id: string
  supplier_name: string | null
  status: string
  currency_code: string
  quoted_subtotal: number | null
  quoted_freight: number | null
  quoted_landed_total: number | null
  /**
   * GST frozen on the quote when it was made (#2858: show GST on the quote).
   * null = the quote never worked tax out (older quotes): say "at payment".
   */
  tax: QuoteSummaryTax | null
  /**
   * What the producer will actually pay: landed + GST, or landed alone when
   * the prices already include GST. null when the tax was never worked out.
   */
  gross_total: number | null
  expires_at: string | null
  accepted_cart_id: string | null
  /** How an ACCEPTED quote gets paid; null until it is accepted. */
  payment: QuotePayment | null
  lines: QuoteSummaryLine[]
  /**
   * Optional extras the buyer can pick at accept (`[]` when none). They are
   * NOT in `quoted_*` / `gross_total` — only picked ones are charged.
   */
  extras: QuoteExtra[]
  /** What the buyer picked at accept; null until accepted (or no extras offered). */
  accepted_extras: AcceptedQuoteExtra[] | null
  /**
   * Who the quote is addressed to. `customer` = the producer's own customer
   * accepts and pays from the emailed link; the producer cannot accept it.
   */
  addressed_to: QuoteAddressedTo
  /** Recipient name + the email the link went to (the producer's or the customer's). */
  sent_to_name: string | null
  sent_to_email: string | null
  email_sent_at: string | null
  /** First time the buyer opened the quote link; null = not opened yet. */
  viewed_at: string | null
}

export type QuoteAddressedTo = "producer" | "customer"

/**
 * PURE: who an enquiry's quotes go to. An email for the customer decides it;
 * with no producer there is nobody else they could go to.
 */
export function enquiryQuotesGoTo(
  enquiry: { for_customer_email?: string | null; buyer_partner_id?: string | null } | null | undefined
): QuoteAddressedTo {
  if (enquiry?.buyer_partner_id === null) return "customer"
  return typeof enquiry?.for_customer_email === "string" && enquiry.for_customer_email.trim()
    ? "customer"
    : "producer"
}

/**
 * PURE: who a minted enquiry quote is addressed to, read back from the row.
 * The producer's quotes carry `buyer_partner_id`; a customer-addressed one
 * keeps `enquiry_id` but has no `buyer_partner_id` (it is not the producer's
 * purchase).
 */
export function quoteAddressedTo(quote: {
  enquiry_id?: string | null
  buyer_partner_id?: string | null
}): QuoteAddressedTo {
  return quote?.enquiry_id && !quote?.buyer_partner_id ? "customer" : "producer"
}

export type EnquiryQuoteAddress = {
  addressed_to: QuoteAddressedTo
  buyer_email: string | null
  recipient_name: string | null
  recipient_company: string | null
  destination_city: string | null
  destination_postal_code: string | null
  /** Set only on a producer-addressed quote: it is what the producer's accept checks. */
  buyer_partner_id: string | null
}

/**
 * PURE: the addressing of a supplier's quote minted FROM an enquiry.
 *
 * - The enquiry names the customer's email → the quote goes to HER: her email,
 *   her name, no company unless the supplier typed one, and no
 *   `buyer_partner_id`, so the producer can't accept or pay it as their own
 *   purchase. The supplier can't redirect it: the email comes from the
 *   enquiry, never from the body.
 * - Otherwise → the producer, exactly as #2856 did: the body's email/name
 *   wins, then the producer's owner contact; `buyer_partner_id` is set.
 *
 * Destination city/postcode: what the supplier sent (their form prefills it
 * from the enquiry), else the enquiry's ship-to.
 */
export function enquiryQuoteAddressing(
  enquiry: Pick<
    EnquiryRow,
    "buyer_partner_id" | "for_customer_company" | "for_customer_name" | "for_customer_email" | "ship_to_city" | "ship_to_postal_code"
  >,
  producer: { email: string | null; name: string | null; company: string | null },
  body: {
    buyer_email?: string | null
    recipient_name?: string | null
    recipient_company?: string | null
    destination_city?: string | null
    destination_postal_code?: string | null
  }
): EnquiryQuoteAddress {
  const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)
  const destination_city = clean(body.destination_city) ?? clean(enquiry.ship_to_city)
  const destination_postal_code = clean(body.destination_postal_code) ?? clean(enquiry.ship_to_postal_code)

  if (enquiryQuotesGoTo(enquiry) === "customer") {
    return {
      addressed_to: "customer",
      buyer_email: clean(enquiry.for_customer_email)?.toLowerCase() ?? null,
      recipient_name: clean(enquiry.for_customer_name) ?? clean(body.recipient_name),
      recipient_company: clean(body.recipient_company) ?? clean(enquiry.for_customer_company),
      destination_city,
      destination_postal_code,
      buyer_partner_id: null,
    }
  }
  return {
    addressed_to: "producer",
    buyer_email: clean(body.buyer_email) ?? producer.email ?? null,
    recipient_name: body.recipient_name ?? producer.name ?? null,
    recipient_company: body.recipient_company ?? producer.company ?? null,
    // Unchanged from #2856: the producer's quote takes the body's values as sent.
    destination_city: body.destination_city ?? null,
    destination_postal_code: body.destination_postal_code ?? null,
    buyer_partner_id: enquiry.buyer_partner_id,
  }
}

export type QuoteSummaryTax = {
  /** calculated | zero_rated_export | not_applicable | unknown */
  status: string
  total: number | null
  /** true = the prices ALREADY include this tax; it is not added again. */
  inclusive: boolean
}

/**
 * PURE: the tax + gross total of a quote, from its frozen columns.
 *
 * 🔴 Inclusive prices already contain the tax: adding it again overcharges by
 * the tax (same rule as `build-quote-view`'s gross_total). An export is zero
 * by law. An unknown status gives NO gross: we never guess a rate.
 */
export function quoteTaxAndGross(quote: {
  quoted_landed_total?: unknown
  quoted_tax_total?: unknown
  quoted_tax_inclusive?: unknown
  quoted_tax_status?: unknown
}): { tax: QuoteSummaryTax | null; gross_total: number | null } {
  const status = typeof quote.quoted_tax_status === "string" ? quote.quoted_tax_status : null
  if (!status) return { tax: null, gross_total: null }
  const landed = num(quote.quoted_landed_total)
  const inclusive = quote.quoted_tax_inclusive === true
  const total = status === "zero_rated_export" ? 0 : num(quote.quoted_tax_total)
  const tax: QuoteSummaryTax = { status, total, inclusive }
  if (landed === null) return { tax, gross_total: null }
  if (status === "zero_rated_export" || status === "not_applicable") return { tax, gross_total: landed }
  if (status !== "calculated" || total === null) return { tax, gross_total: null }
  return { tax, gross_total: inclusive ? landed : Math.round((landed + total) * 100) / 100 }
}

/**
 * How the producer pays for an accepted quote (#2856).
 *
 * - `storefront`: the supplier has a shop of their own, and checkout runs there.
 * - `jyt_link`: the supplier has NO shop. The cart sits on the supplier's sales
 *   channel, which our main storefront cannot open, so a checkout link would
 *   land on a broken page. Instead admin turns the cart into an order and
 *   emails the producer a payment link (`order_id` / `link_sent_at` once done).
 */
export type QuotePayment = {
  via: "storefront" | "jyt_link"
  order_id: string | null
  link_sent_at: string | null
}

/** Cart metadata keys the admin "send payment link" step stamps. */
export const QUOTE_PAYMENT_ORDER_KEY = "payment_link_order_id"
export const QUOTE_PAYMENT_SENT_KEY = "payment_link_sent_at"

/** PURE: the payment state of one quote. */
export function quotePaymentState(input: {
  acceptedCartId: string | null | undefined
  supplierHasStorefront: boolean
  cartMetadata?: Record<string, unknown> | null
}): QuotePayment | null {
  if (!input.acceptedCartId) return null
  const meta = input.cartMetadata ?? {}
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null)
  return {
    via: input.supplierHasStorefront ? "storefront" : "jyt_link",
    order_id: str(meta[QUOTE_PAYMENT_ORDER_KEY]),
    link_sent_at: str(meta[QUOTE_PAYMENT_SENT_KEY]),
  }
}

/** The deposit on a shop's request. The reason a refund failed is for staff only. */
export type EnquiryDepositView = {
  status: string
  amount: number
  currency_code: string
  paid_at: string | null
  refund_due_at: string | null
  quoted: boolean
  refunded_at: string | null
  refund_reason: string | null
  refund_error?: string | null
}

export type EnquiryView = {
  id: string
  /** Null for staff, "" for partners, when there is no producer (the phone apps need text). */
  buyer_partner_id: string | null
  buyer_partner: PartnerRef | null
  title: string
  details: string | null
  quantity: number | null
  destination_country_code: string | null
  for_customer_name?: string | null
  for_customer_email?: string | null
  for_customer_phone?: string | null
  ship_to_address_1?: string | null
  ship_to_city?: string | null
  ship_to_postal_code?: string | null
  /** Who a supplier's quote on this request is addressed to (see `enquiryQuoteAddressing`). */
  quotes_go_to?: QuoteAddressedTo
  ship_to_address_2?: string | null
  ship_to_province?: string | null
  for_customer_company?: string | null
  for_customer_tax_id?: string | null
  /** A buyer sent it from the supplier's own shop; there is no producer. */
  from_shop: boolean
  wants_jyt_help: boolean
  lines: Omit<EnquiryLineRow, "position">[]
  files: EnquiryFile[]
  deposit: EnquiryDepositView | null
  status: EnquiryStatus
  created_by_type: EnquiryCreatorType
  created_at: Date | string
  updated_at: Date | string
  suppliers: Array<{
    id: string
    supplier_partner_id: string
    supplier_partner: PartnerRef | null
    status: EnquirySupplierStatus
    quote_id: string | null
  }>
  quotes: QuoteSummary[]
}

/** Who the caller is on this enquiry, or null — which every route turns into a 404. */
export function enquiryRoleFor(
  enquiry: Pick<EnquiryRow, "buyer_partner_id" | "suppliers">,
  partnerId: string | null | undefined
): EnquiryRole | null {
  if (!partnerId) return null
  if (enquiry.buyer_partner_id === partnerId) return "buyer"
  if ((enquiry.suppliers ?? []).some((s) => s.supplier_partner_id === partnerId)) {
    return "supplier"
  }
  return null
}

/** Trimmed, de-duplicated, empties dropped — in first-seen order. */
export function normaliseSupplierIds(ids: readonly string[] | null | undefined): string[] {
  const out: string[] = []
  for (const raw of ids ?? []) {
    const id = String(raw ?? "").trim()
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}

/**
 * The buyer can't be a supplier on its own enquiry. Returns the message for a
 * 400, or null when the set is fine.
 */
export function supplierSetProblem(
  buyerPartnerId: string | null,
  supplierIds: readonly string[]
): string | null {
  if (buyerPartnerId && supplierIds.includes(buyerPartnerId)) {
    return "The producer can't be invited as a supplier on its own enquiry."
  }
  return null
}

/**
 * The supplier set REPLACE rule.
 *
 * New ids become `invited` rows. A dropped id is removed ONLY while its row is
 * still `invited` with no quote — a quoted or declined row is the record of
 * what happened and stays, even when the admin no longer lists it.
 */
export function planSupplierSet(
  existing: readonly EnquirySupplierRow[],
  nextIds: readonly string[]
): { create: string[]; remove: string[]; keep: string[] } {
  const next = normaliseSupplierIds(nextIds)
  const have = new Map(existing.map((r) => [r.supplier_partner_id, r]))

  const create = next.filter((id) => !have.has(id))
  const remove: string[] = []
  const keep: string[] = []

  for (const row of existing) {
    if (next.includes(row.supplier_partner_id)) {
      keep.push(row.id)
    } else if (row.status === "invited" && !row.quote_id) {
      remove.push(row.id)
    } else {
      keep.push(row.id)
    }
  }
  return { create, remove, keep }
}

/**
 * May this supplier quote on this enquiry? Null when yes, else why not.
 * A declined supplier must be re-invited (by an admin) before quoting.
 */
export function supplierQuoteProblem(
  enquiry: Pick<EnquiryRow, "status"> | null,
  row: Pick<EnquirySupplierRow, "status"> | null
): string | null {
  if (!enquiry || !row) return "not_found"
  if (enquiry.status !== "open") return "This enquiry is no longer open for quotes."
  if (row.status !== "invited" && row.status !== "quoted") {
    return "You declined this enquiry, so you can't quote on it."
  }
  return null
}

/** May this supplier decline? Only while still invited. */
export function supplierDeclineProblem(
  enquiry: Pick<EnquiryRow, "status"> | null,
  row: Pick<EnquirySupplierRow, "status"> | null
): string | null {
  if (!enquiry || !row) return "not_found"
  if (row.status !== "invited") {
    return row.status === "declined"
      ? "You have already declined this enquiry."
      : "You have already quoted on this enquiry."
  }
  return null
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const iso = (v: unknown): string | null => {
  if (!v) return null
  const d = new Date(v as any)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** The line title the UIs show: "Pashmina shawl · Natural". */
export function quoteLineTitle(
  productTitle: string | null | undefined,
  variantTitle: string | null | undefined
): string {
  const p = (productTitle ?? "").trim()
  const v = (variantTitle ?? "").trim()
  if (p && v && v.toLowerCase() !== "default" && v.toLowerCase() !== "default variant" && v !== p) {
    return `${p} · ${v}`
  }
  return p || v || "Item"
}

/** One quote row (+ lines + variant info) → QuoteSummary. Money passes through as stored. */
export function shapeQuoteSummary(
  quote: any,
  opts: {
    status: string
    supplierName: string | null
    /** Computed by the loader; omitted = not accepted / unknown. */
    payment?: QuotePayment | null
    variants: Map<string, { product_title?: string | null; variant_title?: string | null; thumbnail?: string | null; product_id?: string | null }>
  }
): QuoteSummary {
  const lines = [...((quote?.lines ?? []) as any[])].sort(
    (a, b) => Number(a?.position ?? 0) - Number(b?.position ?? 0)
  )
  return {
    id: quote.id,
    partner_id: quote.partner_id,
    supplier_name: opts.supplierName,
    status: opts.status,
    currency_code: quote.currency_code,
    quoted_subtotal: num(quote.quoted_subtotal),
    quoted_freight: num(quote.quoted_freight),
    quoted_landed_total: num(quote.quoted_landed_total),
    ...quoteTaxAndGross(quote),
    expires_at: iso(quote.expires_at),
    accepted_cart_id: quote.accepted_cart_id ?? null,
    payment: opts.payment ?? null,
    addressed_to: quoteAddressedTo(quote),
    sent_to_name: quote.recipient_name ?? null,
    sent_to_email: quote.email_sent_to ?? null,
    email_sent_at: iso(quote.email_sent_at),
    viewed_at: iso(quote.viewed_at),
    ...(() => {
      const x = readQuoteExtras(quote.extras)
      return { extras: x.offered, accepted_extras: x.accepted }
    })(),
    lines: lines.map((l) => {
      const v = opts.variants.get(l.variant_id)
      return {
        variant_id: l.variant_id,
        product_id: l.product_id ?? v?.product_id ?? null,
        title: quoteLineTitle(v?.product_title, v?.variant_title),
        thumbnail: v?.thumbnail ?? null,
        quantity: Number(l.quantity ?? 0),
        quoted_unit_amount: num(l.quoted_unit_amount),
        quoted_subtotal: num(l.quoted_subtotal),
      }
    }),
  }
}

/**
 * Enquiry row → the response shape, FILTERED for the audience.
 *
 * - admin / buyer: every supplier row, every quote.
 * - supplier: its OWN row only, and only its own quote(s). Never anyone else's.
 */
export function shapeEnquiry(
  enquiry: EnquiryRow,
  opts: {
    audience: "admin" | EnquiryRole
    viewerPartnerId?: string | null
    partners: Map<string, PartnerRef>
    quotes: QuoteSummary[]
  }
): EnquiryView {
  const allRows = enquiry.suppliers ?? []
  let rows = allRows
  let quotes = opts.quotes

  if (opts.audience === "supplier") {
    const me = opts.viewerPartnerId ?? "__nobody__"
    rows = allRows.filter((r) => r.supplier_partner_id === me)
    const myQuoteIds = new Set(rows.map((r) => r.quote_id).filter(Boolean) as string[])
    quotes = opts.quotes.filter((q) => q.partner_id === me && myQuoteIds.has(q.id))
  }

  const producerId = enquiry.buyer_partner_id
  const staff = opts.audience === "admin"
  const deposit = enquiry.deposits?.[0] ?? null
  // The phone apps read `buyer_partner_id` and `buyer_partner.id` as text that
  // is always there, and show the name: with no producer, that is the buyer.
  const buyerRef = { id: "", name: enquiry.for_customer_name?.trim() || "A buyer on your shop", handle: null }

  return {
    id: enquiry.id,
    buyer_partner_id: producerId ?? (staff ? null : ""),
    buyer_partner: producerId ? opts.partners.get(producerId) ?? null : staff ? null : buyerRef,
    from_shop: !producerId,
    wants_jyt_help: enquiry.wants_jyt_help === true,
    ship_to_address_2: enquiry.ship_to_address_2 ?? null,
    ship_to_province: enquiry.ship_to_province ?? null,
    for_customer_company: enquiry.for_customer_company ?? null,
    for_customer_tax_id: enquiry.for_customer_tax_id ?? null,
    lines: [...(enquiry.lines ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((l) => ({
        id: l.id,
        product_id: l.product_id ?? null,
        variant_id: l.variant_id ?? null,
        title: l.title,
        variant_title: l.variant_title ?? null,
        options: Array.isArray(l.options) ? l.options : [],
        thumbnail: l.thumbnail ?? null,
        quantity: Number(l.quantity),
        note: l.note ?? null,
      })),
    files: Array.isArray(enquiry.files) ? enquiry.files : [],
    deposit: deposit
      ? {
          status: deposit.status,
          amount: Number(deposit.amount),
          currency_code: deposit.currency_code,
          paid_at: iso(deposit.paid_at),
          refund_due_at: iso(deposit.refund_due_at),
          quoted: deposit.quoted === true,
          refunded_at: iso(deposit.refunded_at),
          refund_reason: deposit.refund_reason ?? null,
          ...(staff ? { refund_error: deposit.refund_error ?? null } : {}),
        }
      : null,
    title: enquiry.title,
    details: enquiry.details ?? null,
    quantity: enquiry.quantity ?? null,
    destination_country_code: enquiry.destination_country_code ?? null,
    for_customer_name: enquiry.for_customer_name ?? null,
    for_customer_email: enquiry.for_customer_email ?? null,
    for_customer_phone: enquiry.for_customer_phone ?? null,
    ship_to_address_1: enquiry.ship_to_address_1 ?? null,
    ship_to_city: enquiry.ship_to_city ?? null,
    quotes_go_to: enquiryQuotesGoTo(enquiry),
    ship_to_postal_code: enquiry.ship_to_postal_code ?? null,
    status: enquiry.status,
    created_by_type: enquiry.created_by_type,
    created_at: enquiry.created_at,
    updated_at: enquiry.updated_at,
    suppliers: [...rows]
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .map((r) => ({
        id: r.id,
        supplier_partner_id: r.supplier_partner_id,
        supplier_partner: opts.partners.get(r.supplier_partner_id) ?? null,
        status: r.status,
        quote_id: r.quote_id ?? null,
      })),
    quotes,
  }
}

/**
 * The quote's buyer email/name, defaulted from the producer partner (#2856).
 * Owner admin first, then any admin with an email. Never guessed beyond that.
 */
export function pickPartnerContact(partner: any): { email: string | null; name: string | null } {
  const admins = ((partner?.admins ?? []) as any[]).filter(
    (a) => typeof a?.email === "string" && a.email.trim()
  )
  const owner = admins.find((a) => a?.role === "owner") ?? admins[0] ?? null
  const personName = owner
    ? [owner.first_name, owner.last_name].filter(Boolean).join(" ").trim() || null
    : null
  return {
    email: owner ? String(owner.email).trim().toLowerCase() : null,
    name: personName,
  }
}

/**
 * May this partner accept this quote through this enquiry? `"not_found"` for
 * every ownership miss (the route answers 404 — a stranger learns nothing),
 * a message for a real refusal, or null.
 *
 * All three must agree: the enquiry is mine, the quote answers THIS enquiry,
 * and the quote was made FOR me. A quote id from another enquiry, or one minted
 * for someone else, is not found — never "not yours".
 */
export function enquiryAcceptProblem(
  enquiry: Pick<EnquiryRow, "id" | "buyer_partner_id" | "status"> | null,
  quote: { enquiry_id?: string | null; buyer_partner_id?: string | null; status?: string } | null,
  partnerId: string | null | undefined
): "not_found" | string | null {
  if (!enquiry || !quote || !partnerId) return "not_found"
  if (enquiry.buyer_partner_id !== partnerId) return "not_found"
  if (quote.enquiry_id !== enquiry.id) return "not_found"
  // Addressed to the producer's customer: hers to accept from the emailed link.
  // The producer may know the quote exists (it answers their request), so this
  // is a refusal, not a 404.
  if (quote.status !== "draft" && quoteAddressedTo(quote) === "customer") {
    return "This quote went to your customer. They accept and pay it from the link in their email."
  }
  if (quote.buyer_partner_id !== partnerId) return "not_found"
  if (quote.status === "draft") return "not_found"
  if (enquiry.status === "cancelled") return "This enquiry was cancelled."
  return null
}
