import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { bookDropshipLabel } from "../../../../../lib/dropship-maker-actions"
import { loadSupplierShipments } from "../../../../../lib/dropship-supplier"
import { containerMakerOrderDeps, makerSideOrders } from "../../../../../lib/jyt-link-maker-orders"
import {
  isLinkMakerOrderId,
  loadLinkMakerShipments,
  makerOrderLabelFile,
  parseMakerLabelRequest,
} from "../../../../../lib/jyt-link-maker-shipments"
import { resolveShippingProviderForShipment } from "../../../../../lib/partner-courier-account"
import {
  isSupportedCarrier,
  shipmentRefFromFulfillment,
} from "../../../../../modules/shipping-providers/resolver"
import { bookMakerOrderLabelWorkflow, cancelMakerOrderLabelWorkflow } from "../../../../../workflows/jyt-link/maker-label"

/**
 * #2732 "Ship for a seller" — the supplier books / fetches the label for a
 * drop-ship order. Ownership is the drop-ship point (loadSupplierShipments):
 * an order that is not this supplier's 404s before any carrier call.
 *
 * POST books from the supplier's drop-ship point — the fulfilment is created
 * there (so the stock moves there) and the carrier takes that address as the
 * origin. Books PREPAID (the buyer paid at checkout). Costs money.
 */

const mine = async (req: AuthenticatedMedusaRequest) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  const [shipment] = await loadSupplierShipments(req.scope, partnerId, { orderId: req.params.orderId })
  if (!shipment) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  return { partnerId, shipment }
}

/** #3062 — the same two calls for an order from a seller on a dedicated instance (`lmo_` id). */
const linkOrderLabel = async (req: AuthenticatedMedusaRequest, res: MedusaResponse, book: boolean) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  const orderId = req.params.orderId
  const one = async () => (await loadLinkMakerShipments(req.scope, partnerId, { orderId }))[0]
  const before = await one()
  if (!before) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  if (!book) {
    const [row] = await makerSideOrders(containerMakerOrderDeps(req.scope), partnerId, { id: orderId })
    res.json(await makerOrderLabelFile(req.scope, row))
    return
  }
  if (!before.can_book) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      before.blocked_reason || "A label is already booked for this order."
    )
  }
  await bookMakerOrderLabelWorkflow(req.scope).run({
    input: { maker_partner_id: partnerId, order_id: orderId, label: parseMakerLabelRequest(req.body) },
  })
  const after = (await one()) ?? before
  res.json({ shipment: after, supplier_pay: { amount: after.pay.amount, currency: "inr" } })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  if (isLinkMakerOrderId(req.params.orderId)) return linkOrderLabel(req, res, true)
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  // The same code books when the maker replies with the weight on WhatsApp.
  res.json(await bookDropshipLabel(req.scope, partnerId, req.params.orderId, (req.body || {}) as any))
}

/** GET — the booked label (a URL or the carrier's PDF payload). */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  if (isLinkMakerOrderId(req.params.orderId)) return linkOrderLabel(req, res, false)
  const { shipment } = await mine(req)
  const fid = shipment.shipment?.fulfillment_id
  if (!fid || !shipment.shipment?.awb) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "No label booked yet")
  }
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "fulfillments.id", "fulfillments.data", "fulfillments.labels.*"],
    filters: { id: shipment.order_id },
  })
  const f = (orders?.[0]?.fulfillments || []).find((x: any) => x.id === fid)
  const stored = f?.labels?.[0]
  const carrier = f?.data?.carrier
  if (!isSupportedCarrier(carrier)) {
    res.json({ label_url: stored?.label_url || "", tracking_number: shipment.shipment.awb, packing_slip: null })
    return
  }
  const provider = await resolveShippingProviderForShipment(req.scope, carrier, f.data)
  const label = await provider.getLabel(shipmentRefFromFulfillment(f.data))
  res.json({
    label_url: label.label_url || stored?.label_url || "",
    tracking_number: shipment.shipment.awb,
    packing_slip: label.raw ?? label.data ?? null,
  })
}

/**
 * DELETE — #3062: the maker cancels a label they booked for an order from a
 * seller's own server (wrong weight, wrong courier), before the courier picks
 * it up. The courier charge goes back to the seller's balance and a new label
 * can be booked.
 */
export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  if (!isLinkMakerOrderId(req.params.orderId)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This label cannot be cancelled here. Ask JYT to cancel it.")
  }
  const [row] = await makerSideOrders(containerMakerOrderDeps(req.scope), partnerId, { id: req.params.orderId })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  await cancelMakerOrderLabelWorkflow(req.scope).run({
    input: { order: { id: row.id, partner_id: row.partner_id }, maker_partner_id: partnerId },
  })
  const [after] = await loadLinkMakerShipments(req.scope, partnerId, { orderId: row.id })
  res.json({ shipment: after })
}
