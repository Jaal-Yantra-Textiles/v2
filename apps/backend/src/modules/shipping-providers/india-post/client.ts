/**
 * India Post CEPT customer API client ("beextcustomer").
 *
 * Built from India Post's "Domestic Customer Integration approach document"
 * (updated 14.10.2026) and checked against live UAT answers from the
 * whitelisted Oracle box on 2026-12-04 (#2436). Where the doc and the server
 * disagree, the server wins and the comment says so.
 *
 * Covers: login (15-min token, re-login, no refresh endpoint), pincode search,
 * the five tariff products, JSON and file bulk booking, domestic label PDF,
 * bulk tracking, and normalising a webhook event.
 *
 * The test API only answers whitelisted IPs. Inject `fetchImpl` to route it
 * (the UAT runner tunnels through the Oracle box).
 *
 * Production only answers from India, so there we go through our own relay
 * (`relayKey`): it signs in for us, and this process never holds the password.
 */

import { IndiaPostApiError, describeFailure } from "./errors"
import {
  CustomsDocumentInput,
  DutyQuote,
  DutyQuoteInput,
  InternationalBooking,
  InternationalBookingInput,
  InternationalProduct,
  InternationalTariff,
  InternationalTariffInput,
  IssuedBarcode,
  buildInternationalBooking,
  customsDocumentForm,
  euDutyBody,
  internationalTariffBody,
  normalizeEuDuty,
  normalizeInternationalBooking,
  normalizeInternationalTariff,
  normalizeIssuedBarcode,
  normalizeUsDuty,
  usDutyBody,
} from "./international"

export { IndiaPostApiError, describeFailure }

export const INDIA_POST_UAT_BASE_URL = "https://test.cept.gov.in/beextcustomer"

export type FetchLike = (url: string, init?: any) => Promise<FetchResponseLike>
export type FetchResponseLike = {
  ok: boolean
  status: number
  headers?: { get(name: string): string | null }
  text(): Promise<string>
  arrayBuffer(): Promise<ArrayBuffer>
}

/** One HTTP exchange, as handed to `onCall`. Secrets are already redacted. */
export type IndiaPostCallRecord = {
  method: string
  url: string
  request_body?: unknown
  started_at: string
  finished_at: string
  duration_ms: number
  http_status: number | null
  content_type: string | null
  response_body?: unknown
  error?: string
}

export type IndiaPostOptions = (
  | { username: string; password: string; relayKey?: undefined }
  /** Our relay's key. `baseUrl` is then the relay's, and there is no sign-in. */
  | { relayKey: string; username?: undefined; password?: undefined }
) & {
  baseUrl?: string
  /** Give up on a call after this long. A booking gets its own, longer time. */
  timeoutMs?: number
  fetchImpl?: FetchLike
  now?: () => number
  onCall?: (record: IndiaPostCallRecord) => void
}


// ── Tariffs ──────────────────────────────────────────────────────────────────

export type TariffProduct =
  | "SP" // Speed Post; the server answers SP_INLAND_DOC (<500 g) or SP_INLAND_PARCEL
  | "BP" // Business Parcel
  | "24_SPEEDPOST_DOC"
  | "48_SPEEDPOST_DOC"
  | "24_SPP_PARSPL"

export type TariffInput = {
  product: TariffProduct
  /** Whole grams. The API refuses decimals. */
  weight_grams: number
  source_pincode: string
  destination_pincode: string
  length_cm?: number
  width_cm?: number
  height_cm?: number
  /** Declared value to insure, in rupees. 0 = none. */
  insurance_value?: number
  /** Speed Post only. */
  proof_of_delivery?: boolean
  /** 24/48 DOC and PARSPL: 8-digit office ids from pincode search. */
  source_office_id?: string
  destination_office_id?: string
  registered?: boolean
  otp?: boolean
  acknowledgement?: boolean
  /** PARSPL only. */
  cod_value?: number
}

export type Tariff = {
  product_code: string
  chargeable_weight_grams: number | null
  base_tariff: number
  total_tax: number
  final_amount: number
  currency: string
  delivery_type: string | null
  raw: any
}

