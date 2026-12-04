/**
 * India Post CEPT international APIs: tariff, barcode issue, customs document
 * upload, booking.
 *
 * India Post sent no document for these, only sample curls (founder,
 * 2026-12-04). Everything below the samples was learned from the UAT server
 * that day, from the whitelisted Oracle box:
 *
 * - Tariff products: FGN_LETTER, FGN_SMALLPACKETS, FGN_PRINTEDPAPERS,
 *   FGN_BULKBAG, FGN_AIR_PARCEL, FGN_SP_DOCUMENT, FGN_SP_MERCHANDISE,
 *   INTL_APP_EPACKET (from the server's own 400).
 * - `POST /v1/label/create` is NOT a label: it ISSUES an article number
 *   (S10, e.g. EY020007612IN) plus a PNG of its barcode.
 * - `POST /v1/crm/document` is multipart. The file field is `document`, and
 *   `issue_expiry_date` is DD-MM-YYYY (Go layout 02-01-2006). Any
 *   document_type is accepted.
 * - Booking with the sample's bulk/child/contract ids → "contract is not
 *   active". The DOMESTIC test ids (3000064781 / 41585456) work.
 * - US destination: `sub_pieces[].htsus_code` is required, and a
 *   "US export undertaking document" must be uploaded first. Its
 *   document_type is NOT known yet (INVOICE, US_EXPORT_UNDERTAKING,
 *   EXPORT_UNDERTAKING, UNDERTAKING and US_UNDERTAKING were all refused).
 *   Ask India Post.
 * - UK and AU bookings succeed (201, status_cd "BK").
 */

import { IndiaPostApiError, describeFailure } from "./errors"

export const INTERNATIONAL_PRODUCTS = [
  "FGN_LETTER",
  "FGN_SMALLPACKETS",
  "FGN_PRINTEDPAPERS",
  "FGN_BULKBAG",
  "FGN_AIR_PARCEL",
  "FGN_SP_DOCUMENT",
  "FGN_SP_MERCHANDISE",
  "INTL_APP_EPACKET",
] as const
export type InternationalProduct = (typeof INTERNATIONAL_PRODUCTS)[number]

// ── Tariff ───────────────────────────────────────────────────────────────────

export type InternationalTariffInput = {
  product: InternationalProduct
  weight_grams: number
  /** ISO 3166-1 alpha-2, e.g. "US". */
  country_code: string
  source_pincode: string
  registration?: boolean
  /** Rupees insured; 0/undefined = no insurance. */
  insurance_value?: number
  advice_of_delivery?: boolean
  /** "AMS" (air) or "SAL" (surface-air lifted). */
  mode_of_transmission?: "AMS" | "SAL"
}

export function internationalTariffBody(i: InternationalTariffInput) {
  if (!Number.isInteger(i.weight_grams) || i.weight_grams < 1) {
    throw new Error(`India Post weights are whole grams ≥ 1, got ${i.weight_grams}`)
  }
  return {
    productType: i.product,
    weight: i.weight_grams,
    countryCode: i.country_code.toUpperCase(),
    registration: !!i.registration,
    insurance: !!i.insurance_value,
    insAmount: i.insurance_value ?? 0,
    adviceOfDelivery: !!i.advice_of_delivery,
    modeOfTransmission: i.mode_of_transmission ?? "AMS",
    sourcePincode: i.source_pincode,
  }
}

export type InternationalTariff = {
  product_code: string
  product_name: string
  country_code: string
  basic: number
  vas: number
  gst: number
  gst_type: string | null
  before_tax: number
  total: number
  raw: any
}

/** Answer shape: { statusCode, data: { success, productCode, basicTariff, vasCharges, taxCalculation, totalAmount } }. */
export function normalizeInternationalTariff(raw: any): InternationalTariff {
  const d = raw?.data
  if (!d || d.success !== true) return failure(raw, "International tariff refused")
  return {
    product_code: String(d.productCode ?? ""),
    product_name: String(d.productName ?? ""),
    country_code: String(d.countryCode ?? ""),
    basic: Number(d.basicTariff?.totalBasicPrice ?? 0),
    vas: Number(d.vasCharges?.total ?? 0),
    gst: Number(d.taxCalculation?.totalGst ?? 0),
    gst_type: d.taxCalculation?.gstType ?? null,
    before_tax: Number(d.totalBeforeTax ?? 0),
    total: Number(d.totalAmount ?? 0),
    raw,
  }
}

