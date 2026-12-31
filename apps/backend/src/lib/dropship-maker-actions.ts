/**
 * What a drop-ship MAKER can do to an order — accept it, or say no — in one
 * place, so the partner app and a WhatsApp button tap run the SAME code
 * (#3096 follow-up). The routes are thin wrappers over these.
 *
 * Ownership is always `loadSupplierShipments(partnerId, orderId)`: an order
 * that is not this maker's comes back empty and is answered as "not found"
 * before anything is written.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import partnerStoresLink from "../links/partner-stores-link"
import { declineMakerOrderWorkflow } from "../workflows/jyt-link/maker-orders"
import { alertAdmin } from "./payments/purchase-bill-payu"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import {
  acceptSupplierShipment,
  DROPSHIP_ACCEPT_KEY,
  DROPSHIP_DECLINES_KEY,
  loadSupplierShipments,
  readDropshipDeclines,
  type SupplierShipment,
} from "./dropship-supplier"
import { DROPSHIP_PAY_KEY, lockSupplierPayBestEffort } from "./dropship-supplier-pay"
import { acceptMakerOrder, containerMakerOrderDeps, makerSideOrders } from "./jyt-link-maker-orders"
import { isLinkMakerOrderId, loadLinkMakerShipments } from "./jyt-link-maker-shipments"
import { sellerChannels, syncStoreFeeLedger } from "./seller-store-settlement"
import { ensureDropshipManualOption } from "./dropship"
import { emailBuyerDropshipPreparing } from "./dropship-buyer-email"
import { ensureOrderFulfillment } from "../workflows/orders/fulfillment-context"
import { createShiprocketShipmentForFulfillment } from "../workflows/orders/shiprocket-shipment"

export type AcceptedDropship = {
  shipment: any
  supplier_pay: { amount: number; currency: "inr" } | null
}

/** The maker takes the order on. Their pay is fixed now. Idempotent: a second accept changes nothing. */
export async function acceptDropship(container: any, partnerId: string, orderId: string): Promise<AcceptedDropship> {
  if (isLinkMakerOrderId(orderId)) {
    // #3062 — an order from a dedicated instance; the pay was fixed by the agreement.
    await acceptMakerOrder(containerMakerOrderDeps(container), partnerId, orderId)
    const [after] = await loadLinkMakerShipments(container, partnerId, { orderId })
    if (!after) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
    return { shipment: after, supplier_pay: { amount: after.pay.amount, currency: "inr" } }
  }
  const [shipment] = await loadSupplierShipments(container, partnerId, { orderId })
  if (!shipment) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  if (!shipment.can_accept && shipment.status === "new") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, shipment.blocked_reason || "This order cannot be accepted.")
  }
  await acceptSupplierShipment(container, partnerId, shipment)
  // #2732 — the supplier's pay is fixed when they take the order on.
  const pay = await lockSupplierPayBestEffort(container, partnerId, shipment)
  // The fee ledger follows: 15% on the seller's cut now the maker's pay is fixed.
  await syncStoreFeeLedger(container, shipment.order_id)
  const [after] = await loadSupplierShipments(container, partnerId, { orderId })
  return { shipment: after ?? shipment, supplier_pay: pay ? { amount: pay.total, currency: "inr" } : null }
}

export const DECLINE_AFTER_LABEL =
  "A courier label is booked for this order, so it can no longer be declined here. Ask JYT to cancel the label first."

/** PURE — may this maker still say no to this shipment? Null when yes, else the reason. */
export function whyCannotDecline(shipment: Pick<SupplierShipment, "status">): string | null {
  if (shipment.status === "new" || shipment.status === "accepted") return null
  if (shipment.status === "label_booked") return DECLINE_AFTER_LABEL
  return "This order has already left your workshop."
}

/**
 * The maker says no. Before a label only.
 *
 * Shared store (gap 3 of #3096): the decline is recorded on the order, the
 * maker's acceptance and fixed pay are taken off (they will not be paid for
 * it), the store fee goes back onto the whole sale, and the order goes back to
 * the seller to fulfil — or to JYT to move to another maker. No refund and no
 * reassignment happen on their own. The seller and JYT staff are told once.
 *
 * Dedicated instance (#3062): unchanged — the existing workflow.
 */