const bool = (v?: boolean) => (v ? "TRUE" : "FALSE")

/** Path + query for a tariff product. Exact param names and casing per the doc. */
export function tariffRequest(input: TariffInput): {
  path: string
  query: Record<string, string>
} {
  const weight = assertWholeGrams(input.weight_grams)
  const base: Record<string, string> = {
    "product-code": input.product,
    weight: String(weight),
    "source-pincode": input.source_pincode,
    "destination-pincode": input.destination_pincode,
  }
  const dims = {
    length: String(input.length_cm ?? 0),
    width: String(input.width_cm ?? 0),
    height: String(input.height_cm ?? 0),
  }
  const ins = String(input.insurance_value ?? 0)
  const offices = () => {
    if (!input.source_office_id || !input.destination_office_id) {
      throw new Error(
        `${input.product} tariff needs source_office_id and destination_office_id (pincode search)`
      )
    }
    return {
      "source-office-id": input.source_office_id,
      "destination-office-id": input.destination_office_id,
    }
  }
  const vas = {
    REG: bool(input.registered),
    OTP: bool(input.otp),
    ACK: bool(input.acknowledgement),
  }

  switch (input.product) {
    case "SP":
      // Upper-case INS here only; every other product uses lower-case `ins`.
      return {
        path: "/v1/speed-post/tariffs",
        query: {
          ...base,
          ...dims,
          INS: ins,
          POD: input.proof_of_delivery ? "YES" : "NO",
        },
      }
    case "BP":
      return {
        path: "/v1/business-parcel-tariff/calculate",
        query: { ...base, ...dims, ins },
      }
    case "24_SPEEDPOST_DOC":
    case "48_SPEEDPOST_DOC":
      return {
        path: "/v1/ddd-ndd-tariff/calculate",
        query: { ...base, ...offices(), ins, ...vas },
      }
    case "24_SPP_PARSPL":
      return {
        path: "/v1/parspl-tariff/calculate",
        query: {
          ...base,
          ...dims,
          ...offices(),
          ins,
          ...vas,
          COD: input.cod_value ? "TRUE" : "FALSE",
          CODVALUE: String(input.cod_value ?? 0),
        },
      }
  }
}

export function normalizeTariff(raw: any): Tariff {
  if (!raw || raw.success !== true) {
    throw new IndiaPostApiError(describeFailure(raw) ?? "Tariff refused", null, raw)
  }
  return {
    product_code: String(raw.product_code ?? ""),
    chargeable_weight_grams:
      typeof raw.chargeable_weight === "number" ? raw.chargeable_weight : null,
    base_tariff: Number(raw.base_tariff ?? raw.price ?? 0),
    total_tax: Number(raw.total_tax ?? 0),
    final_amount: Number(raw.final_amount ?? 0),
    currency: String(raw.currency ?? "INR"),
    delivery_type: raw.delivery_type ?? null,
    raw,
  }
}

// ── Pincode / offices ────────────────────────────────────────────────────────

export type PostOffice = {
  pincode: number
  office_name: string
  office_id: string
  office_type_code: string
  delivery_office_flag: boolean
  state_name?: string
  city_name?: string
  [k: string]: unknown
}

/**
 * Offices that may be named as the pickup/drop-off office in a booking:
 * `delivery_office_flag` true AND not a branch office (doc rule). For
 * Dharamshala 176215 that is only "IDC DHARAMSALA" (18840004), not the HO.
 */
export function bookableOffices(offices: PostOffice[]): PostOffice[] {
  return offices.filter(
    (o) => o.delivery_office_flag === true && o.office_type_code !== "BPO"
  )
}

// ── Booking ──────────────────────────────────────────────────────────────────

export type ArticleType =
  | "SP_INLAND_DOC"
  | "SP_INLAND_PARCEL"
  | "BUSINESS_PARCEL"
  | "24_SPEEDPOST_DOC"
  | "24_SPP_PARSPL"
  | "48_SPEEDPOST_DOC"

/**
 * The only pickup slots UAT accepts. The doc never lists them; the server's
 * own error does ("Pickup schedule slot must be one of 10:00-13:00, 13:00-16:00").
 */
