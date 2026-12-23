/**
 * #2949 — Delhivery B2B (LTL) behind the normal ShippingProviderClient shape.
 *
 * The "AWB" of a B2B booking is its LR number (9 digits). It is what the
 * shipment row stores, what tracking is asked by, and what gets cancelled.
 *
 * Reached through the lane router (`lane-router.ts`) for parcels above the
 * B2B threshold; never registered as its own carrier id, so rows keep
 * `carrier: "delhivery"` and existing screens and apps read them unchanged.
 */
import { MedusaError } from "@medusajs/framework/utils"

import {
  B2B_BILLING_ADDRESS_KEYS,
  B2bBillingAddress,
  B2bBox,
  B2bManifestResult,
  DEFAULT_NEW_WAREHOUSE_RETRY_DELAYS_MS,
  DelhiveryB2bClient,
  DelhiveryB2bOptions,
  isLrnum,
  isUnknownWarehouseReason,
  retryWithDelays,
} from "./client"
import {
  CreateShipmentInput,
  Dimensions,
  LabelResult,
  RateOption,
  RateQuery,
  RegisterPickupLocationInput,
  SchedulePickupInput,
  SchedulePickupResult,
  ShipmentRef,
  ShipmentResult,
  ShippingProviderClient,
  TrackingEvent,
  TrackingResult,
} from "../provider-interface"

export type DelhiveryB2bAdapterOptions = DelhiveryB2bOptions & {
  /** For the ESTIMATE only: "fod" unless configured (the estimate refuses "fop"). */
  freight_mode?: string
  /** Label size for `label/get_urls`. Default a4. */
  label_size?: string
  /**
   * #3027: gaps between tries of a booking from a ship-from registered in the
   * same call (a new warehouse is not bookable for about a minute). Default
   * `DEFAULT_NEW_WAREHOUSE_RETRY_DELAYS_MS`; `[]` switches the retry off.
   */
  newWarehouseRetryDelaysMs?: readonly number[]
}

/**
 * #3027, PURE. A GST number: 15 letters and digits, starting with the
 * two-digit state code. Spaces and case are forgiven; "" when it is not one.
 */
export function normalizeGstNumber(value: unknown): string {
  const v = String(value ?? "").replace(/\s+/g, "").toUpperCase()
  return /^[0-9]{2}[A-Z0-9]{13}$/.test(v) ? v : ""
}

/** #3027, PURE. A PAN: five letters, four digits, one letter. "" when it is not one. */
export function normalizePan(value: unknown): string {
  const v = String(value ?? "").replace(/\s+/g, "").toUpperCase()
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v) ? v : ""
}

/** #3027, PURE. The day (YYYY-MM-DD) of a recorded pickup, or "". */
export function pickupDay(value: unknown): string {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10)
  const m = /^\d{4}-\d{2}-\d{2}/.exec(String(value ?? "").trim())
  return m ? m[0] : ""
}

/**
 * #3027: pickup requests filed by this process, by LR number and day.
 *
 * CONFIRMED LIVE 2026-12-23: asking Delhivery B2B for a pickup twice files TWO
 * requests, and there is no call to read the requests back. So a second ask
 * for the same LR and day gets the first one's answer. A failed request is
 * forgotten, so it can be asked again. This only covers one process (a double
 * click, a retry); across restarts the caller hands back the recorded pickup
 * as `previous_pickup`.
 */
const pickupRequests = new Map<string, Promise<SchedulePickupResult>>()
const PICKUP_MEMO_MAX = 500

export const clearDelhiveryB2bPickupMemo = () => pickupRequests.clear()

/** Used for a quote when the caller sent no box: LTL prices need one. */
const DEFAULT_BOX: Dimensions = { length: 30, width: 30, height: 30 }
/** Invoice value for a QUOTE when none is known. Only insurance reads it, and quotes ask for none. */
const QUOTE_INVOICE_VALUE = 1000