export async function declineDropship(
  container: any,
  partnerId: string,
  orderId: string,
  reasonRaw: string
): Promise<{ declined: true; order_id: string; seller_told: boolean }> {
  const reason = String(reasonRaw || "").trim()
  if (reason.length < 3) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say why you cannot take this order. The seller reads it.")
  }

  if (isLinkMakerOrderId(orderId)) {
    const [row] = await makerSideOrders(containerMakerOrderDeps(container), partnerId, { id: orderId })
    if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
    await declineMakerOrderWorkflow(container).run({
      input: { order: { id: row.id, partner_id: row.partner_id }, maker_partner_id: partnerId, reason },
    })
    return { declined: true, order_id: row.id, seller_told: true }
  }

  const [shipment] = await loadSupplierShipments(container, partnerId, { orderId })
  if (!shipment) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  const why = whyCannotDecline(shipment)
  if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)

  // Re-read right before writing so another write to the order's metadata a
  // moment ago is kept.
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "display_id", "sales_channel_id", "metadata"],
    filters: { id: orderId },
  })
  const order = data?.[0]
  const metadata = { ...((order?.metadata as any) || {}) }
  const declines = readDropshipDeclines(metadata)
  if (!declines.some((d) => d.partner_id === partnerId && d.location_id === shipment.ship_from.location_id)) {
    declines.push({
      partner_id: partnerId,
      location_id: shipment.ship_from.location_id,
      reason: reason.slice(0, 500),
      declined_at: new Date().toISOString(),
    })
  }
  metadata[DROPSHIP_DECLINES_KEY] = declines
  // Their acceptance and their fixed pay go: this maker is not paid for an order they declined.
  // 🔴 Medusa MERGES order metadata on update: a key left out survives. An
  // empty string is how a key is removed.
  if ((metadata[DROPSHIP_ACCEPT_KEY] as any)?.partner_id === partnerId) metadata[DROPSHIP_ACCEPT_KEY] = ""
  if ((metadata[DROPSHIP_PAY_KEY] as any)?.partner_id === partnerId) metadata[DROPSHIP_PAY_KEY] = ""
  const orders: any = container.resolve(Modules.ORDER)
  await orders.updateOrders(orderId, { metadata })
  // The store fee was on the seller's cut (goods − maker pay); now it is on the whole sale.
  await syncStoreFeeLedger(container, orderId)

  const ref = order?.display_id != null ? `#${order.display_id}` : orderId
  const sellerId = await sellerPartnerOfChannel(container, order?.sales_channel_id)
  let sellerTold = false
  if (sellerId) {
    sellerTold = await createPartnerNotification(container, {
      partner_id: sellerId,
      title: `The maker cannot ship order ${ref}`,
      description:
        `They said: "${reason.slice(0, 200)}". The order is back with you: ship it yourself, ` +
        `or ask JYT to move it to another maker. The buyer has not been refunded.`,
      url: `/orders/${orderId}`,
      resource_type: "order",
      resource_id: orderId,
      trigger_type: "dropship.order_declined",
      idempotency_key: `dropship:declined:${orderId}:${partnerId}`,
    })
  }
  await alertAdmin(
    container,
    `Drop-ship maker declined order ${ref}`,
    `Maker ${partnerId} said no ("${reason.slice(0, 200)}"). ` +
      (sellerId ? `Seller ${sellerId} has been told.` : "No single seller owns this store — move it or ship it.") +
      " Nothing was refunded and no other maker was chosen."
  )
  return { declined: true, order_id: orderId, seller_told: sellerTold }
}

/** The one partner whose own store sells on this channel, or null (JYT's store, or shared). */
export async function sellerPartnerOfChannel(container: any, channelId: string | null | undefined): Promise<string | null> {
  if (!channelId) return null
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: links }, { data: stores }] = await Promise.all([
    query.graph({ entity: partnerStoresLink.entryPoint, fields: ["partner_id", "store_id"] }),
    query.graph({ entity: "store", fields: ["id", "name", "default_sales_channel_id"] }),
  ])
  const owners = Array.from(new Set<string>((links || []).map((l: any) => String(l.partner_id)))).filter((pid) =>
    sellerChannels(pid, stores || [], links || []).has(channelId)
  )
  return owners.length === 1 ? owners[0] : null
}

/** Carriers a supplier may book a drop-ship label with (domestic). */
export const SUPPLIER_CARRIERS = ["dtdc", "delhivery", "shiprocket", "bluedart"] as const

const positiveNumber = (v: unknown): number | undefined => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

export type BookLabelInput = {
  carrier?: string
  weight_grams?: number
  dimensions_cm?: { length?: number; width?: number; height?: number }
}

/**
 * #2732 "Ship for a seller" — the supplier books the label for a shared-store
 * drop-ship order, from their drop-ship point (the fulfilment is created there,
 * so the stock moves there, and the carrier takes that address as the origin).
 * Books PREPAID (the buyer paid at checkout). Costs money. A second call on an
 * order that already has a label is refused (`can_book` is false).
 */