export const PICKUP_SLOTS = ["10:00-13:00", "13:00-16:00"] as const
export type PickupSlot = (typeof PICKUP_SLOTS)[number]

/** "2026-12-30" + "13:00-16:00" → "12/30/2026 01:00:00 PM", the only format booking takes. */
export function pickupScheduleDate(day: string, slot: PickupSlot): string {
  const [y, m, d] = day.split("-")
  const hour = Number(slot.slice(0, 2))
  return `${m}/${d}/${y} ${String(hour % 12 || 12).padStart(2, "0")}:${slot.slice(3, 5)}:00 ${hour < 12 ? "AM" : "PM"}`
}

/** What each article may measure and weigh: [min, max] in cm, and grams. */
const DOC_SIZE = { weight: [1, 500], length: [1, 42], breadth: [1, 29], height: [1, 2] } as const
const PARCEL_SIZE = { weight: [1, 35_000], length: [14, 150], breadth: [9, 150], height: [1, 150] } as const
export const ARTICLE_SIZES = {
  SP_INLAND_DOC: DOC_SIZE,
  "24_SPEEDPOST_DOC": DOC_SIZE,
  "48_SPEEDPOST_DOC": DOC_SIZE,
  SP_INLAND_PARCEL: PARCEL_SIZE,
  BUSINESS_PARCEL: PARCEL_SIZE,
  "24_SPP_PARSPL": PARCEL_SIZE,
} as const

/** Why India Post would refuse this size, one line per problem. */
export function sizeProblems(
  type: ArticleType,
  s: { weight_grams: number; length_cm?: number; breadth_cm?: number; height_cm?: number }
): string[] {
  const limits = ARTICLE_SIZES[type]
  const range = (label: string, v: number | undefined, [min, max]: readonly [number, number], unit: string) =>
    typeof v === "number" && v >= min && v <= max ? [] : [`${label} must be ${min} to ${max} ${unit}`]
  return [
    ...range("Weight", s.weight_grams, limits.weight, "g"),
    ...range("Length", s.length_cm, limits.length, "cm"),
    ...range("Breadth", s.breadth_cm, limits.breadth, "cm"),
    ...range("Height", s.height_cm, limits.height, "cm"),
  ]
}

export type ArticleParty = {
  name: string
  company?: string
  line1: string
  line2?: string
  city: string
  state: string
  pincode: string
  mobile: string
  email?: string
}

export type ArticleInput = {
  bulk_customer_id: string
  contract_id: string
  barcode: string
  article_type: ArticleType
  mode: "PICKUP" | "DROPOFF"
  /** 8-digit office id of the pickup / drop-off office. */
  office_id: string
  weight_grams: number
  length_cm?: number
  breadth_cm?: number
  height_cm?: number
  shape?: string
  sender: ArticleParty
  receiver: ArticleParty
  /** Required when mode is PICKUP. */
  pickup?: ArticleParty & { schedule_date: string; schedule_slot: PickupSlot }
  drop_off_pincode?: string
  insurance?: { type: string; value: number }
  cod_value?: number
  ack?: boolean
  reg?: boolean
  /** Forced TRUE for 24_SPP_PARSPL (doc rule). */
  otp?: boolean
  reference?: string
}

/**
 * Every key of the doc's sample article, in its order. The API was built
 * against this exact shape; send all of them, blanks included.
 */