// ── Barcode issue ("label/create") ───────────────────────────────────────────

export type IssuedBarcode = { barcode: string; png_base64: string }

export function normalizeIssuedBarcode(raw: any): IssuedBarcode {
  const d = raw?.data
  if (raw?.success !== true || typeof d?.barcode !== "string") {
    return failure(raw, "Barcode issue refused")
  }
  return { barcode: d.barcode, png_base64: String(d.base64Image ?? "") }
}

// ── Customs documents ────────────────────────────────────────────────────────

export type CustomsDocumentInput = {
  article_number: string
  document_type: string
  document_number: string
  /** Any Date; sent as DD-MM-YYYY. */
  issue_expiry_date: Date
  issuer: string
  file: { name: string; content: Uint8Array; mime?: string }
  uploaded_by: string
  ip_address: string
  user_type?: string
  channel_type?: string
}

export function ddmmyyyy(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`
}

export function customsDocumentForm(i: CustomsDocumentInput): {
  form: FormData
  summary: Record<string, unknown>
} {
  const fields: Record<string, string> = {
    consignment_customer: "CUSTOMER",
    customer_article_id: i.article_number,
    document_type: i.document_type,
    document_number: i.document_number,
    issue_expiry_date: ddmmyyyy(i.issue_expiry_date),
    document_issuer_details: i.issuer,
    uploaded_by: i.uploaded_by,
    ip_address: i.ip_address,
    booking_user_type: i.user_type ?? "R",
    booking_channel_type: i.channel_type ?? "K",
  }
  const form = new FormData()
  // The server answers "http: no such file" for any other field name.
  form.append(
    "document",
    new Blob([new Uint8Array(i.file.content)], { type: i.file.mime ?? "application/pdf" }),
    i.file.name
  )
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  return {
    form,
    summary: { ...fields, document: `${i.file.name} (${i.file.content.length} bytes)` },
  }
}

// ── Booking ──────────────────────────────────────────────────────────────────

export type IntlParty = {
  name: string
  company?: string
  line1: string
  line2?: string
  line3?: string
  city: string
  state: string
  mobile: string
  email?: string
  kyc_reference?: string
  tax_reference?: string
}

export type IntlItem = {
  /** India HS (8 digits). */
  hs_code: string
  /** US HTSUS (10 digits); required when shipping to the US. */
  htsus_code?: string
  description: string
  quantity: number
  unit?: string
  /**
   * Item value in RUPEES. UAT compares sp_invoice_value_total (read as INR)
   * against the INR FOB value and refuses "Invoice value (140.00) should
   * always be greater than or equal to FOB value (11998.00)" when the invoice
   * is given in USD. So we send everything in INR.
   */
  value_inr: number
  weight_grams: number
  invoice_number: string
  /** DD-MM-YYYY */
  invoice_date: string
  sku?: string
}

export type InternationalBookingInput = {
  article_number: string
  product: InternationalProduct
  bulk_customer_id: number
  child_customer_id: number
  contract_id: number
  origin_pincode: number
  booking_office_id: number
  booking_office_name: string
  destination: { code: string; name: string }
  sender: IntlParty & { pincode: number; gst_no?: string; iec_code?: string }
  receiver: IntlParty & { zipcode: string }
  weight_grams: number
  length_cm: number
  breadth_cm: number
  height_cm: number
  declared_value: number
  items: IntlItem[]
  /** Who books, as India Post knows them (sample: "10256468"). */
  created_by: string
  ip_address: string
  reference: string
  transport?: "AMS" | "SAL"
  /** Any other sample field to override as-is. */
  extra?: Record<string, unknown>
}

export function validateInternationalBooking(b: InternationalBookingInput): string[] {
  const errs: string[] = []
  if (!b.items.length) errs.push("At least one item (sub_piece) is required")
  if (b.destination.code.toUpperCase() === "US") {
    b.items.forEach((it, i) => {
      if (!/^\d{10}$/.test(it.htsus_code ?? "")) {
        errs.push(`sub_pieces[${i}].htsus_code is required for US shipments (10 digits)`)
      }
    })
  }
  b.items.forEach((it, i) => {
    if (!/^\d{8}$/.test(it.hs_code)) errs.push(`sub_pieces[${i}].hs_cd must be 8 digits`)
    if (!(it.value_inr > 0)) errs.push(`sub_pieces[${i}] value_inr must be > 0`)
  })
  if (!Number.isInteger(b.weight_grams) || b.weight_grams < 1) {
    errs.push("physical_weight must be whole grams ≥ 1")
  }
  return errs
}

/** The sample payload's shape, filled from typed input. */
export function buildInternationalBooking(b: InternationalBookingInput): Record<string, unknown> {
  const vol = Math.round(((b.length_cm * b.breadth_cm * b.height_cm) / 5000) * 1000)
  const common = {
    created_by: b.created_by,
    ip_address_bkg: b.ip_address,
    user_type_cd: "R",
    channel_type_cd: "K",
  }
  return {
    origin: b.origin_pincode,
    destination_ccode: b.destination.code.toUpperCase(),
    destination_cname: b.destination.name,
    mail_type_cd: b.product,
    mail_class_cd: "C",
    mail_transport_type_code: b.transport ?? "SAL",
    mail_nature_type_cd: "11",
    booking_type_cd: "COM",
    bulk_customer_id: b.bulk_customer_id,
    child_customer_id: b.child_customer_id,
    contract_id: b.contract_id,
    physical_weight: b.weight_grams,
    mail_shape_cd: "NROL",
    dimension_length: b.length_cm,
    dimension_breadth: b.breadth_cm,
    dimension_height: b.height_cm,
    volumetric_weight: vol,
    charged_weight: Math.max(b.weight_grams, vol),
    declared_value: b.declared_value,
    priority_flag: false,
    non_dely_instns_cd: "A",
    sender_name: b.sender.name,
    sender_company_name: b.sender.company ?? "",
    sender_addrline1: b.sender.line1,
    sender_addrline2: b.sender.line2 ?? "",
    sender_addrline3: b.sender.line3 ?? "",
    sender_city: b.sender.city,
    sender_state: b.sender.state,
    sender_country_name: "India",
    sender_country_code: "IN",
    sender_email_id: b.sender.email ?? "",
    sender_alt_contact_no: b.sender.mobile,
    sender_kyc_reference: b.sender.kyc_reference ?? "",
    sender_tax_reference: b.sender.tax_reference ?? "",
    sender_pincode: b.sender.pincode,
    sender_mobile_no: Number(b.sender.mobile),
    sender_gst_no: b.sender.gst_no ?? "",
    iec_code: b.sender.iec_code ?? "",
    receiver_name: b.receiver.name,
    receiver_company_name: b.receiver.company ?? "",
    receiver_addrline1: b.receiver.line1,
    receiver_addrline2: b.receiver.line2 ?? "",
    receiver_addrline3: b.receiver.line3 ?? "",
    receiver_city: b.receiver.city,
    receiver_state: b.receiver.state,
    receiver_country: b.destination.name,
    receiver_country_code: b.destination.code.toUpperCase(),
    receiver_zipcode: b.receiver.zipcode,
    receiver_email_id: b.receiver.email ?? "",
    receiver_alt_contact_no: b.receiver.mobile,
    receiver_kyc_reference: b.receiver.kyc_reference ?? "",
    receiver_tax_reference: b.receiver.tax_reference ?? "",
    receiver_mobile_no: Number(String(b.receiver.mobile).replace(/\D/g, "")),
    pbe_type_cd: "PBE-I",
    pbe_bank_ref: "",
    upload_doc_inv_count: 0,
    upload_doc_cert_count: 0,
    upload_doc_lic_count: 0,
    declaration1: true,
    declaration2: true,
    declaration3: true,
    declaration4: true,
    selffiling_cusbroker: false,
    article_number: b.article_number,
    bkg_ref_id: b.reference,
    office_id_bkg: b.booking_office_id,
    origin_office_name: b.booking_office_name,
    status_cd: "PC",
    subpiece_count: b.items.length,
    pod_ack_charge: 0,
    ...common,
    sub_pieces: b.items.map((it, i) => ({
      hs_cd: it.hs_code,
      cth_cd: it.hs_code,
      ...(it.htsus_code ? { htsus_code: it.htsus_code } : {}),
      hs_description: it.description,
      sp_unit_cd: it.unit ?? "PIECES",
      office_id_bkg: b.booking_office_id,
      article_number: b.article_number,
      sp_count: it.quantity,
      sp_invoice_value_total: it.value_inr,
      sp_asbl_fob_value: it.value_inr,
      sp_weight_total: it.weight_grams,
      sp_weight_nett: it.weight_grams,
      sp_inv_currency_cd: "INR",
      sp_inv_currency_exchrate: 1,
      sp_asbl_value_inr: it.value_inr,
      sp_asbl_currency_cd: "INR",
      sp_asbl_currency_exchrate: 1,
      sp_origin_country_cd: "IN",
      sp_comm_invoice_no: it.invoice_number,
      sp_comm_invoice_date: it.invoice_date,
      sp_tax_invoice_no: it.invoice_number,
      sp_tax_invoice_date: it.invoice_date,
      sp_invoice_lsn: i + 1,
      ecommerce_sku: it.sku ?? "",
      ecommerce_url: "",
      ecommerce_paytranid: "",
      tax_payment_channel_source: "aggregator",
      tax_payment_mode_cd: "oth-c",
      cess_rate: 0,
      cess_amount: 0,
      compensation_cess_rate: 0,
      compensation_cess_amount: 0,
      ...common,
    })),
    ...(b.extra ?? {}),
  }
}

export type InternationalBooking = {
  article_number: string
  pbe_no: number | null
  status: string
  base_tariff: number
  gst: number
  total: number
  raw: any
}

/** 201 → { data: { Article: { article_number, pbe_no, status_cd:"BK", base_tariff, cgst, sgst, total_tariff } } }. */
export function normalizeInternationalBooking(raw: any): InternationalBooking {
  const a = raw?.data?.Article
  if (raw?.success !== true || !a) return failure(raw, "International booking refused")
  return {
    article_number: String(a.article_number),
    pbe_no: a.pbe_no ?? null,
    status: String(a.status_cd ?? ""),
    base_tariff: Number(a.base_tariff ?? 0),
    gst: Number(a.cgst ?? 0) + Number(a.sgst ?? 0) + Number(a.igst ?? 0),
    total: Number(a.total_tariff ?? 0),
    raw,
  }
}

function failure(raw: any, fallback: string): never {
  throw new IndiaPostApiError(describeFailure(raw) ?? fallback, raw?.status_code ?? null, raw)
}

// ── Destination duty estimates (DDP) ─────────────────────────────────────────
//
// Two calls India Post shared as curls (2026-12-04), both checked on UAT:
// - US: POST /v1/external/export-tariff-us → { data: { export_duty_inr } }.
//   Our ₹12,000 wool shawl (HS 62142010) → ₹2,003.21.
// - EU: POST /v1/tariff/eu-export. With is_ioss true → duties/fees/surcharge
//   in INR and the destination currency. With is_ioss false it answers 200 with
//   NO success flag: { ddp_ddu: "ddu", message: "DDP is not supported for
//   destination DE with Non-IOSS shipments; will be booked as DAP (DDU)" }.

export type DutyItem = {
  hs_code: string
  description: string
  quantity: number
  weight_grams: number
  value_inr: number
}

export type DutyQuoteInput = {
  destination_code: string
  /** EU only: the product the parcel will travel as. */
  product?: InternationalProduct
  weight_grams: number
  length_cm: number
  breadth_cm: number
  height_cm: number
  declared_value_inr: number
  items: DutyItem[]
  /** EU only: whether the parcel goes under an IOSS number (VAT prepaid). */
  ioss?: boolean
  /**
   * EU + IOSS: whose IOSS number. UAT refuses Germany without it:
   * 'ioss_provider is required for destination DE. Accepted values:
   * "indiapost" (India Post IOSS) or "seller" (seller's own IOSS).'
   * Defaults to India Post's — we have no IOSS number of our own.
   */
  ioss_provider?: "indiapost" | "seller"
  sender: { name: string; line1: string; line2?: string; city: string; state: string; pincode: number }
  receiver: { name: string; line1: string; line2?: string; city: string; state: string; zipcode: string }
}

export function usDutyBody(q: DutyQuoteInput) {
  return {
    physical_weight: q.weight_grams,
    declared_value: q.declared_value_inr,
    dimension_length: q.length_cm,
    dimension_height: q.height_cm,
    dimension_width: q.breadth_cm,
    dimension_breadth: q.breadth_cm,
    sub_pieces: q.items.map((i) => ({
      hs_description: i.description,
      hs_code: i.hs_code,
      sp_weight_total: i.weight_grams,
      sp_asbl_value_inr: i.value_inr,
      sp_count: i.quantity,
    })),
    countryList: ["US"],
    sender_name: q.sender.name,
    sender_addrline1: q.sender.line1,
    sender_addrline2: q.sender.line2 ?? "",
    sender_addrline3: "",
    sender_city: q.sender.city,
    sender_state: q.sender.state,
    sender_pincode: q.sender.pincode,
    receiver_name: q.receiver.name,
    receiver_addrline1: q.receiver.line1,
    receiver_addrline2: q.receiver.line2 ?? "",
    receiver_addrline3: "",
    receiver_city: q.receiver.city,
    receiver_state: q.receiver.state,
    receiver_zipcode: q.receiver.zipcode,
    mail_nature_type_cd: "11",
  }
}

export function euDutyBody(q: DutyQuoteInput) {
  return {
    physical_weight: q.weight_grams,
    destination_ccode: q.destination_code.toUpperCase(),
    mail_nature_type_cd: "11",
    mail_type_cd: q.product ?? "INTL_APP_EPACKET",
    mail_shape_cd: "NROL",
    dimension_length: q.length_cm,
    dimension_breadth: q.breadth_cm,
    dimension_height: q.height_cm,
    is_ioss: !!q.ioss,
    ...(q.ioss ? { ioss_provider: q.ioss_provider ?? "indiapost" } : {}),
    declared_value: q.declared_value_inr,
    sender_name: q.sender.name,
    sender_addrline1: q.sender.line1,
    sender_addrline2: q.sender.line2 ?? "",
    sender_city: q.sender.city,
    sender_state: q.sender.state,
    sender_pincode: q.sender.pincode,
    receiver_name: q.receiver.name,
    receiver_addrline1: q.receiver.line1,
    receiver_addrline2: q.receiver.line2 ?? "",
    receiver_city: q.receiver.city,
    receiver_state: q.receiver.state,
    receiver_zipcode: q.receiver.zipcode,
    countryList: [],
    sub_pieces: q.items.map((i) => ({
      hs_code: i.hs_code,
      hs_description: i.description,
      sp_weight_total: i.weight_grams,
      sp_invoice_value_inr: i.value_inr,
      sp_count: i.quantity,
    })),
  }
}

export type DutyQuote = {
  /** false = duties can't be prepaid; the buyer pays on arrival (DAP/DDU). */
  ddp: boolean
  duty_inr: number | null
  breakdown_inr?: { duties: number; taxes: number; fees: number; surcharge: number }
  destination_currency?: { code: string; total: number }
  message: string | null
  raw: any
}

export function normalizeUsDuty(raw: any): DutyQuote {
  if (raw?.success !== true || typeof raw?.data?.export_duty_inr !== "number") {
    return failure(raw, "US duty estimate refused")
  }
  return { ddp: true, duty_inr: raw.data.export_duty_inr, message: null, raw }
}

export function normalizeEuDuty(raw: any): DutyQuote {
  if (raw?.ddp_ddu === "ddu") {
    return { ddp: false, duty_inr: null, message: raw.message ?? null, raw }
  }
  const inr = raw?.data?.inr
  if (raw?.success !== true || !inr) return failure(raw, "EU duty estimate refused")
  const dest = raw.data.dest_currency
  return {
    ddp: true,
    duty_inr: Number(inr.export_duty_inr),
    breakdown_inr: {
      duties: Number(inr.ed_duties ?? 0),
      taxes: Number(inr.ed_taxes ?? 0),
      fees: Number(inr.ed_fees ?? 0),
      surcharge: Number(inr.ed_surcharge ?? 0),
    },
    destination_currency: dest
      ? { code: String(dest.llc_currency), total: Number(dest.llc_charges ?? 0) }
      : undefined,
    message: null,
    raw,
  }
}
