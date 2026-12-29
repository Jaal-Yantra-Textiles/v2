/**
 * Cash on delivery on a partner's dedicated server: the courier is JYT's.
 *
 * Founder's rule: a cash parcel ALWAYS goes on JYT's Delhivery account, so the
 * cash comes to JYT and JYT sends the partner their money. A dedicated server
 * holds no JYT keys, so it books over the JYT link. This client looks like any
 * other courier client; every call is answered by `/link/shipping/*`.
 *
 * 🔴 It never falls back. A link that is missing, down or refusing is an error
 * the partner reads, never a reason to use their own Delhivery account: cash
 * collected there would be missing from what JYT owes them.
 */
import { MedusaError } from "@medusajs/framework/utils"

import { COD_CARRIER, LINK_VIA } from "../modules/shipping-providers/cod-carrier"
import type { DelhiveryPinCodeResult } from "../modules/shipping-providers/delhivery/adapter"
import type {
  CreateShipmentInput,
  LabelResult,
  RateOption,
  RateQuery,
  SchedulePickupInput,
  SchedulePickupResult,
  ShipmentRef,
  ShipmentResult,
  TrackingResult,
} from "../modules/shipping-providers/provider-interface"
import { isLinkConfigured, JytLinkError, linkRequest } from "./jyt-link"

export const COD_NEEDS_JYT =
  "Cash on delivery parcels go on JYT's Delhivery account, and this store isn't connected to JYT. Nothing was booked."

export type LinkCodAnswer = { ready: boolean; serviceable: boolean | null; cod: boolean | null }

type Request = typeof linkRequest

/** JYT's own words when it answered; "isn't answering" when it did not. */
const reason = (e: any): string =>
  e instanceof JytLinkError && e.status < 500 && e.message ? e.message.replace(/\.$/, "") : "JYT isn't answering right now"

export const COD_NOT_BOOKED =
  "JYT couldn't book this cash on delivery parcel, and nothing was booked on your own courier account."