export function buildArticle(a: ArticleInput): Record<string, unknown> {
  const p = a.pickup
  const isPickup = a.mode === "PICKUP"
  const dim = (v?: number) => (v === undefined ? "" : String(v))
  return {
    bulk_customer_id: a.bulk_customer_id,
    contract_id: a.contract_id,
    barcode_no: a.barcode,
    pickup_or_dropoff: a.mode,
    pickup_dropoff_office_id: Number(a.office_id),
    article_type: a.article_type,
    physical_weight: assertWholeGrams(a.weight_grams),
    shape_of_article: a.shape ?? (a.article_type.endsWith("_DOC") ? "DOC" : "NROL"),
    length: dim(a.length_cm),
    breadth_diameter: dim(a.breadth_cm),
    height: dim(a.height_cm),
    priority_flag: "",
    delivery_instruction: "",
    delivery_slot: "",
    instruction_rts: "",
    sender_name: a.sender.name,
    sender_company: a.sender.company ?? "",
    sender_add_line_1: a.sender.line1,
    sender_add_line_2: a.sender.line2 ?? "",
    sender_city: a.sender.city,
    sender_state: a.sender.state,
    sender_pincode: a.sender.pincode,
    sender_emailid: a.sender.email ?? "",
    sender_alt_contact: "",
    sender_kyc: "",
    sender_tax_reference: "",
    receiver_name: a.receiver.name,
    receiver_company: a.receiver.company ?? "",
    receiver_add_line_1: a.receiver.line1,
    receiver_add_line_2: a.receiver.line2 ?? "",
    receiver_city: a.receiver.city,
    receiver_state: a.receiver.state,
    receiver_pincode: a.receiver.pincode,
    receiver_emailid: a.receiver.email ?? "",
    receiver_alt_contact: "",
    receiver_kyc: "",
    receiver_tax_reference: "",
    alt_address_flag: "FALSE",
    pickup_address_flag: bool(isPickup),
    drop_off_pincode: isPickup ? "" : a.drop_off_pincode ?? a.sender.pincode,
    sender_mobile_no: a.sender.mobile,
    receiver_mobile_no: a.receiver.mobile,
    prepayment_code: "",
    value_of_prepayment: 0,
    codr_cod: a.cod_value ? "COD" : "",
    value_for_codr_cod: a.cod_value ? String(a.cod_value) : "",
    insurance_type: a.insurance?.type ?? "",
    value_of_insurance: a.insurance?.value ?? 0,
    ack: bool(a.ack),
    reg: bool(a.reg),
    otp: bool(a.article_type === "24_SPP_PARSPL" ? true : a.otp),
    bulk_reference: a.reference ?? "",
    pickup_address_id: "",
    pickup_addressee_name: p?.name ?? "",
    pickup_company_name: p?.company ?? "",
    pickup_address_line1: p?.line1 ?? "",
    pickup_address_line2: p?.line2 ?? "",
    pickup_address_line3: "",
    pickup_city: p?.city ?? "",
    pickup_state: p?.state ?? "",
    pickup_pincode: p?.pincode ?? "",
    pickup_email_id: p?.email ?? "",
    pickup_alt_contact_no: "0",
    pickup_mobile_no: p?.mobile ?? "0",
    pickup_schedule_slot: p?.schedule_slot ?? "",
    pickup_schedule_date: p?.schedule_date ?? "",
    alt_addressee_name: "",
    alt_company_name: "",
    alt_address_line1: "",
    alt_address_line2: "",
    alt_address_line3: "",
    alt_city: "",
    alt_state: "",
    alt_pincode: "",
    alt_email_id: "",
    alt_contact_no: "0",
    alt_alternate_mobile_no: "",
  }
}

/**
 * The doc's article validation rules, checked before we spend a barcode.
 * Messages match India Post's own wording where the doc gives one.
 */
