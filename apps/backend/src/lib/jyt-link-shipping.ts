/**
 * #343 — couriers for a partner's dedicated instance, done on JYT.
 *
 * The instance asks over the JYT link (`/link/shipping/*`); JYT books on its
 * own carrier accounts with the same carrier code every JYT label uses
 * (`resolveShippingProvider`, the lane router, `ensureCarrierPickup`). Three
 * rules this file exists to keep:
 *
 *  1. The ship-from is ALWAYS the partner's own location on JYT (the stock
 *     location linked to their store's sales channel, picked the way partner
 *     labels pick it). The instance cannot name a ship-from: the request
 *     schema has no field for it, and nothing here reads one.
 *  2. Every booking is recorded against the partner (`link_shipment`) with
 *     its courier cost, so the cost reaches the partner's bill.
 *  3. Track / label / cancel find the parcel by (partner, AWB): an instance
 *     asking about an AWB that is not its partner's gets "not found".
 *
 * Lane choice (B2B vs parcel, CARRIER_B2B_ROUTING) stays on JYT: the provider
 * from `resolveShippingProvider` is already lane-routed.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import type { LinkCaller } from "./jyt-link"
import { pickPartnerShipFromLocation } from "../api/partners/lib/ship-from-location"
import { JYT_LINK_MODULE } from "../modules/jyt_link"
import { ensureCarrierPickup } from "../modules/shipping-providers/carrier-pickups"
import { DELHIVERY_WAREHOUSE_METADATA_KEY } from "../modules/shipping-providers/delhivery-warehouses"
import { resolveOriginAddress } from "../modules/shipping-providers/origin-address"
import type {
  CreateShipmentInput,
  Dimensions,
  RateOption,
  ShipmentAddress,
  ShipmentItem,
  ShippingProviderClient,
  TrackingResult,
} from "../modules/shipping-providers/provider-interface"
import { COD_CARRIER } from "../modules/shipping-providers/cod-carrier"
import { isSupportedCarrier, resolveShippingProvider } from "../modules/shipping-providers/resolver"
import { b2bRoutingEnabled, laneForShipment } from "../modules/shipping-providers/shipment-lane"
import { deriveFulfillmentState } from "../workflows/orders/shiprocket-attach-awb"

type Env = Record<string, string | undefined>

export type LinkShipFrom = {
  location_id: string
  name: string | null
  metadata: Record<string, any> | null
  address: ShipmentAddress
}

export type LinkShipmentRow = {
  id: string
  partner_id: string
  instance_audience: string
  reference_id: string
  carrier: string
  awb: string | null
  lane: string | null
  from_location_id: string
  weight_grams: number | null
  amount: number | null
  currency_code: string
  tracking_url: string | null
  label_url: string | null
  provider_refs: Record<string, any> | null
  status: "booked" | "canceled"
  last_tracking_status?: string | null
  canceled_at?: Date | string | null
  /** Cash the courier collects for this parcel, on JYT's account. */
  cod_amount?: number | null
  delivered_at?: Date | string | null
  metadata?: Record<string, any> | null
}

export type LinkShippingDeps = {
  provider(carrier: string): Promise<ShippingProviderClient>
  /** The partner's own ship-from on JYT, or null when they have none. */
  shipFrom(partnerId: string): Promise<LinkShipFrom | null>
  ensurePickup(
    carrier: string,
    locationId: string,
    opts: { metadata: Record<string, any> | null; name: string | null; lane: "b2b" | "b2c" }
  ): Promise<string>
  shipments: {
    list(filters: Record<string, unknown>): Promise<LinkShipmentRow[]>
    create(row: Omit<LinkShipmentRow, "id">): Promise<LinkShipmentRow>
    update(id: string, patch: Partial<LinkShipmentRow>): Promise<LinkShipmentRow>
  }
  env?: Env
  logger?: { warn?: (m: string) => void }
}

export type LinkRatesInput = {
  destination_pincode: string
  destination_country?: string
  weight_grams: number
  dimensions_cm?: Dimensions
  cod?: boolean
  cod_amount?: number
  declared_value?: number
  carriers?: string[]
}

export type LinkBookInput = {
  carrier: string
  /** The instance's own id for this parcel (its fulfillment id). Idempotency key. */
  reference_id: string
  to: ShipmentAddress
  items: ShipmentItem[]
  weight_grams: number
  dimensions_cm?: Dimensions
  payment_mode: "prepaid" | "cod"
  cod_amount?: number
  sub_total?: number
  preferred_courier_id?: number | string
  product_description?: string
}

