/**
 * #343 — couriers on a partner's dedicated instance, booked BY JYT.
 *
 * The instance holds no carrier keys. This fulfillment provider asks JYT over
 * the JYT link (`/link/shipping/*`, signed per request with the instance's
 * own key) and JYT books on its carrier accounts, from the partner's own
 * pickup location, and records the cost against the partner.
 *
 * Registered only when `JYT_LINK_PRIVATE_KEY` is set (medusa-config.prod.ts),
 * so JYT's own server never loads it. Provider id: `jyt-link_jyt-link`.
 *
 * Tracking: the instance polls `/link/shipping/track/:awb`
 * (jobs/poll-jyt-link-tracking.ts); carriers push to JYT, not here.
 */
import type {
  CalculatedShippingOptionPrice,
  CreateFulfillmentResult,
  CreateShippingOptionDTO,
  FulfillmentDTO,
  FulfillmentItemDTO,
  FulfillmentOption,
  FulfillmentOrderDTO,
  Logger,
} from "@medusajs/framework/types"
import { AbstractFulfillmentProviderService, MedusaError } from "@medusajs/framework/utils"

import { linkRequest } from "../../lib/jyt-link"
import { parcelFromMetadata } from "../../lib/shipment-preflight"
import { COD_CARRIER, LINK_VIA } from "../shipping-providers/cod-carrier"
import { codCollectable, isCodOrder } from "../shipping-providers/shiprocket/payment-mode"

type Options = {
  /** Carrier JYT books on (resolver carrier id). Default shiprocket. */
  carrier?: string
  /** Carriers asked for a quote at checkout. Default: JYT decides. */
  rate_carriers?: string[]
}

type Deps = { logger?: Logger }

/** Grams for a set of lines: variant weights (grams) else a bracket, like Delhivery's estimate. */
export function estimateWeightGrams(items: any[]): number {
  let total = 0
  let qty = 0
  for (const it of items || []) {
    const q = Number(it?.quantity) || 0
    qty += q
    const w = Number(it?.variant?.weight ?? it?.variant_weight ?? it?.weight)
    if (Number.isFinite(w) && w > 0) total += w * q
  }
  if (total > 0) return Math.round(total)
  if (qty <= 0) return 500
  return Math.min(10_000, 400 + Math.max(0, qty - 1) * 500)
}

const fullName = (a: any) => `${a?.first_name || ""} ${a?.last_name || ""}`.trim() || a?.company || "Customer"

export function shipToFromOrderAddress(a: any) {
  return {
    name: fullName(a),
    phone: String(a?.phone || ""),
    email: a?.email || undefined,
    address_1: String(a?.address_1 || ""),
    address_2: a?.address_2 || undefined,
    city: String(a?.city || ""),
    state: String(a?.province || a?.city || ""),
    pincode: String(a?.postal_code || ""),
    country: a?.country_code ? String(a.country_code).toUpperCase() : undefined,
  }
}

class JytLinkFulfillmentService extends AbstractFulfillmentProviderService {
  static identifier = "jyt-link"

  protected logger_?: Logger
  protected options_: Options
  /** Tests swap this; production uses `linkRequest` (global fetch). */
  protected request: typeof linkRequest

  constructor(deps: Deps, options: Options = {}) {
    super()
    this.logger_ = deps?.logger
    this.options_ = options || {}
    this.request = linkRequest
  }

  async getFulfillmentOptions(): Promise<FulfillmentOption[]> {
    return [{ id: "jyt-link-courier", name: "Courier through JYT" }]
  }

  async validateFulfillmentData(optionData: Record<string, unknown>, data: Record<string, unknown>) {
    return { ...data, ...optionData }
  }

  async validateOption(): Promise<boolean> {
    return true
  }

  async canCalculate(_data: CreateShippingOptionDTO): Promise<boolean> {
    return true
  }

