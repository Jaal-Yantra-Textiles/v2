import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { resolveBuyerType, type ResolvedBuyer } from "../../../lib/buyer-type"
import {
  missingDestinationAddressFields,
  resolveInventoryDestinationAddress,
} from "../../inventory_orders/lib/inventory-order-shipment"

/**
 * Where a finished run's goods should be SENT, as staff set it on the run:
 * one of our stock locations, or the customer of an order.
 *
 * The run holds three typed columns (`send_to_kind`, `send_to_location_id`,
 * `send_to_order_id`). This file is the whole rule set around them: what a
 * staff write may store, what a partner is shown, and which destination a
 * transfer ends up using. The pure parts take plain rows so they can be
 * tested without a container.
 *
 * A child run does NOT inherit its parent's destination. A middle stage that
 * inherited "the customer" would ship half-made goods to them; a missing
 * destination only costs a question to JYT.
 */

export type SendToKind = "location" | "customer"

export type RunSendToColumns = {
  send_to_kind?: SendToKind | null
  send_to_location_id?: string | null
  send_to_order_id?: string | null
}

export type RunForSendTo = RunSendToColumns & {
  id: string
  order_id?: string | null
}

export type SendToWriteBody = {
  kind: SendToKind | null
  location_id?: string | null
  order_id?: string | null
}

const present = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0

/**
 * PURE: what a staff write stores. `kind: null` clears all three columns.
 * A customer destination with no order named falls back to the run's own
 * order, and is refused when the run has none.
 */
export function planSendToWrite(
  body: SendToWriteBody,
  run: { order_id?: string | null }
): Required<RunSendToColumns> {
  if (body.kind === null) {
    return { send_to_kind: null, send_to_location_id: null, send_to_order_id: null }
  }
  if (body.kind === "location") {
    if (!present(body.location_id)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "location_id is required when the goods go to a location."
      )
    }
    return {
      send_to_kind: "location",
      send_to_location_id: body.location_id.trim(),
      send_to_order_id: null,
    }
  }
  const orderId = present(body.order_id)
    ? body.order_id.trim()
    : present(run.order_id)
      ? run.order_id
      : null
  if (!orderId) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "This run is not linked to a customer order. Pass order_id: the order whose shipping address the goods go to."
    )
  }
  return {
    send_to_kind: "customer",
    send_to_location_id: null,
    send_to_order_id: orderId,
  }
}

/** PURE: the destination the run states, or null when staff have not said. */
export function runSendToTarget(
  run: RunSendToColumns | null | undefined
): { kind: "location"; locationId: string } | { kind: "customer"; orderId: string } | null {
  if (run?.send_to_kind === "location" && present(run.send_to_location_id)) {
    return { kind: "location", locationId: run.send_to_location_id }
  }
  if (run?.send_to_kind === "customer" && present(run.send_to_order_id)) {
    return { kind: "customer", orderId: run.send_to_order_id }
  }
  return null
}

/**
 * PURE: who set the destination, or null when none is set. A run set before
 * this was recorded is read from the place itself: a customer, or a warehouse
 * that is not the producer's, can only have come from JYT.
 */
export function sendToSetBy(
  run: (RunSendToColumns & { send_to_set_by?: string | null }) | null | undefined,
  producerLocationIds: string[]
): "jyt" | "producer" | null {
  const target = runSendToTarget(run)
  if (!target) return null
  if (run?.send_to_set_by === "jyt" || target.kind === "customer") return "jyt"
  if (run?.send_to_set_by === "producer" || run?.send_to_set_by === "default") return "producer"
  return producerLocationIds.includes(target.locationId) ? "producer" : "jyt"
}

export type TransferDestination =
  | { kind: "location"; locationId: string; source: "request" | "run" }
  | { kind: "customer"; orderId: string; source: "run" }

/**
 * PURE: which destination a transfer uses.
 *
 * - No `to_location_id` sent: the run's destination, or a refusal when the run
 *   has none.
 * - A `to_location_id` sent and the run has no destination: that location (as
 *   before this existed).
 * - A `to_location_id` sent that differs from what staff set: a PARTNER is
 *   refused, staff may override.
 */