const DEFAULT_RATE_CARRIERS = ["shiprocket", "delhivery"]

const notFound = () =>
  new MedusaError(MedusaError.Types.NOT_FOUND, "No shipment with that AWB for this partner")

function requireCarrier(carrier: string) {
  if (!isSupportedCarrier(carrier)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unknown carrier: ${carrier}`)
  }
}

async function requireShipFrom(deps: LinkShippingDeps, partnerId: string): Promise<LinkShipFrom> {
  const from = await deps.shipFrom(partnerId)
  if (!from) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "This partner has no ship-from location with a full address on JYT. Add one before booking couriers."
    )
  }
  return from
}

/** Carrier-side order id: unique on JYT's SHARED carrier accounts, ≤ 50 chars. */
export function carrierReference(partnerId: string, referenceId: string): string {
  return `L${partnerId.slice(-6)}-${referenceId}`.slice(0, 50)
}

export async function linkRates(deps: LinkShippingDeps, caller: LinkCaller, input: LinkRatesInput) {
  const from = await requireShipFrom(deps, caller.partner_id)
  const carriers = input.carriers?.length
    ? input.carriers
    : String(deps.env?.JYT_LINK_RATE_CARRIERS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
  const list = carriers.length ? carriers : DEFAULT_RATE_CARRIERS
  const rates: (RateOption & { carrier: string })[] = []
  const unavailable: { carrier: string; reason: string }[] = []
  for (const carrier of list) {
    if (!isSupportedCarrier(carrier)) {
      unavailable.push({ carrier, reason: "unknown carrier" })
      continue
    }
    try {
      const provider = await deps.provider(carrier)
      if (!provider.getRates) {
        unavailable.push({ carrier, reason: "carrier does not quote" })
        continue
      }
      const options = await provider.getRates({
        origin_pincode: from.address.pincode,
        destination_pincode: input.destination_pincode,
        destination_country: input.destination_country,
        weight_grams: input.weight_grams,
        dimensions_cm: input.dimensions_cm,
        cod: input.cod,
        cod_amount: input.cod_amount,
        declared_value: input.declared_value,
      })
      for (const o of options || []) rates.push({ ...o, carrier })
    } catch (e: any) {
      unavailable.push({ carrier, reason: e?.message || "quote failed" })
    }
  }
  return {
    origin: { location_id: from.location_id, pincode: from.address.pincode },
    rates,
    unavailable,
  }
}

/** The courier cost of a booking: what the carrier said, else a quote for the same parcel. */
export async function bookingCost(
  provider: ShippingProviderClient,
  refs: Record<string, any> | undefined,
  query: { origin: string; input: LinkBookInput }
): Promise<{ amount: number | null; currency_code: string }> {
  const quoted = refs?.courier_rate
  if (quoted != null && Number.isFinite(Number(quoted))) {
    return { amount: Number(quoted), currency_code: String(refs?.courier_rate_currency || "inr").toLowerCase() }
  }
  if (!provider.getRates) return { amount: null, currency_code: "inr" }
  try {
    const options = await provider.getRates({
      origin_pincode: query.origin,
      destination_pincode: query.input.to.pincode,
      destination_country: query.input.to.country,
      weight_grams: query.input.weight_grams,
      dimensions_cm: query.input.dimensions_cm,
      cod: query.input.payment_mode === "cod",
      cod_amount: query.input.cod_amount,
    })
    const pick =
      (query.input.preferred_courier_id != null &&
        options.find((o) => String(o.courier_id) === String(query.input.preferred_courier_id))) ||
      options.slice().sort((a, b) => a.amount - b.amount)[0]
    return pick
      ? { amount: Number(pick.amount), currency_code: String(pick.currency_code || "inr").toLowerCase() }
      : { amount: null, currency_code: "inr" }
  } catch {
    return { amount: null, currency_code: "inr" }
  }
}

export async function linkBook(deps: LinkShippingDeps, caller: LinkCaller, input: LinkBookInput) {
  requireCarrier(input.carrier)
  if (input.payment_mode === "cod" && !(Number(input.cod_amount) > 0)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "cod_amount is required for a COD parcel")
  }

  // A retry of the same parcel gets the same booking, never a second AWB.
  const [existing] = await deps.shipments.list({
    partner_id: caller.partner_id,
    reference_id: input.reference_id,
    status: "booked",
  })
  if (existing) return { shipment: existing, reused: true }

  const from = await requireShipFrom(deps, caller.partner_id)
  const env = deps.env ?? process.env
  const lane: "b2b" | "b2c" = b2bRoutingEnabled(env)
    ? laneForShipment({ weight_grams: input.weight_grams, dimensions_cm: input.dimensions_cm }, env).lane
    : "b2c"
  const pickupName = await deps.ensurePickup(input.carrier, from.location_id, {
    metadata: from.metadata,
    name: from.name,
    lane,
  })
  const provider = await deps.provider(input.carrier)

  const shipmentInput: CreateShipmentInput = {
    reference_id: carrierReference(caller.partner_id, input.reference_id),
    payment_mode: input.payment_mode,
    cod_amount: input.payment_mode === "cod" ? input.cod_amount : undefined,
    pickup_location_name: pickupName,
    from: from.address,
    to: input.to,
    items: input.items,
    weight_grams: input.weight_grams,
    dimensions_cm: input.dimensions_cm,
    sub_total: input.sub_total,
    preferred_courier_id: input.preferred_courier_id as any,
    product_description: input.product_description,
  } as CreateShipmentInput
  const result = await provider.createShipment(shipmentInput)

  const cost = await bookingCost(provider, result.provider_refs, { origin: from.address.pincode, input })
  try {
    const shipment = await deps.shipments.create({
      partner_id: caller.partner_id,
      instance_audience: caller.audience,
      reference_id: input.reference_id,
      carrier: input.carrier,
      awb: result.awb || result.tracking_number || null,
      lane: (result.provider_refs?.carrier_lane as string) || lane,
      from_location_id: from.location_id,
      weight_grams: input.weight_grams,
      amount: cost.amount,
      currency_code: cost.currency_code,
      tracking_url: result.tracking_url ?? null,
      label_url: result.label_url ?? null,
      provider_refs: result.provider_refs ?? null,
      status: "booked",
      cod_amount: input.payment_mode === "cod" ? input.cod_amount! : null,
      // The collection is asked for by this name later.
      metadata: { pickup_location_name: pickupName },
    })
    return { shipment, reused: false }
  } catch (e: any) {
    // The carrier already took the booking: say so loudly rather than lose
    // the AWB, so it can be recorded by hand and billed.
    deps.logger?.warn?.(
      `[jyt-link] booked ${input.carrier} AWB ${result.awb} for partner ${caller.partner_id} but could not record it: ${e?.message}`
    )
    throw e
  }
}

async function ownShipment(deps: LinkShippingDeps, caller: LinkCaller, awb: string): Promise<LinkShipmentRow> {
  if (!awb) throw notFound()
  const [row] = await deps.shipments.list({ partner_id: caller.partner_id, awb })
  if (!row || row.partner_id !== caller.partner_id) throw notFound()
  return row
}

/** PURE — the carrier says the parcel is going back to the sender ("RTO In Transit", "Returned to origin"). */
export const isReturningToSender = (status: unknown) =>
  /\brto\b|return(ed|ing)?\s+to\s+(origin|sender|shipper)/i.test(String(status || ""))

const stripRaw = <T extends { raw?: unknown }>(o: T): Omit<T, "raw"> => {
  const { raw: _raw, ...rest } = o
  return rest
}

/**
 * Write down what the carrier said about a parcel. `delivered_at` is set once,
 * and only for a parcel handed to the buyer: one coming back collected no cash.
 */
export async function noteLinkTracking(
  deps: Pick<LinkShippingDeps, "shipments">,
  row: LinkShipmentRow,
  tracking: TrackingResult | null | undefined
): Promise<{ delivered: boolean }> {
  const status = tracking?.current_status
  if (!status) return { delivered: !!row.delivered_at }
  const code = Number(tracking.current_status_code)
  const delivered =
    !row.delivered_at &&
    row.status === "booked" &&
    !isReturningToSender(status) &&
    deriveFulfillmentState(Number.isFinite(code) ? code : undefined, status) === "delivered"
  const patch: Partial<LinkShipmentRow> = {
    ...(status !== row.last_tracking_status ? { last_tracking_status: status } : {}),
    ...(delivered ? { delivered_at: new Date() } : {}),
  }
  if (Object.keys(patch).length) await deps.shipments.update(row.id, patch)
  return { delivered: delivered || !!row.delivered_at }
}

/**
 * May this seller take cash on delivery, and (with a PIN) at that PIN? JYT's
 * own Delhivery answers. `ready` false = there is no address to send from yet,
 * or one the courier would refuse to collect from (no phone, never registered).
 */
export async function linkCodCheck(deps: LinkShippingDeps, caller: LinkCaller, pincode?: string) {
  const from = await deps.shipFrom(caller.partner_id)
  if (!from || !(from.address.phone || from.metadata?.[DELHIVERY_WAREHOUSE_METADATA_KEY])) {
    return { ready: false, serviceable: false, cod: false }
  }
  const provider: any = await deps.provider(COD_CARRIER)
  if (!pincode) return { ready: true, serviceable: null, cod: null }
  const pin = await provider.checkPinCode(pincode)
  return { ready: true, serviceable: pin?.serviceable === true, cod: pin?.cod === true }
}

export type LinkPickupInput = {
  awb: string
  pickup_date: string
  pickup_time: string
  expected_package_count?: number
}

/** Ask the courier to collect one of this partner's parcels, from the place it was booked from. */
export async function linkPickup(deps: LinkShippingDeps, caller: LinkCaller, input: LinkPickupInput) {
  const row = await ownShipment(deps, caller, input.awb)
  if (row.status === "canceled") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This parcel's label was cancelled.")
  }
  const provider = await deps.provider(row.carrier)
  if (!provider.schedulePickup) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Pickup scheduling is not supported by ${row.carrier}`)
  }
  const from = await deps.shipFrom(caller.partner_id)
  const result = await provider.schedulePickup({
    // Recorded at booking: the parcel waits at THAT place, wherever they send from now.
    pickup_location_name:
      row.metadata?.pickup_location_name ||
      (await deps.ensurePickup(row.carrier, row.from_location_id, {
        metadata: from?.location_id === row.from_location_id ? from.metadata : null,
        name: from?.name ?? null,
        lane: row.lane === "b2b" ? "b2b" : "b2c",
      })),
    pickup_date: input.pickup_date,
    pickup_time: input.pickup_time,
    expected_package_count: input.expected_package_count || 1,
    ref: { awb: row.awb!, provider_refs: row.provider_refs ?? undefined },
    ...(from?.location_id === row.from_location_id ? { from: from.address } : {}),
  })
  const raw = (result.raw as Record<string, any>) || {}
  return {
    pickup: {
      pickup_id: raw.pickup_id || result.token || null,
      scheduled_date: result.scheduled_date ?? input.pickup_date,
      incoming_center_name: raw.incoming_center_name ?? null,
    },
  }
}