  /**
   * Cheapest quote JYT returns from the partner's ship-from. Quotes are in
   * rupees; a cart in another currency is refused rather than quoted ₹ as $.
   */
  async calculatePrice(
    _optionData: Record<string, unknown>,
    _data: Record<string, unknown>,
    context: any
  ): Promise<CalculatedShippingOptionPrice> {
    const currency = String(context?.currency_code || "inr").toLowerCase()
    if (currency !== "inr") {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Courier through JYT quotes only in INR")
    }
    const dest = String(context?.shipping_address?.postal_code || "")
    if (!dest) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A delivery pincode is needed for a courier quote")
    }
    const out = await this.request<{ rates: { amount: number; currency_code: string }[] }>(
      "/link/shipping/rates",
      {
        body: {
          destination_pincode: dest,
          destination_country: context?.shipping_address?.country_code?.toUpperCase?.(),
          weight_grams: estimateWeightGrams(context?.items || []),
          ...(this.options_.rate_carriers?.length ? { carriers: this.options_.rate_carriers } : {}),
        },
      }
    )
    const inr = (out?.rates || []).filter(
      (r) => Number.isFinite(Number(r.amount)) && String(r.currency_code || "inr").toLowerCase() === "inr"
    )
    if (!inr.length) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "No courier quote for this address")
    }
    const cheapest = Math.min(...inr.map((r) => Number(r.amount)))
    return { calculated_amount: cheapest, is_calculated_price_tax_inclusive: true }
  }

  async createFulfillment(
    data: Record<string, unknown>,
    items: Partial<Omit<FulfillmentItemDTO, "fulfillment">>[],
    order: Partial<FulfillmentOrderDTO> | undefined,
    fulfillment: Partial<Omit<FulfillmentDTO, "provider_id" | "data" | "items">>
  ): Promise<CreateFulfillmentResult> {
    const o: any = order || {}
    const parcel = parcelFromMetadata((fulfillment as any)?.metadata)
    const orderItems: any[] = o.items || []
    const lines = (items || []).map((it: any) => {
      const src = orderItems.find((x) => x.id === it.line_item_id) || {}
      return {
        name: String(it.title || src.title || "Item").slice(0, 255),
        sku: it.sku || src.variant_sku || undefined,
        quantity: Number(it.quantity) || 1,
        unit_price: Number(src.unit_price) || 0,
      }
    })
    const lineSum = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0)
    const weight =
      parcel.weight_grams ||
      estimateWeightGrams(
        (items || []).map((it: any) => ({
          quantity: it.quantity,
          variant: orderItems.find((x) => x.id === it.line_item_id)?.variant,
        }))
      )
    const cod = isCodOrder(o)
    const referenceId = String((fulfillment as any)?.id || "")
    if (!referenceId) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A fulfillment id is needed to book through JYT")
    }
    const dims =
      parcel.length_cm && parcel.width_cm && parcel.height_cm
        ? { length: parcel.length_cm, width: parcel.width_cm, height: parcel.height_cm }
        : undefined

    const out = await this.request<{ shipment: any; reused: boolean }>("/link/shipping/book", {
      body: {
        // Cash always goes on JYT's Delhivery, whatever courier this option names.
        carrier: cod ? COD_CARRIER : String((data as any)?.carrier || this.options_.carrier || "shiprocket"),
        reference_id: referenceId,
        to: shipToFromOrderAddress(o.shipping_address || {}),
        items: lines,
        weight_grams: Math.max(1, Math.round(weight)),
        ...(dims ? { dimensions_cm: dims } : {}),
        payment_mode: cod ? "cod" : "prepaid",
        ...(cod ? { cod_amount: codCollectable(o, lineSum, items as any[]) } : {}),
        sub_total: lineSum,
      },
    })
    const s = out.shipment || {}
    return {
      data: {
        carrier: s.carrier,
        waybill: s.awb,
        tracking_number: s.awb,
        tracking_url: s.tracking_url ?? null,
        label_url: s.label_url ?? null,
        jyt_link_shipment_id: s.id,
        via: LINK_VIA,
      },
      labels: s.awb
        ? [{ tracking_number: s.awb, tracking_url: s.tracking_url || "", label_url: s.label_url || "" }]
        : [],
    }
  }

  async cancelFulfillment(fulfillment: Record<string, any>): Promise<any> {
    const awb = fulfillment?.data?.waybill || fulfillment?.data?.tracking_number
    if (!awb) return {}
    return this.request("/link/shipping/cancel", { body: { awb: String(awb) } })
  }

  /** The label, fetched from JYT (which asks the carrier). */
  async getLabel(data: Record<string, any>): Promise<any | null> {
    const awb = data?.waybill || data?.tracking_number
    if (!awb) return null
    const out = await this.request<{ label: any }>(`/link/shipping/label/${encodeURIComponent(String(awb))}`)
    return out?.label ?? null
  }

  async getFulfillmentDocuments(data: Record<string, unknown>): Promise<never[]> {
    const label = await this.getLabel(data as any)
    return (label ? [label] : []) as never[]
  }

  async getShipmentDocuments(data: Record<string, unknown>): Promise<never[]> {
    return this.getFulfillmentDocuments(data)
  }

  async createReturnFulfillment(): Promise<CreateFulfillmentResult> {
    return { data: { via: "jyt-link", type: "return" }, labels: [] }
  }
}

export default JytLinkFulfillmentService