/** Run a link call; a failure becomes one plain sentence: what did not happen, and why. */
export async function askJyt<T>(what: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (e: any) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${what} ${reason(e)}.`)
  }
}

const awbOf = (ref: ShipmentRef | undefined): string => {
  const awb = String(ref?.awb || ref?.provider_refs?.waybill || "").trim()
  if (!awb) throw new MedusaError(MedusaError.Types.INVALID_DATA, "This parcel has no tracking number.")
  return awb
}

/** What JYT says about cash on delivery for this seller. Null = no link, or no answer in time. */
export async function askLinkCod(
  pincode?: string,
  opts: { request?: Request; timeoutMs?: number } = {}
): Promise<LinkCodAnswer | null> {
  if (!isLinkConfigured()) return null
  const request = opts.request ?? linkRequest
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const answer = await Promise.race([
      request<LinkCodAnswer>(`/link/shipping/cod${pincode ? `?pincode=${encodeURIComponent(pincode)}` : ""}`),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), opts.timeoutMs ?? 8000)
      }),
    ])
    return answer && typeof answer.ready === "boolean" ? answer : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** A courier client whose every call JYT answers. */
export class JytLinkCourier {
  readonly carrier = COD_CARRIER
  /** JYT quotes from the partner's own address on JYT, never from one we send. */
  readonly ratesNeedOriginPincode = false

  constructor(private readonly request: Request = linkRequest) {}

  async checkPinCode(pin: string): Promise<DelhiveryPinCodeResult> {
    const out = await this.request<LinkCodAnswer>(`/link/shipping/cod?pincode=${encodeURIComponent(pin)}`)
    return { serviceable: out?.serviceable === true, cod: out?.cod === true, prepaid: out?.serviceable === true }
  }

  async getRates(q: RateQuery): Promise<RateOption[]> {
    const out = await askJyt("Couldn't get the courier's price.", () =>
      this.request<{ rates: (RateOption & { carrier?: string })[]; unavailable?: { reason: string }[] }>("/link/shipping/rates", {
        body: {
          destination_pincode: q.destination_pincode,
          ...(q.destination_country ? { destination_country: q.destination_country } : {}),
          weight_grams: Math.max(1, Math.round(q.weight_grams)),
          ...(q.dimensions_cm ? { dimensions_cm: q.dimensions_cm } : {}),
          cod: true,
          ...(q.cod_amount ? { cod_amount: q.cod_amount } : {}),
          carriers: [COD_CARRIER],
        },
      })
    )
    return out?.rates ?? []
  }

  /** `reference_id` is the fulfilment's id: asked twice, JYT answers with the same parcel. */
  async createShipment(input: CreateShipmentInput): Promise<ShipmentResult> {
    if (input.payment_mode === "cod" && !(Number(input.cod_amount) > 0)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "There is no cash to collect on this parcel. Nothing was booked.")
    }
    const { to } = input
    const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max)
    const out = await askJyt(COD_NOT_BOOKED, () =>
      this.request<{ shipment: any }>("/link/shipping/book", {
        body: {
          carrier: COD_CARRIER,
          reference_id: input.reference_id,
          to: {
            name: text(to.name, 120),
            phone: text(to.phone, 20),
            ...(to.email ? { email: to.email } : {}),
            address_1: text(to.address_1, 255),
            ...(to.address_2 ? { address_2: text(to.address_2, 255) } : {}),
            city: text(to.city, 100),
            state: text(to.state || to.city, 100),
            pincode: text(to.pincode, 12),
            ...(to.country ? { country: to.country } : {}),
          },
          items: input.items.map((i) => ({
            name: text(i.name, 255) || "Item",
            ...(i.sku ? { sku: text(i.sku, 100) } : {}),
            quantity: Math.max(1, Math.round(Number(i.quantity) || 1)),
            unit_price: Math.max(0, Number(i.unit_price) || 0),
            ...(i.hsn ? { hsn: text(i.hsn, 20) } : {}),
          })),
          weight_grams: Math.max(1, Math.round(input.weight_grams)),
          ...(input.dimensions_cm ? { dimensions_cm: input.dimensions_cm } : {}),
          payment_mode: input.payment_mode,
          ...(input.payment_mode === "cod" ? { cod_amount: Number(input.cod_amount) } : {}),
          ...(Number(input.sub_total) >= 0 ? { sub_total: Number(input.sub_total) } : {}),
          ...(input.product_description ? { product_description: text(input.product_description, 255) } : {}),
        },
      })
    )
    const s = out?.shipment
    if (!s?.awb) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "JYT gave no tracking number for this parcel. Try again: it won't be booked twice.")
    }
    return {
      carrier: String(s.carrier || COD_CARRIER),
      awb: String(s.awb),
      tracking_number: String(s.awb),
      tracking_url: s.tracking_url ?? undefined,
      label_url: s.label_url ?? undefined,
      provider_refs: { via: LINK_VIA, jyt_link_shipment_id: s.id },
    }
  }

  async getLabel(ref: ShipmentRef): Promise<LabelResult> {
    const out = await askJyt("Couldn't get the label.", () =>
      this.request<{ label: LabelResult }>(`/link/shipping/label/${encodeURIComponent(awbOf(ref))}`)
    )
    return out?.label ?? {}
  }

  async track(ref: ShipmentRef): Promise<TrackingResult> {
    const out = await askJyt("Couldn't track the parcel.", () =>
      this.request<{ tracking: TrackingResult }>(`/link/shipping/track/${encodeURIComponent(awbOf(ref))}`)
    )
    return out.tracking
  }

  async cancelShipment(ref: ShipmentRef): Promise<{ success: boolean; raw?: any }> {
    const raw = await askJyt("The label was not cancelled.", () =>
      this.request<{ canceled: boolean }>("/link/shipping/cancel", { body: { awb: awbOf(ref) } })
    )
    return { success: raw?.canceled === true, raw }
  }

  async schedulePickup(input: SchedulePickupInput): Promise<SchedulePickupResult> {
    const out = await askJyt("The pickup was not booked.", () =>
      this.request<{ pickup: Record<string, any> }>("/link/shipping/pickup", {
        body: {
          awb: awbOf(input.ref),
          pickup_date: input.pickup_date,
          pickup_time: input.pickup_time,
          expected_package_count: input.expected_package_count || 1,
        },
      })
    )
    const p = out?.pickup ?? {}
    return {
      scheduled_date: p.scheduled_date ?? input.pickup_date,
      token: p.pickup_id ? String(p.pickup_id) : undefined,
      raw: { pickup_id: p.pickup_id ?? undefined, incoming_center_name: p.incoming_center_name ?? undefined },
    }
  }
}

/** The client that books a cash parcel on a dedicated server, or a plain refusal without a link. */
export function linkCourierForCod(request?: Request): JytLinkCourier {
  if (!isLinkConfigured()) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, COD_NEEDS_JYT)
  return new JytLinkCourier(request)
}
