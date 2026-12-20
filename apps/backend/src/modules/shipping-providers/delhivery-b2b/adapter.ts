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
  B2bBox,
  DelhiveryB2bClient,
  DelhiveryB2bOptions,
  isLrnum,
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
  /** "fod" unless configured. The live account refuses "fop". */
  freight_mode?: string
  /** Label size for `label/get_urls`. Default a4. */
  label_size?: string
}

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
 * ⚠️ The success shape was never seen live (no B2B booking exists yet), so
 * this reads every place the status and scans could sit and keeps the raw
 * body. Tighten it against the first real LR.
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
    []
  const events: TrackingEvent[] = scans.map((s: any) => {
    const text = String(s?.status ?? s?.scan ?? s?.scan_remark ?? s?.remarks ?? "")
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

  constructor(options: DelhiveryB2bAdapterOptions) {
    this.client = new DelhiveryB2bClient(options)
    this.freightMode = options.freight_mode || "fod"
    this.labelSize = options.label_size || "a4"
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
      inv_amount: QUOTE_INVOICE_VALUE,
      // The estimate only accepts "fod" (confirmed live); a booking sends none.
      freight_mode: this.freightMode,
      rov_insurance: false,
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

  async createShipment(input: CreateShipmentInput): Promise<ShipmentResult> {
    const invoiceValue = b2bInvoiceValue(input)
    if (!(invoiceValue > 0)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "A Delhivery B2B booking needs an invoice value. Set a declared value for this shipment."
      )
    }

    // CONFIRMED LIVE 2026-12-21: the ship-from goes inline as the shipper, so
    // no warehouse has to exist on the B2B account first. The shipper is the
    // partner sending the goods when there is one (`shipper_name`), else the
    // ship-from's own name. An incomplete ship-from falls back to the pickup
    // name, which Delhivery refuses unless it is on the B2B account.
    const pickupDetail =
      input.from?.address_1 && input.from?.pincode && input.from?.phone
        ? {
            shipper: String(input.shipper_name || input.from.name || "").trim(),
            address: [input.from.address_1, input.from.address_2].filter(Boolean).join(", "),
            city: input.from.city,
            region: input.from.state,
            pin: String(input.from.pincode),
            phone: String(input.from.phone),
          }
        : undefined

    const result = await this.client.createManifest({
      order_id: input.reference_id,
      pickup_location_name: input.pickup_location_name,
      payment_mode: input.payment_mode === "cod" ? "cod" : "prepaid",
      cod_amount: input.payment_mode === "cod" ? input.cod_amount : undefined,
      weight_g: input.weight_grams,
      // No freight_mode: the freight is billed to our account.
      pickup_location_detail: pickupDetail,
      rov_insurance: false,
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
          cod: input.payment_mode === "cod",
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
        ...(result.waybills.length ? { waybills: result.waybills } : {}),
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
    const raw = await this.client.createPickupRequest({
      client_warehouse: input.pickup_location_name,
      pickup_date: input.pickup_date,
      start_time: time,
      expected_package_count: input.expected_package_count || 1,
    })
    const token = raw?.pickup_id ?? raw?.id
    return { scheduled_date: input.pickup_date, ...(token != null ? { token: String(token) } : {}), raw }
  }

  /**
   * ASSUMED, never called live. A booking does NOT use this any more: the
   * ship-from goes inline on the booking (see `createShipment`). Kept for a
   * future pickup request, which names a warehouse on the B2B account.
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