const boxesFrom = (d?: Dimensions): B2bBox[] => {
  const box = d && d.length > 0 && d.width > 0 && d.height > 0 ? d : DEFAULT_BOX
  return [{ length_cm: box.length, width_cm: box.width, height_cm: box.height, box_count: 1 }]
}

/** Σ unit price × quantity of what is in the box, else the caller's sub-total. */
export const b2bInvoiceValue = (input: CreateShipmentInput): number => {
  const fromItems = (input.items || []).reduce(
    (s, i) => s + (Number(i.unit_price) || 0) * (Number(i.quantity) || 0),
    0
  )
  const value = fromItems > 0 ? fromItems : Number(input.sub_total) || 0
  return Math.round(value * 100) / 100
}

/**
 * PURE. The name a ship-from is registered under on the B2B account.
 *
 * Rule: `<business name> <city>`. The business is the partner sending the
 * goods when there is one, else the ship-from's own name (ours). So a
 * partner's place is recognisably theirs on our account, and two places of
 * one business in different cities do not collide.
 *
 * Only letters, digits, spaces, `&`, `.` and `-` are kept; at most 50
 * characters. The city is not repeated when the name already ends with it.
 * This is NOT the retail Delhivery warehouse name: the B2B list is separate.
 */
export function delhiveryB2bWarehouseName(input: {
  business?: string | null
  city?: string | null
}): string {
  const clean = (v?: string | null) =>
    String(v ?? "")
      .replace(/[^A-Za-z0-9 &.\-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  const business = clean(input.business)
  const city = clean(input.city)
  const joined =
    business && city && !business.toLowerCase().endsWith(city.toLowerCase())
      ? `${business} ${city}`
      : business || city
  return joined.slice(0, 50).trim()
}

/** What a B2B booking may ask for beyond the parcel itself. */
export type DelhiveryB2bBookingOptions = {
  payment_mode: "prepaid" | "cod"
  cod_amount?: number
  freight_mode?: "fod" | "fop"
  billing_address?: B2bBillingAddress
  rov_insurance: boolean
}

/**
 * PURE. Read and check the optional choices before anything is sent:
 * collect on delivery, who pays the freight, insurance. Throws a readable
 * message; the carrier's validator would only say "field required".
 */
export function delhiveryB2bBookingOptions(input: CreateShipmentInput): DelhiveryB2bBookingOptions {
  const bad = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

  const cod = input.payment_mode === "cod"
  const codAmount = Number(input.cod_amount)
  if (cod && !(codAmount > 0)) {
    throw bad("Collect on delivery needs the amount to collect (above zero).")
  }

  const mode = input.freight_mode == null ? undefined : String(input.freight_mode).trim().toLowerCase()
  if (mode && mode !== "fod" && mode !== "fop") {
    throw bad(
      `Unknown freight option "${input.freight_mode}". Use "fod" (the consignee pays on delivery) or "fop" (paid at pickup), or leave it out so the freight comes off our account.`
    )
  }
  let billing: B2bBillingAddress | undefined
  if (mode) {
    const b = input.billing_address
    billing = {
      name: String(b?.name ?? "").trim(),
      company: String(b?.company ?? "").trim(),
      consignor: String(b?.consignor ?? "").trim(),
      address: String(b?.address ?? "").trim(),
      city: String(b?.city ?? "").trim(),
      state: String(b?.state ?? "").trim(),
      pin: String(b?.pincode ?? "").trim(),
      phone: String(b?.phone ?? "").trim(),
    }
    const missing = B2B_BILLING_ADDRESS_KEYS.filter((k) => !billing![k]).map((k) =>
      k === "pin" ? "pincode" : k
    )
    if (missing.length) {
      const who = mode === "fod" ? "the consignee pays the freight" : "the freight is paid at pickup"
      throw bad(
        `When ${who}, Delhivery B2B needs a complete billing address. Missing: ${missing.join(", ")}.`
      )
    }
    // #3027: the payer's tax id. Checked here because Delhivery only says so
    // after the booking has been sent.
    const gstGiven = String(b?.gst_number ?? "").trim()
    const panGiven = String(b?.pan ?? "").trim()
    const gst = normalizeGstNumber(gstGiven)
    const pan = normalizePan(panGiven)
    if (gstGiven && !gst) {
      throw bad(
        `"${gstGiven}" is not a GST number (15 letters and digits, starting with the two-digit state code). Correct it, or give the payer's PAN instead. Nothing was booked.`
      )
    }
    if (panGiven && !pan) {
      throw bad(
        `"${panGiven}" is not a PAN (five letters, four digits, one letter). Correct it, or give the payer's GST number instead. Nothing was booked.`
      )
    }
    if (mode === "fod" && !gst && !pan) {
      throw bad(
        "A to-pay booking (the consignee pays the freight) needs the GST number or the PAN of whoever pays. Add gst_number (or pan) to the billing address and book again. Nothing was booked."
      )
    }
    // `gst_number` is the key Delhivery takes; `gstin` is refused.
    if (gst) billing.gst_number = gst
    if (pan) billing.pan = pan
  } else if (input.billing_address) {
    throw bad(
      "A billing address was given but no freight option. Set freight_mode to \"fod\" or \"fop\", or leave the billing address out."
    )
  }

  return {
    payment_mode: cod ? "cod" : "prepaid",
    ...(cod ? { cod_amount: codAmount } : {}),
    ...(mode ? { freight_mode: mode as "fod" | "fop", billing_address: billing } : {}),
    rov_insurance: input.insurance === true,
  }
}

const describe = (input: CreateShipmentInput): string => {
  const text =
    input.product_description ||
    (input.items || [])
      .map((i) => (Number(i.quantity) > 1 ? `${i.name} x ${Number(i.quantity)}` : i.name))
      .filter(Boolean)
      .join(", ")
  return text.length > 250 ? `${text.slice(0, 247)}...` : text
}

/**
 * PURE. Read `lrn/track` into the shared tracking shape.
 *
 * CONFIRMED LIVE 2026-12-21, right after a booking:
 * `{ lrnum, status: "MANIFESTED", mcount, wbns: [{ status, location, wbn,
 * count, lrnum, manifested_date, scan_remark, scan_timestamp }] }`. Each
 * `wbns` entry is one box with its latest scan. Only that first status was
 * seen, so the other places a status or a scan list could sit are still read.
 *
 * ⚠️ Tracking lags: it still said MANIFESTED seconds after a cancel. It is
 * not proof that a cancel has (or has not) gone through.
 */
export function normalizeDelhiveryB2bTracking(data: any, lrnum: string): TrackingResult {
  const first = Array.isArray(data?.wbns) ? data.wbns[0] : undefined
  const rawStatus =
    (typeof data?.status === "object" ? data?.status?.status : data?.status) ??
    data?.lr_status ??
    data?.current_status ??
    (typeof first?.status === "object" ? first?.status?.status : first?.status) ??
    ""
  let status = String(rawStatus || "").trim()
  // "Returned" is Delhivery's word for a completed return; the shared status
  // mapping looks for "RTO".
  if (/return/i.test(status) && !/rto/i.test(status)) status = `RTO ${status}`

  const scans: any[] =
    (Array.isArray(data?.scans) && data.scans) ||
    (Array.isArray(first?.scans) && first.scans) ||
    // The live shape: one entry per box, each carrying its latest scan.
    (Array.isArray(data?.wbns) ? data.wbns.filter((w: any) => w?.scan_timestamp || w?.scan_remark) : [])
  const events: TrackingEvent[] = scans.map((s: any) => {
    const text = String(s?.scan_remark || s?.status || s?.scan || s?.remarks || "")
    return {
      timestamp: String(s?.scan_timestamp ?? s?.timestamp ?? s?.scan_datetime ?? s?.time ?? ""),
      status: text,
      location: String(s?.location ?? s?.scanned_location ?? s?.center ?? ""),
      scan_type: b2bScanType(text),
    }
  })
  events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())

  return {
    carrier: "delhivery",
    awb: String(data?.lrnum ?? data?.lrn ?? lrnum),
    current_status: status || "Unknown",
    estimated_delivery: data?.estimated_date ?? data?.promised_delivery_date ?? data?.edd ?? null,
    origin: data?.origin ?? undefined,
    destination: data?.destination ?? undefined,
    events,
    raw: data,
  }
}

function b2bScanType(text: string): string {
  const t = text.toLowerCase()
  if (t.includes("rto") || t.includes("return")) return "rto"
  if (t.includes("undelivered")) return "in_transit"
  if (t.includes("delivered")) return "delivered"
  if (t.includes("out for delivery")) return "shipped"
  if (t.includes("cancel")) return "cancelled"
  if (t.includes("manifest")) return "created"
  if (t.includes("picked")) return "picked_up"
  return "in_transit"
}

/** PURE. The first http(s) link anywhere in a label response. */
export function firstUrl(value: any, depth = 0): string | undefined {
  if (depth > 4 || value == null) return undefined
  if (typeof value === "string") return /^https?:\/\//i.test(value) ? value : undefined
  if (Array.isArray(value)) {
    for (const v of value) {
      const hit = firstUrl(v, depth + 1)
      if (hit) return hit
    }
    return undefined
  }
  if (typeof value === "object") {
    for (const v of Object.values(value)) {
      const hit = firstUrl(v, depth + 1)
      if (hit) return hit
    }
  }
  return undefined
}

export class DelhiveryB2bProviderAdapter implements ShippingProviderClient {
  readonly carrier = "delhivery"
  private client: DelhiveryB2bClient
  private freightMode: string
  private labelSize: string
  private sleep: (ms: number) => Promise<void>
  private newWarehouseRetryDelays: readonly number[]

  constructor(options: DelhiveryB2bAdapterOptions) {
    this.client = new DelhiveryB2bClient(options)
    this.freightMode = options.freight_mode || "fod"
    this.labelSize = options.label_size || "a4"
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.newWarehouseRetryDelays =
      options.newWarehouseRetryDelaysMs ?? DEFAULT_NEW_WAREHOUSE_RETRY_DELAYS_MS
  }

  async checkServiceability(destinationPincode: string): Promise<boolean> {
    try {
      const data = await this.client.pincodeService(destinationPincode)
      return Array.isArray(data?.pincode_serviceability_data) && data.pincode_serviceability_data.length > 0
    } catch {
      return false
    }
  }

  /**
   * Delhivery's own freight estimate for this lane, weight and box.
   * `amount` is the estimate's `total` (as Delhivery returns it, tax included
   * where it reports one).
   */
  async getRates(query: RateQuery): Promise<RateOption[]> {
    const data = await this.client.freightEstimate({
      source_pin: query.origin_pincode,
      consignee_pin: query.destination_pincode,
      weight_g: query.weight_grams,
      dimensions: boxesFrom(query.dimensions_cm),
      payment_mode: query.cod ? "cod" : "prepaid",
      ...(query.cod && Number(query.cod_amount) > 0 ? { cod_amount: Number(query.cod_amount) } : {}),
      // Insurance is priced on the value, so use the real one when known.
      inv_amount: Number(query.declared_value) > 0 ? Number(query.declared_value) : QUOTE_INVOICE_VALUE,
      // The estimate only accepts "fod" (confirmed live), whoever pays in the
      // end, so the configured mode is sent whatever the booking will use.
      freight_mode: this.freightMode,
      rov_insurance: query.insurance === true,
    })
    const amount = Number(data?.total)
    if (!Number.isFinite(amount) || amount <= 0) return []
    let days: number | undefined
    try {
      days = await this.client.transitDays(query.origin_pincode, query.destination_pincode)
    } catch {
      days = undefined
    }
    return [
      {
        courier_id: "delhivery_b2b",
        courier_name: "Delhivery B2B",
        amount,
        currency_code: "inr",
        ...(days ? { estimated_days: days } : {}),
        is_recommended: true,
      },
    ]
  }

  /**
   * The warehouse on the B2B account to book from, registering it first when
   * it has no recorded name. CONFIRMED LIVE 2026-12-21: a booking only works
   * from a registered warehouse, named by `pickup_location_name`.
   *
   *  - `b2b_pickup_location_name` given (recorded on the location): used as it
   *    is, no registration call.
   *  - otherwise the name is derived (`delhiveryB2bWarehouseName`) and the
   *    ship-from is registered under it. ASSUMED: registering a name that is
   *    already there answers with an error; any registration error is kept and
   *    the booking is tried anyway, because the booking itself says at once
   *    whether the warehouse exists (and books nothing when it does not).
   */
  private async ensureWarehouse(
    input: CreateShipmentInput
  ): Promise<{ name: string; registered: boolean; registrationError?: string }> {
    const recorded = String(input.b2b_pickup_location_name ?? "").trim()
    if (recorded) return { name: recorded, registered: false }

    const from = input.from
    const missing = [
      !from?.address_1 && "address",
      !from?.pincode && "pincode",
      !from?.phone && "phone",
      !from?.city && "city",
      !from?.state && "state",
    ].filter(Boolean)
    const name = delhiveryB2bWarehouseName({
      business: input.shipper_name || from?.name,
      city: from?.city,
    })
    if (!from || missing.length || !name) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Delhivery B2B books only from a ship-from registered on its B2B account, and this one cannot be registered: its ${
          missing.length ? missing.join(", ") : "name"
        } is missing. Complete the ship-from location's address, then book again.`
      )
    }
    try {
      await this.registerPickupLocation({
        name,
        phone: from.phone,
        email: from.email,
        address_1: [from.address_1, from.address_2].filter(Boolean).join(", "),
        city: from.city,
        state: from.state,
        pincode: from.pincode,
        country: from.country,
      } as RegisterPickupLocationInput)
      return { name, registered: true }
    } catch (e: any) {
      return { name, registered: false, registrationError: String(e?.message || e) }
    }
  }

  async createShipment(input: CreateShipmentInput): Promise<ShipmentResult> {
    const invoiceValue = b2bInvoiceValue(input)
    if (!(invoiceValue > 0)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "A Delhivery B2B booking needs an invoice value. Set a declared value for this shipment."
      )
    }
    // Checked before anything is sent or registered.
    const options = delhiveryB2bBookingOptions(input)

    let result: B2bManifestResult
    let warehouseName = String(input.b2b_pickup_location_name ?? "").trim()
    const pendingJob = String(input.pending_booking_ref ?? "").trim()
    if (pendingJob) {
      // An earlier booking of this parcel was accepted but not confirmed in
      // time. Pick THAT one up; book nothing new.
      result = await this.client.awaitManifest(pendingJob)
      warehouseName =
        warehouseName ||
        delhiveryB2bWarehouseName({ business: input.shipper_name || input.from?.name, city: input.from?.city })
    } else {
      const warehouse = await this.ensureWarehouse(input)
      warehouseName = warehouse.name
      const book = () =>
        this.client.createManifest({
          order_id: input.reference_id,
          pickup_location_name: warehouse.name,
          payment_mode: options.payment_mode,
          cod_amount: options.cod_amount,
          weight_g: input.weight_grams,
          // No freight_mode unless asked: the freight comes off our wallet.
          freight_mode: options.freight_mode,
          billing_address: options.billing_address,
          rov_insurance: options.rov_insurance,
          description: describe(input),
          dropoff_location: {
            consignee_name: input.to.name,
            address: [input.to.address_1, input.to.address_2].filter(Boolean).join(", "),
            city: input.to.city,
            state: input.to.state,
            zip: input.to.pincode,
            phone: input.to.phone,
            ...(input.to.email ? { email: input.to.email } : {}),
          },
          invoices: [
            {
              inv_num: input.reference_id,
              inv_amt: invoiceValue,
              ...(input.eway_bill ? { ewaybill: input.eway_bill } : {}),
            },
          ],
          dimensions: boxesFrom(input.dimensions_cm),
        })
      try {
        // #3027: a ship-from registered a moment ago is not bookable for about
        // a minute, and the booking then fails exactly as an unknown warehouse
        // does. That failure books nothing (refused at once, or the job
        // fails), so it is safe to try again. Only for a warehouse registered
        // in THIS call, and only for that reason: a booking that may exist
        // (a pending job) is never sent twice.
        result = (
          await retryWithDelays(book, {
            delaysMs: warehouse.registered ? this.newWarehouseRetryDelays : [],
            sleep: this.sleep,
            retryable: (e) => isUnknownWarehouseReason(e?.message),
          })
        ).result
      } catch (e: any) {
        if (isUnknownWarehouseReason(e?.message)) {
          if (warehouse.registered) {
            const tries = Number(e?.retry_attempts) || 1
            const seconds = Math.round((Number(e?.retry_waited_ms) || 0) / 1000)
            throw new MedusaError(
              MedusaError.Types.INVALID_DATA,
              `The ship-from "${warehouse.name}" was registered on the Delhivery B2B account just now, and Delhivery still does not book from it after ${tries} ${
                tries === 1 ? "try" : `tries over ${seconds} seconds`
              }. Nothing was booked. A new ship-from can take a minute or two to become bookable: book again shortly. It does not need registering again.`
            )
          }
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Delhivery B2B does not have the ship-from "${warehouse.name}" on its B2B account, so nothing was booked.` +
              (warehouse.registrationError
                ? ` Registering it failed: ${warehouse.registrationError} If it was registered in the last few minutes, book again shortly: a new ship-from takes about a minute to become bookable.`
                : " Register it on the B2B account (or correct the recorded name), then book again.")
          )
        }
        throw e
      }
    }

    // The booking reply carries no price; ask the estimate so the cost can be
    // recorded against the booking. Best-effort: an LR must not fail on it.
    let courierRate: number | undefined
    if (input.from?.pincode && input.to?.pincode) {
      try {
        const [quote] = await this.getRates({
          origin_pincode: input.from.pincode,
          destination_pincode: input.to.pincode,
          weight_grams: input.weight_grams,
          dimensions_cm: input.dimensions_cm,
          cod: options.payment_mode === "cod",
          cod_amount: options.cod_amount,
          insurance: options.rov_insurance,
          declared_value: invoiceValue,
        })
        if (quote && quote.amount > 0) courierRate = quote.amount
      } catch {
        courierRate = undefined
      }
    }

    return {
      carrier: this.carrier,
      awb: result.lrnum,
      tracking_number: result.lrnum,
      provider_refs: {
        lrnum: result.lrnum,
        job_id: result.job_id,
        ...(result.master_waybill ? { master_waybill: result.master_waybill } : {}),
        ...(result.doc_waybill ? { doc_waybill: result.doc_waybill } : {}),
        ...(result.waybills.length ? { waybills: result.waybills } : {}),
        // The warehouse on the B2B account this was booked from. The caller
        // records it on the location, and a pickup request names it.
        ...(warehouseName ? { b2b_warehouse_name: warehouseName } : {}),
        // The choices this booking was made with, for the record.
        ...(options.payment_mode === "cod" ? { cod_amount: options.cod_amount } : {}),
        ...(options.freight_mode ? { freight_mode: options.freight_mode } : {}),
        ...(options.rov_insurance ? { insured: true } : {}),
        ...(courierRate != null ? { courier_rate: courierRate, courier_rate_currency: "INR" } : {}),
      },
      raw: result.raw,
    }
  }

  private lrnum(ref: ShipmentRef, action: string): string {
    const lr = String(ref.provider_refs?.lrnum || ref.awb || "").trim()
    if (!isLrnum(lr)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Delhivery B2B cannot ${action}: "${lr}" is not an LR number (9 digits).`
      )
    }
    return lr
  }

  async getLabel(ref: ShipmentRef): Promise<LabelResult> {
    const raw = await this.client.labelUrls(this.lrnum(ref, "fetch a label"), this.labelSize)
    const url = firstUrl(raw)
    return url ? { label_url: url, format: "pdf", raw } : { raw }
  }

  async track(ref: ShipmentRef): Promise<TrackingResult> {
    const lr = this.lrnum(ref, "track")
    return normalizeDelhiveryB2bTracking(await this.client.track(lr), lr)
  }

  async cancelShipment(ref: ShipmentRef): Promise<{ success: boolean; raw?: any }> {
    const raw = await this.client.cancel(this.lrnum(ref, "cancel"))
    return { success: raw?.success !== false, raw }
  }

  async schedulePickup(input: SchedulePickupInput): Promise<SchedulePickupResult> {
    if (!input.pickup_date || !input.pickup_time) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "A Delhivery B2B pickup needs a date and a time."
      )
    }
    const time = /^\d{2}:\d{2}$/.test(input.pickup_time) ? `${input.pickup_time}:00` : input.pickup_time
    const day = input.pickup_date

    // #3027: every call files a NEW request at Delhivery, and there is no call
    // to read them back. So the same shipment and day is asked for once.
    // 1. The caller's own record of this shipment's pickup.
    if (pickupDay(input.previous_pickup?.date) === day) {
      const token = String(input.previous_pickup?.token ?? "").trim()
      return {
        scheduled_date: day,
        ...(token ? { token } : {}),
        raw: { already_requested: true, source: "recorded" },
      }
    }
    const request = async (): Promise<SchedulePickupResult> => {
      const raw = await this.client.createPickupRequest({
        // The B2B account's own name for the ship-from, not the retail one.
        client_warehouse: String(input.ref?.provider_refs?.b2b_warehouse_name || input.pickup_location_name),
        pickup_date: day,
        start_time: time,
        expected_package_count: input.expected_package_count || 1,
      })
      const token = raw?.pickup_id ?? raw?.id
      return { scheduled_date: day, ...(token != null ? { token: String(token) } : {}), raw }
    }
    // 2. What this process already asked for. Only per shipment: a pickup with
    // no LR number behind it has nothing to be the same as.
    const lr = String(input.ref?.provider_refs?.lrnum || input.ref?.awb || "").trim()
    if (!isLrnum(lr)) return request()
    const key = `${lr}|${day}`
    const earlier = pickupRequests.get(key)
    if (earlier) {
      const first = await earlier
      return { ...first, raw: { already_requested: true, source: "this_process", first: first.raw } }
    }
    const filed = request()
    pickupRequests.set(key, filed)
    if (pickupRequests.size > PICKUP_MEMO_MAX) {
      pickupRequests.delete(pickupRequests.keys().next().value as string)
    }
    try {
      return await filed
    } catch (e) {
      // Refused: nothing was filed, so it may be asked again.
      pickupRequests.delete(key)
      throw e
    }
  }

  /**
   * Register a ship-from on the B2B account (CONFIRMED LIVE 2026-12-21). This
   * is also how a partner becomes a shipper on our account: their place is
   * registered as its own warehouse, under their name.
   */
  async registerPickupLocation(
    input: RegisterPickupLocationInput
  ): Promise<{ name: string; raw?: any }> {
    const raw = await this.client.createWarehouse({
      name: input.name,
      pin_code: input.pincode,
      city: input.city,
      state: input.state,
      country: input.country,
      address: input.address_1,
      contact_person: input.name,
      phone_number: input.phone,
      email: input.email,
    })
    return { name: input.name, raw }
  }
}