export async function linkTrack(deps: LinkShippingDeps, caller: LinkCaller, awb: string) {
  const row = await ownShipment(deps, caller, awb)
  const provider = await deps.provider(row.carrier)
  const tracking = await provider.track({ awb: row.awb!, provider_refs: row.provider_refs ?? undefined })
  await noteLinkTracking(deps, row, tracking)
  return { tracking: stripRaw(tracking), shipment_status: row.status }
}

export async function linkLabel(deps: LinkShippingDeps, caller: LinkCaller, awb: string) {
  const row = await ownShipment(deps, caller, awb)
  const provider = await deps.provider(row.carrier)
  try {
    const label = await provider.getLabel({ awb: row.awb!, provider_refs: row.provider_refs ?? undefined })
    if (label?.label_url && label.label_url !== row.label_url) {
      await deps.shipments.update(row.id, { label_url: label.label_url })
    }
    return { label: stripRaw(label) }
  } catch (e) {
    if (row.label_url) return { label: { label_url: row.label_url } }
    throw e
  }
}

export async function linkCancel(deps: LinkShippingDeps, caller: LinkCaller, awb: string) {
  const row = await ownShipment(deps, caller, awb)
  if (row.status === "canceled") return { canceled: true, already: true }
  if (row.delivered_at) {
    // Cancelled, a delivered COD parcel's cash would vanish from what JYT owes.
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This parcel was already delivered.")
  }
  const provider = await deps.provider(row.carrier)
  const out = await provider.cancelShipment({ awb: row.awb!, provider_refs: row.provider_refs ?? undefined })
  if (!out?.success) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${row.carrier} did not cancel AWB ${row.awb}`)
  }
  await deps.shipments.update(row.id, { status: "canceled", canceled_at: new Date() })
  return { canceled: true, already: false }
}

// ─── Real wiring ─────────────────────────────────────────────────────────────

/**
 * A partner's ship-from on JYT, with no auth context: the locations linked to
 * their store's default sales channel, minus drop-ship points, picked like
 * partner labels pick (`resolvePartnerShipFromLocation`). Null when the
 * partner is unknown, switched off, or the location has no full address.
 */
export async function resolveLinkShipFrom(
  container: MedusaContainer,
  partnerId: string
): Promise<LinkShipFrom | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "status", "stores.default_sales_channel_id"],
    filters: { id: partnerId },
  })
  const partner = partners?.[0]
  if (!partner || partner.status === "inactive") return null
  const channelId = (partner.stores || []).find((s: any) => s?.default_sales_channel_id)?.default_sales_channel_id
  if (!channelId) return null

  const { data: channels } = await query.graph({
    entity: "sales_channels",
    fields: [
      "stock_locations.id",
      "stock_locations.name",
      "stock_locations.metadata",
      "stock_locations.address.phone",
      "stock_locations.address.postal_code",
    ],
    filters: { id: channelId },
  })
  const locations = ((channels?.[0]?.stock_locations || []) as any[]).filter(
    (loc) => loc?.id && !(loc?.metadata as any)?.dropship_supplier_partner_id
  )
  const picked = pickPartnerShipFromLocation(
    locations.map((loc) => ({
      id: loc.id,
      pickup_nickname: (loc?.metadata as any)?.shiprocket_pickup_location ?? null,
      phone: loc?.address?.phone ?? null,
      postal_code: loc?.address?.postal_code ?? null,
    }))
  )
  if (!picked) return null
  const address = await resolveOriginAddress(container, picked.id)
  if (!address) return null
  const loc = locations.find((l) => l.id === picked.id)
  return { location_id: picked.id, name: loc?.name ?? null, metadata: loc?.metadata ?? null, address }
}

const MAX_COD_TRACKED_PER_RUN = 1000
/** A parcel that came back, or was lost, never delivers: stop asking after this. */
const COD_TRACKED_DAYS = 60

/**
 * JYT asks the courier itself about every open cash-on-delivery parcel booked
 * over the link: JYT owes the seller that cash, so it must learn of the
 * delivery even when the seller's server has stopped asking.
 */
export async function syncLinkCodTracking(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const deps = containerLinkShippingDeps(container)
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const open: LinkShipmentRow[] = await svc.listLinkShipments(
    {
      status: "booked",
      delivered_at: null,
      cod_amount: { $gt: 0 },
      created_at: { $gte: new Date(Date.now() - COD_TRACKED_DAYS * 86_400_000) },
    },
    { take: MAX_COD_TRACKED_PER_RUN, order: { created_at: "ASC" } }
  )
  let delivered = 0
  for (const row of open) {
    if (!row.awb) continue
    try {
      const provider = await deps.provider(row.carrier)
      const tracking = await provider.track({ awb: row.awb, provider_refs: row.provider_refs ?? undefined })
      if ((await noteLinkTracking(deps, row, tracking)).delivered) delivered++
    } catch (e: any) {
      logger.warn(`[jyt-link-cod] AWB ${row.awb} failed: ${e?.message || e}`)
    }
  }
  if (open.length) logger.info(`[jyt-link-cod] checked=${open.length} delivered=${delivered}`)
  return { checked: open.length, delivered }
}

export function containerLinkShippingDeps(container: MedusaContainer): LinkShippingDeps {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  return {
    provider: (carrier) => resolveShippingProvider(container, carrier),
    shipFrom: (partnerId) => resolveLinkShipFrom(container, partnerId),
    ensurePickup: (carrier, locationId, opts) => ensureCarrierPickup(container, carrier, locationId, opts),
    shipments: {
      list: (filters) => svc.listLinkShipments(filters, { take: 1, order: { created_at: "DESC" } }),
      create: (row) => svc.createLinkShipments(row),
      update: (id, patch) => svc.updateLinkShipments({ id, ...patch }),
    },
    env: process.env,
    logger,
  }
}