export function validateArticle(a: ArticleInput): string[] {
  const errs: string[] = []
  const len = (label: string, v: string | undefined, required = false) => {
    if (!v) {
      if (required) errs.push(`${label} is required`)
      return
    }
    if (v.length < 3 || v.length > 80) {
      errs.push(`${label} must be between 3 and 80 characters`)
    }
  }
  const pin = (label: string, v: string) => {
    if (!/^\d{6}$/.test(v)) errs.push(`${label} must be exactly 6 digits`)
  }
  const mobile = (label: string, v: string) => {
    if (!/^[6-9]\d{9}$/.test(v)) {
      errs.push(`${label} must be 10 digits starting with 6, 7, 8 or 9`)
    }
  }

  if (!a.barcode || a.barcode.length < 5 || a.barcode.length > 50) {
    errs.push("Barcode number must be between 5 and 50 characters")
  }
  if (!Number.isInteger(a.weight_grams) || a.weight_grams < 1 || a.weight_grams > 35000) {
    errs.push("Physical weight must be a whole number between 1 and 35000 grams")
  }
  if (!/^\d{8}$/.test(a.office_id)) {
    errs.push(
      `${a.mode === "PICKUP" ? "Pickup" : "Dropoff"} Officeid must be exactly 8 digits`
    )
  }
  len("sender name", a.sender.name, true)
  len("sender add line 1", a.sender.line1)
  len("sender city", a.sender.city)
  len("sender state", a.sender.state)
  pin("Sender pincode", a.sender.pincode)
  mobile("Sender mobile number", a.sender.mobile)
  len("receiver name", a.receiver.name, true)
  len("receiver add line 1", a.receiver.line1)
  len("receiver city", a.receiver.city)
  len("receiver state", a.receiver.state)
  pin("Receiver pincode", a.receiver.pincode)
  mobile("Receiver mobile number", a.receiver.mobile)

  if (a.mode === "PICKUP") {
    const p = a.pickup
    if (!p) {
      errs.push("Pickup address, date and slot are required when pickup_or_dropoff is PICKUP")
    } else {
      len("pickup addressee name", p.name, true)
      len("pickup address line1", p.line1, true)
      len("pickup city", p.city, true)
      len("pickup state", p.state, true)
      pin("Pickup pincode", p.pincode)
      mobile("Pickup mobile number", p.mobile)
      if (!p.schedule_date) errs.push("Pickup schedule date is required when pickup_or_dropoff is PICKUP")
      if (!p.schedule_slot) {
        errs.push("Pickup schedule slot is required when pickup_or_dropoff is PICKUP")
      } else if (!PICKUP_SLOTS.includes(p.schedule_slot)) {
        errs.push(`Pickup schedule slot must be one of ${PICKUP_SLOTS.join(", ")}`)
      }
    }
  }

  // Booking refuses a parcel without its measurements. Said before a tracking
  // number is spent on it.
  errs.push(...sizeProblems(a.article_type, a))
  return errs
}

export type BookingOutcome = {
  barcode: string
  ok: boolean
  tariff: number | null
  errors: string[]
}

export type BookingResult = {
  batch_id: string | null
  outcomes: BookingOutcome[]
  /** Only true when EVERY article was accepted. */
  all_booked: boolean
  raw: any
}

/**
 * The API answers `success: true` even when some articles were rejected; the
 * truth is in `valid_articles` / `error_articles`. Never read the top flag.
 */
export function summariseBooking(raw: any): BookingResult {
  const valid: any[] = Array.isArray(raw?.valid_articles) ? raw.valid_articles : []
  const bad: any[] = Array.isArray(raw?.error_articles) ? raw.error_articles : []
  const outcomes: BookingOutcome[] = [
    ...valid.map((v) => ({
      barcode: String(v.barcode_no),
      ok: true,
      tariff: typeof v.calculated_tariff === "number" ? v.calculated_tariff : null,
      errors: [],
    })),
    ...bad.map((e) => ({
      barcode: String(e.barcode_no),
      ok: false,
      tariff: null,
      errors: Array.isArray(e.errors) ? e.errors.map(String) : [],
    })),
  ]
  return {
    batch_id: raw?.batch_id ?? null,
    outcomes,
    all_booked: raw?.success === true && bad.length === 0 && valid.length > 0,
    raw,
  }
}

// ── Label ────────────────────────────────────────────────────────────────────

/** Domestic label request, the doc's sample keys. Sent as a one-element array. */
export type LabelInput = Record<string, unknown> & {
  customer_id: number
  barcode_no: string
  destination_pin: string
  booking_datetime: string // DD-MM-YYYY HH:mm:ss
}