export function resolveTransferDestination(args: {
  run: RunSendToColumns
  requestedLocationId?: string | null
  audience: "admin" | "partner"
}): TransferDestination {
  const set = runSendToTarget(args.run)
  const requested = present(args.requestedLocationId)
    ? args.requestedLocationId.trim()
    : null

  if (!requested) {
    if (!set) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        args.audience === "partner"
          ? "No destination is set for this work yet. Ask JYT where to send it."
          : "This run has no 'send to' destination. Set one on the run, or pass to_location_id."
      )
    }
    return set.kind === "location"
      ? { kind: "location", locationId: set.locationId, source: "run" }
      : { kind: "customer", orderId: set.orderId, source: "run" }
  }

  if (set && args.audience === "partner") {
    const same = set.kind === "location" && set.locationId === requested
    if (!same) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "JYT has set where this work goes. Send it there, or ask JYT to change the destination."
      )
    }
  }
  return { kind: "location", locationId: requested, source: "request" }
}

/**
 * What a partner (and our own admin page) is shown. For a customer this is
 * the shipping label and nothing more: no email, no customer id, no order
 * totals.
 */
export type SendToView = {
  kind: SendToKind
  /** Warehouse name, or the customer's name as it goes on the label. */
  name: string | null
  /** "City 176215", for a one-line read. */
  summary: string | null
  /** Only for a location. */
  location_id: string | null
  address_1: string | null
  address_2: string | null
  city: string | null
  province: string | null
  postal_code: string | null
  country_code: string | null
  phone: string | null
  /** What a courier booking would still need ("pincode", "phone"...). */
  missing: string[]
}

const str = (v: unknown): string | null => (present(v) ? String(v).trim() : null)

function viewFromAddress(
  kind: SendToKind,
  address: Record<string, any>,
  name: string | null,
  locationId: string | null
): SendToView {
  const city = str(address.city)
  const postal = str(address.postal_code)
  return {
    kind,
    name,
    summary: [city, postal].filter(Boolean).join(" ") || null,
    location_id: locationId,
    address_1: str(address.address_1),
    address_2: str(address.address_2),
    city,
    province: str(address.province),
    postal_code: postal,
    country_code: str(address.country_code),
    phone: str(address.phone),
    missing: missingDestinationAddressFields(address),
  }
}

/**
 * PURE: the `send_to` object for one run from the rows it points at.
 * Null when staff have not set a destination. A destination whose location or
 * order can no longer be read still comes back (with nulls and `missing`), so
 * the screen says "set, but incomplete" instead of "not set".
 */
export function buildSendToView(
  run: RunSendToColumns | null | undefined,
  rows: {
    location?: { id: string; name?: string | null; address?: Record<string, any> | null } | null
    order?: { id: string; shipping_address?: Record<string, any> | null } | null
  }
): SendToView | null {
  const target = runSendToTarget(run)
  if (!target) return null

  if (target.kind === "location") {
    const loc = rows.location
    const address = resolveInventoryDestinationAddress(null, loc?.address, loc?.name)
    return viewFromAddress("location", address, str(loc?.name), target.locationId)
  }

  const address = resolveInventoryDestinationAddress(
    rows.order?.shipping_address,
    null,
    null
  )
  const name =
    [str(address.first_name), str(address.last_name)].filter(Boolean).join(" ") ||
    str(address.company)
  return viewFromAddress("customer", address, name, null)
}

export async function readSendToLocations(
  container: MedusaContainer,
  ids: string[]
): Promise<Map<string, any>> {
  const out = new Map<string, any>()
  if (!ids.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "address.*"],
    filters: { id: ids },
  })
  for (const row of data || []) out.set(row.id, row)
  return out
}

export async function readSendToOrders(
  container: MedusaContainer,
  ids: string[]
): Promise<Map<string, any>> {
  const out = new Map<string, any>()
  if (!ids.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    // metadata + customer: who the buyer is (business or individual), which
    // decides the courier lane of a run sent to them (#2949).
    fields: [
      "id",
      "display_id",
      "shipping_address.*",
      "metadata",
      "customer.id",
      "customer.company_name",
      "customer.metadata",
    ],
    filters: { id: ids },
  })
  for (const row of data || []) out.set(row.id, row)
  return out
}

/**
 * `send_to` for many runs in two reads (one for locations, one for orders).
 * A failed read leaves the destination "set, but unreadable" and never
 * throws: this decorates a run read, and must not fail it.
 */