export async function bookDropshipLabel(
  container: any,
  partnerId: string,
  orderId: string,
  body: BookLabelInput
): Promise<AcceptedDropship> {
  const [shipment] = await loadSupplierShipments(container, partnerId, { orderId })
  if (!shipment) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  if (!shipment.can_book) throw alreadyBooked(shipment)
  const carrier = String(body.carrier || "").toLowerCase()
  if (!(SUPPLIER_CARRIERS as readonly string[]).includes(carrier)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Choose a carrier: ${SUPPLIER_CARRIERS.join(", ")}.`)
  }
  const weightGrams = positiveNumber(body.weight_grams)
  if (!weightGrams) {
    // A missing weight books at the carrier default (500 g) — wrong price,
    // sometimes the wrong lane. The supplier has the parcel in hand.
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Enter the packed parcel's weight in grams.")
  }
  const d = body.dimensions_cm || {}
  const length = positiveNumber(d.length)
  const width = positiveNumber(d.width)
  const height = positiveNumber(d.height)
  const dimensionsCm = length && width && height ? { length, width, height } : undefined

  /**
   * 🔴 ONE waybill per order, however many callers race (#3104 review).
   *
   * The `can_book` check above and the courier call below are seconds apart.
   * Two WhatsApp "Yes" taps arrive as two messages (the webhook dedupes per
   * message id only), and a tap can race the portal's Book button — both read
   * `can_book: true` and both book a paid waybill. Neelkala #5026 double-booked
   * exactly this way. So the booking runs under a per-order lock and re-reads
   * the order inside it: the second caller waits, sees the label, and is told
   * "already booked" without calling the courier.
   */
  return withDropshipLabelLock(container, orderId, async () => {
    const [fresh] = await loadSupplierShipments(container, partnerId, { orderId })
    if (!fresh) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
    if (!fresh.can_book) throw alreadyBooked(fresh)

    const locationId = fresh.ship_from.location_id
    // Points made before #2732 Flow B have no manual option on the drop-ship
    // profile, and the fulfilment below needs one. Idempotent.
    await ensureDropshipManualOption(container, locationId)
    // #2732 — lock the supplier's pay before the parcel leaves (no-op if accept did).
    const pay = await lockSupplierPayBestEffort(container, partnerId, fresh)
    await syncStoreFeeLedger(container, fresh.order_id)
    const fulfillmentId = await ensureOrderFulfillment(container, fresh.order_id, { locationId })

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "admins.email"],
      filters: { id: partnerId },
    })

    await createShiprocketShipmentForFulfillment(container, {
      orderId: fresh.order_id,
      fulfillmentId,
      carrier,
      pickupStockLocationId: locationId,
      actingEmail: partners?.[0]?.admins?.[0]?.email,
      weightGrams,
      dimensionsCm,
      audience: "partner",
    })

    // #2732 — the buyer hears who is packing their order and the waybill. Every
    // label path suppresses the generic fulfilment mail (no_notification), so
    // without this a drop-ship buyer hears nothing until pickup. Best-effort.
    await emailBuyerDropshipPreparing(container, fresh.order_id)

    const [after] = await loadSupplierShipments(container, partnerId, { orderId: fresh.order_id })
    return { shipment: after ?? fresh, supplier_pay: pay ? { amount: pay.total, currency: "inr" as const } : null }
  })
}

const alreadyBooked = (s: Pick<SupplierShipment, "blocked_reason" | "shipment">) =>
  new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    s.shipment?.awb
      ? `A label is already booked for this order: AWB ${s.shipment.awb}.`
      : s.blocked_reason || "A label is already booked for this order."
  )

/**
 * Run `fn` holding a Postgres advisory lock for this order's label, released
 * when `fn` settles. Other callers for the same order WAIT (they then re-read
 * and find the label); other orders are not blocked. The lock lives on one
 * pooled connection for the length of the booking; `fn`'s own writes use the
 * normal connections and commit on their own, so a waiter's re-read sees them.
 */
export async function withDropshipLabelLock<T>(container: any, orderId: string, fn: () => Promise<T>): Promise<T> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  return pg.transaction(async (trx: any) => {
    await trx.raw(`select pg_advisory_xact_lock(hashtext(?))`, [`dropship-label:${orderId}`])
    return fn()
  })
}

/**
 * PURE — the courier the BUYER chose at checkout, when it is one a supplier can
 * book (`delhivery_delhivery` → `delhivery`). Null when it cannot be told: the
 * WhatsApp path then sends the maker to the app to pick one, never guesses.
 */
export function buyerChosenCarrier(shippingMethods: Array<{ shipping_option?: { provider_id?: string | null } | null; data?: any }> | null | undefined): string | null {
  for (const m of shippingMethods || []) {
    const provider = String(m?.shipping_option?.provider_id || m?.data?.carrier || "").toLowerCase()
    const hit = (SUPPLIER_CARRIERS as readonly string[]).find((c) => provider === c || provider.startsWith(`${c}_`))
    if (hit) return hit
  }
  return null
}