/** DD-MM-YYYY HH:mm:ss in IST, the label's `booking_datetime` format. */
export function istLabelDateTime(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60_000)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(ist.getUTCDate())}-${p(ist.getUTCMonth() + 1)}-${ist.getUTCFullYear()} ${p(
    ist.getUTCHours()
  )}:${p(ist.getUTCMinutes())}:${p(ist.getUTCSeconds())}`
}

// ── Tracking + webhook ───────────────────────────────────────────────────────

export type TrackingEvent = {
  barcode: string
  occurred_at: string | null
  event: string
  office: string | null
  remarks: string | null
  /** On its way back to the sender. */
  returning?: boolean
}

export function normalizeTracking(raw: any): {
  barcode: string
  status: string | null
  events: TrackingEvent[]
}[] {
  const rows: any[] = Array.isArray(raw?.data) ? raw.data : []
  return rows.map((r) => {
    const barcode = String(r?.booking_details?.article_number ?? "")
    const events: TrackingEvent[] = (Array.isArray(r?.tracking_details)
      ? r.tracking_details
      : []
    ).map((t: any) => ({
      barcode,
      occurred_at: istToIso(t?.date, t?.time),
      event: String(t?.event ?? ""),
      office: t?.office ?? null,
      remarks: t?.remarks ?? null,
      ...(t?.rts === true ? { returning: true } : {}),
    }))
    return { barcode, status: r?.del_status?.del_status ?? null, events }
  })
}

/** One pushed webhook event → the same TrackingEvent shape. */
export function normalizeWebhookEvent(body: any): TrackingEvent & {
  event_code: string | null
  non_delivery_reason: string | null
} {
  return {
    barcode: String(body?.article_number ?? ""),
    occurred_at: istToIso(body?.event_date, body?.event_time),
    event: String(body?.event_description ?? body?.event_code ?? ""),
    event_code: body?.event_code ?? null,
    office: body?.event_office_name ?? null,
    remarks: null,
    non_delivery_reason: body?.non_delivery_reason || null,
  }
}

/**
 * India Post's date and time, India time, as an ISO instant. Dates come as
 * YYYY-MM-DD, DD-MM-YYYY or (production tracking) "2026-09-07T15:24:12Z".
 * That Z is false: in India Post's own sample the same moment is written
 * 23:24:16.038Z on the event and 23:24:16.038+05:30 on the booking.
 */
function istToIso(date?: string, time?: string): string | null {
  const [, day, clock] = /^([\d-]{10})(?:T(\d{2}:\d{2}:\d{2}))?/.exec(date ?? "") ?? []
  if (!day) return null
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(day)
  const hms = time || clock || "00:00:00"
  const d = new Date(`${m ? `${m[3]}-${m[2]}-${m[1]}` : day}T${hms.length === 5 ? `${hms}:00` : hms}+05:30`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Volumetric weight in grams: L×W×H (cm) / 5000 kg, as UAT computes it. */
export function volumetricWeightGrams(l: number, w: number, h: number): number {
  return Math.round(((l * w * h) / 5000) * 1000)
}

function assertWholeGrams(g: number): number {
  if (!Number.isInteger(g) || g < 1) {
    throw new Error(`India Post weights are whole grams ≥ 1, got ${g}`)
  }
  return g
}


const SECRET_KEYS = new Set(["password", "access_token", "refresh_token", "id_token"])

/** Copy with secrets replaced, for logs and the UAT evidence file. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SECRET_KEYS.has(k) && typeof v === "string"
          ? `<redacted ${v.length} chars>`
          : redact(v),
      ])
    )
  }
  return value
}

// ── Client ───────────────────────────────────────────────────────────────────

type RequestOpts = {
  query?: Record<string, string>
  json?: unknown
  form?: FormData
  /** Log name for a FormData body. */
  formSummary?: unknown
  binary?: boolean
  auth?: boolean
  /** Return a 4xx JSON body to the caller's normaliser instead of throwing. */
  tolerateError?: boolean
  timeoutMs?: number
}

/** The relay itself waits 60 s for a booking, after up to 25 s of signing in. */
const BOOKING_TIMEOUT_MS = 120_000

export class IndiaPostClient {
  private readonly baseUrl: string
  private readonly fetchImpl: FetchLike
  private readonly now: () => number
  private token: { value: string; expires_at: number } | null = null

  constructor(private readonly options: IndiaPostOptions) {
    this.baseUrl = (options.baseUrl ?? INDIA_POST_UAT_BASE_URL).replace(/\/$/, "")
    this.fetchImpl =
      options.fetchImpl ?? ((url, init) => globalThis.fetch(url, init) as any)
    this.now = options.now ?? Date.now
  }

  /** Tokens last 15 min and there is no refresh endpoint: log in again. */
  async login(): Promise<string> {
    const res = await this.request("POST", "/v1/access/login", {
      auth: false,
      json: { username: this.options.username, password: this.options.password },
    })
    const token = res?.data?.access_token
    if (res?.success !== true || typeof token !== "string") {
      throw new IndiaPostApiError(describeFailure(res) ?? "Login refused", null, redact(res))
    }
    const ttl = Number(res.data.expires_in ?? 900)
    // Renew a minute early so a slow request never carries a dead token.
    this.token = { value: token, expires_at: this.now() + (ttl - 60) * 1000 }
    return token
  }

  async pincodeSearch(pincode: string): Promise<PostOffice[]> {
    if (!/^\d{6}$/.test(pincode)) throw new Error("Pincode must be 6 digits")
    const res = await this.request("GET", "/v1/pincode-search", { query: { pincode } })
    // Production's document shows a bare list; the test system wraps it.
    if (Array.isArray(res)) return res
    if (res?.success !== true) {
      throw new IndiaPostApiError(describeFailure(res) ?? "Pincode search failed", null, res)
    }
    return Array.isArray(res.data) ? res.data : []
  }

  async tariff(input: TariffInput): Promise<Tariff> {
    const { path, query } = tariffRequest(input)
    return normalizeTariff(await this.request("GET", path, { query }))
  }

  /** JSON booking: under 1000 articles per call. No /v1 in this path (doc). */
  async bookArticles(customId: string, articles: ArticleInput[]): Promise<BookingResult> {
    const res = await this.request("POST", `/process-articles/${encodeURIComponent(customId)}`, {
      json: { articles: articles.map(buildArticle) },
      timeoutMs: BOOKING_TIMEOUT_MS,
    })
    return summariseBooking(res)
  }

  /** File booking: a .json file of up to 5000 articles, multipart key `file`. */
  async bookArticlesFile(customId: string, articles: ArticleInput[]): Promise<BookingResult> {
    const payload = { articles: articles.map(buildArticle) }
    const form = new FormData()
    form.append(
      "file",
      new Blob([JSON.stringify(payload)], { type: "application/json" }),
      `articles-${customId}.json`
    )
    const res = await this.request(
      "POST",
      `/process-articles-file/${encodeURIComponent(customId)}`,
      { form, formSummary: { file: `articles-${customId}.json`, content: payload } }
    )
    return summariseBooking(res)
  }

  /** Returns the label PDF bytes. */
  async createDomesticLabel(label: LabelInput): Promise<Buffer> {
    return this.request("POST", "/v1/label/create/domestic", {
      json: [label],
      binary: true,
    })
  }

  /** Bulk tracking, 500 articles per call (chunked here). */
  async trackBulk(barcodes: string[]): Promise<any[]> {
    const out: any[] = []
    for (let i = 0; i < barcodes.length; i += 500) {
      out.push(
        await this.request("POST", "/v1/tracking/bulk", {
          json: { bulk: barcodes.slice(i, i + 500) },
        })
      )
    }
    return out
  }

  // ── International (see international.ts for what UAT taught us) ──

  async internationalTariff(input: InternationalTariffInput): Promise<InternationalTariff> {
    return normalizeInternationalTariff(
      await this.request("POST", "/v1/international-tariff/calculate", {
        json: internationalTariffBody(input),
        tolerateError: true,
      })
    )
  }

  /** Issues an India Post article number + barcode PNG ("label/create"). */
  async issueBarcode(articleType: InternationalProduct): Promise<IssuedBarcode> {
    return normalizeIssuedBarcode(
      await this.request("POST", "/v1/label/create", {
        json: { office_customer: "CUSTOMER", article_type: articleType },
      })
    )
  }

  /** Customs document (invoice etc.) for an article, before booking it. */
  async uploadCustomsDocument(input: CustomsDocumentInput): Promise<{ tid: number | null; raw: any }> {
    const { form, summary } = customsDocumentForm(input)
    const res = await this.request("POST", "/v1/crm/document", { form, formSummary: summary })
    if (res?.success !== true) {
      throw new IndiaPostApiError(describeFailure(res) ?? "Document upload refused", null, res)
    }
    return { tid: res?.data?.tid ?? null, raw: res }
  }

  async bookInternational(input: InternationalBookingInput): Promise<InternationalBooking> {
    return normalizeInternationalBooking(
      await this.request("POST", "/v1/crm/international-booking", {
        json: buildInternationalBooking(input),
        tolerateError: true,
      })
    )
  }

  /** US duty to prepay (DDP), in rupees. */
  async usDutyQuote(input: DutyQuoteInput): Promise<DutyQuote> {
    return normalizeUsDuty(
      await this.request("POST", "/v1/external/export-tariff-us", {
        json: usDutyBody(input),
        tolerateError: true,
      })
    )
  }

  /** EU duty/VAT to prepay; `ddp:false` when only DAP/DDU is possible. */
  async euDutyQuote(input: DutyQuoteInput): Promise<DutyQuote> {
    return normalizeEuDuty(
      await this.request("POST", "/v1/tariff/eu-export", {
        json: euDutyBody(input),
        tolerateError: true,
      })
    )
  }

  private async bearer(): Promise<string> {
    if (!this.token || this.now() >= this.token.expires_at) await this.login()
    return this.token!.value
  }

  private async request(
    method: string,
    path: string,
    opts: RequestOpts = {},
    retried = false
  ): Promise<any> {
    const qs = opts.query ? `?${new URLSearchParams(opts.query).toString()}` : ""
    const url = `${this.baseUrl}${path}${qs}`
    const headers: Record<string, string> = { Accept: "application/json, application/pdf" }
    const relayKey = this.options.relayKey
    if (relayKey) headers["x-api-key"] = relayKey
    else if (opts.auth !== false) headers.Authorization = `Bearer ${await this.bearer()}`
    let body: any
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json"
      body = JSON.stringify(opts.json)
    } else if (opts.form) {
      body = opts.form
    }

    const started = this.now()
    const record: IndiaPostCallRecord = {
      method,
      url,
      request_body: redact(opts.json ?? opts.formSummary),
      started_at: new Date(started).toISOString(),
      finished_at: "",
      duration_ms: 0,
      http_status: null,
      content_type: null,
    }
    const finish = () => {
      const end = this.now()
      record.finished_at = new Date(end).toISOString()
      record.duration_ms = end - started
      this.options.onCall?.(record)
    }

    let res: FetchResponseLike
    try {
      const timeoutMs = opts.timeoutMs ?? this.options.timeoutMs
      res = await this.fetchImpl(url, {
        method,
        headers,
        body,
        ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
      })
    } catch (e: any) {
      record.error = e?.message ?? String(e)
      finish()
      throw new IndiaPostApiError(`India Post unreachable: ${record.error}`, null)
    }
    record.http_status = res.status
    record.content_type = res.headers?.get("content-type") ?? null

    if (res.status === 401 && !relayKey && opts.auth !== false && !retried) {
      record.response_body = await res.text().catch(() => "")
      finish()
      this.token = null
      return this.request(method, path, opts, true)
    }

    const isPdf = (record.content_type ?? "").includes("pdf")
    if (opts.binary && res.ok && isPdf) {
      const buf = Buffer.from(await res.arrayBuffer())
      record.response_body = `<PDF ${buf.length} bytes>`
      finish()
      return buf
    }

    const text = await res.text()
    let parsed: any = text
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      // not JSON
    }
    record.response_body = redact(parsed)
    finish()

    if (!res.ok && opts.tolerateError && parsed && typeof parsed === "object" && res.status < 500) {
      return parsed
    }
    if (!res.ok) {
      throw new IndiaPostApiError(
        describeFailure(parsed) ?? `India Post ${method} ${path} failed (${res.status})`,
        res.status,
        redact(parsed)
      )
    }
    if (opts.binary) {
      throw new IndiaPostApiError(
        describeFailure(parsed) ?? "Label API did not return a PDF",
        res.status,
        redact(parsed)
      )
    }
    return parsed
  }
}