export async function resolveRunsSendTo(
  container: MedusaContainer,
  runs: Array<RunSendToColumns & { id: string }>
): Promise<Map<string, SendToView | null>> {
  const targets = runs.map((run) => ({ run, target: runSendToTarget(run) }))
  const locationIds = new Set<string>()
  const orderIds = new Set<string>()
  for (const { target } of targets) {
    if (target?.kind === "location") locationIds.add(target.locationId)
    if (target?.kind === "customer") orderIds.add(target.orderId)
  }

  const [locations, orders] = await Promise.all([
    readSendToLocations(container, [...locationIds]).catch(() => new Map<string, any>()),
    readSendToOrders(container, [...orderIds]).catch(() => new Map<string, any>()),
  ])

  const out = new Map<string, SendToView | null>()
  for (const { run, target } of targets) {
    out.set(
      run.id,
      buildSendToView(run, {
        location: target?.kind === "location" ? locations.get(target.locationId) : null,
        order: target?.kind === "customer" ? orders.get(target.orderId) : null,
      })
    )
  }
  return out
}

/**
 * #2949: the buyer a run's goods go to, and what that means for the courier
 * lane. Read-only, for screens. Null unless the run is set to go to a
 * customer.
 *
 *  - `lane`: "b2b" for a business buyer (B2B whatever it weighs); "by_weight"
 *    for an individual or an untyped buyer (B2B only above the weight
 *    threshold, and only when B2B routing is on).
 *  - `gstin` is for staff screens; `buyerForPartner` drops it to a yes/no.
 */
export type SendToBuyer = ResolvedBuyer & { lane: "b2b" | "by_weight" }

/** PURE. The buyer view from a send-to order row (see `readSendToOrders`). */
export function buildSendToBuyer(
  run: RunSendToColumns | null | undefined,
  order: { metadata?: Record<string, unknown> | null; customer?: any } | null | undefined
): SendToBuyer | null {
  if (runSendToTarget(run)?.kind !== "customer" || !order) return null
  const buyer = resolveBuyerType(order, order.customer)
  return { ...buyer, lane: buyer.type === "business" ? "b2b" : "by_weight" }
}

/**
 * PURE. What a partner is shown about the buyer: their type, company name
 * and the lane, and only whether a GSTIN is on file (not the number).
 */
export function buyerForPartner(buyer: SendToBuyer | null): {
  type: SendToBuyer["type"]
  company_name: string | null
  gstin_on_file: boolean
  lane: SendToBuyer["lane"]
} | null {
  if (!buyer) return null
  return {
    type: buyer.type,
    company_name: buyer.company_name ?? null,
    gstin_on_file: !!buyer.gstin,
    lane: buyer.lane,
  }
}

/** The buyer for one run; null when not a customer leg or unreadable. */
export async function resolveRunSendToBuyer(
  container: MedusaContainer,
  run: RunSendToColumns & { id: string }
): Promise<SendToBuyer | null> {
  const target = runSendToTarget(run)
  if (target?.kind !== "customer") return null
  const orders = await readSendToOrders(container, [target.orderId]).catch(
    () => new Map<string, any>()
  )
  return buildSendToBuyer(run, orders.get(target.orderId))
}

export async function resolveRunSendTo(
  container: MedusaContainer,
  run: RunSendToColumns & { id: string }
): Promise<SendToView | null> {
  return (await resolveRunsSendTo(container, [run])).get(run.id) ?? null
}

/**
 * Check a planned staff write against the real rows: the location must exist;
 * a customer's order must exist and carry an address a courier would accept.
 */
export async function assertSendToWritable(
  container: MedusaContainer,
  columns: RunSendToColumns
): Promise<void> {
  const target = runSendToTarget(columns)
  if (!target) return

  if (target.kind === "location") {
    const found = await readSendToLocations(container, [target.locationId])
    if (!found.has(target.locationId)) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Stock location ${target.locationId} not found`
      )
    }
    return
  }

  const found = await readSendToOrders(container, [target.orderId])
  const order = found.get(target.orderId)
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${target.orderId} not found`)
  }
  const address = resolveInventoryDestinationAddress(order.shipping_address, null, null)
  const missing = missingDestinationAddressFields(address)
  if (missing.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Order ${order.display_id ? `#${order.display_id}` : order.id} has an incomplete shipping address (missing ${missing.join(", ")}). Complete it before sending goods to this customer.`
    )
  }
}
