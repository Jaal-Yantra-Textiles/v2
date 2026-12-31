import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { indiaPostBooker } from "../../../../../lib/courier-booking/booker"
import { firstCarrier } from "../../../../../lib/courier-booking/first-carrier"
import { partnerCourierBooking, pickupOffer } from "../../../../../lib/courier-booking/rules"
import { courierBookingsOf } from "../../../../../lib/courier-booking/store"
import { ownCourierSchema } from "../../../../../lib/own-courier"
import { retrieveRunForMaker, retrieveRunForProducer } from "../../../../../lib/producer-run-access"
import { readRunDeliveries } from "../../../../../lib/producer-parcels"
import { assertMakerSendAllowed, producerOfRun } from "../../../../../lib/producer-run-sends"
import { FULLFILLED_ORDERS_MODULE } from "../../../../../modules/fullfilled_orders"
import { listRunTransfersWithCarrier } from "../../../../../modules/fullfilled_orders/lib/transfer-carrier"
import { createProductionRunTransfer } from "../../../../../workflows/production-runs/create-production-run-transfer"
import { resolveTransferDestination } from "../../../../../workflows/production-runs/lib/run-send-to"
import { transferFreightFields } from "../../../../../workflows/production-runs/lib/transfer-freight-body"
import { transferQuantity } from "../../../../../workflows/production-runs/lib/goods-transfer-shipment"

/**
 * Partner-facing goods movement for a production run (#891).
 *
 *   POST /partners/production-runs/:id/transfers  — move the output onwards
 *   GET  /partners/production-runs/:id/transfers  — the hops so far
 *
 * This is the partner's "move shipment to the next location" action: the run is
 * where the goods physically are, and finishing a run is the moment its output
 * either travels on (to an embroiderer, a QC/packaging warehouse) or parks as
 * stock. Mirrors the admin route exactly (feedback_partner_api_mirrors_admin);
 * the only difference is ownership and error wording.
 *
 * The carrier is optional — a van run between two of our own locations is a
 * real movement with no AWB, and refusing to record it would just push the
 * truth back out of the system.
 */

const CreateTransferSchema = z.object({
  /**
   * Omit to send the goods where JYT set on the run (`send_to`). When JYT has
   * set a destination, a different location here is refused.
   */
  to_location_id: z.string().min(1).optional(),
  from_location_id: z.string().optional(),
  reason: z
    .enum(["finishing", "qc", "packaging", "stock", "customer", "other"])
    .optional(),
  quantity: z.number().positive().optional(),
  /** Omit to record the hop without booking a carrier. */
  /** The sender's own courier instead: we keep its name and number and book nothing. */
  own_courier: ownCourierSchema.optional(),
  carrier: z.string().optional(),
  /** Insure in transit (Delhivery B2B only). Omitted → the job's own choice, off by default. */
  insurance: z.boolean().optional(),
  weight_grams: z.number().positive().optional(),
  dimensions_cm: z
    .object({
      length: z.number().positive().optional(),
      width: z.number().positive().optional(),
      breadth: z.number().positive().optional(),
      height: z.number().positive().optional(),
    })
    .optional(),
  preferred_courier_id: z.union([z.string(), z.number()]).optional(),
  /**
   * #2949 (founder 2026-12-25): partners choose who pays the freight too.
   * Same fields and refusals as the admin route.
   */
  ...transferFreightFields,
  notes: z.string().optional(),
  /** India Post only: the day the postman comes. Omitted: the first possible. */
  pickup_date: z.string().optional(),
})

export async function POST(
  req: AuthenticatedMedusaRequest & { params: { id: string } },
  res: MedusaResponse
) {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    return res
      .status(401)
      .json({ error: "Partner authentication required - no actor ID" })
  }

  const run = await retrieveRunForMaker(req.scope, req.params.id, partnerId)

  const parsed = CreateTransferSchema.safeParse(
    (req as any).validatedBody || req.body || {}
  )
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }
  const body = parsed.data

  const destination = resolveTransferDestination({
    run,
    requestedLocationId: body.to_location_id,
    audience: "partner",
  })

  // #3109 gap: a producer's job goes only to the producer's own warehouse
  // (unless JYT set where), and never more pieces than were made.
  await assertMakerSendAllowed(req.scope, {
    run,
    destination: destination as any,
    quantity: transferQuantity(run, body.quantity),
  })

  const transfer = await createProductionRunTransfer(req.scope, {
    productionRunId: req.params.id,
    toLocationId: destination.kind === "location" ? destination.locationId : undefined,
    toOrderId: destination.kind === "customer" ? destination.orderId : undefined,
    fromLocationId: body.from_location_id,
    reason: body.reason,
    quantity: body.quantity,
    carrier: body.carrier,
    ownCourier: body.own_courier,
    insurance: body.insurance,
    weightGrams: body.weight_grams,
    dimensionsCm: body.dimensions_cm as any,
    preferredCourierId: body.preferred_courier_id,
    freightMode: body.freight_mode,
    billingAddress: body.billing_address as any,
    notes: body.notes,
    pickupDate: body.pickup_date,
    partnerId,
    // Carrier-account failures must read as something a partner can act on.
    audience: "partner",
  })

  return res.status(200).json({ goods_transfer: transfer })
}

export async function GET(
  req: AuthenticatedMedusaRequest & { params: { id: string } },
  res: MedusaResponse
) {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    return res
      .status(401)
      .json({ error: "Partner authentication required - no actor ID" })
  }

  // The maker's own hops, and — read-only — the producer who hired them,
  // who confirms the last hop with `.../transfers/:transferId/receive`.
  const run: any = await retrieveRunForMaker(req.scope, req.params.id, partnerId).catch(() =>
    retrieveRunForProducer(req.scope, req.params.id, partnerId)
  )

  const service: any = req.scope.resolve(FULLFILLED_ORDERS_MODULE)
  /** Same carrier hydration the admin route returns (#1553). */
  const transfers = await listRunTransfersWithCarrier(service, req.params.id)

  const booker = run.send_to_kind === "customer" ? null : indiaPostBooker()
  const bookings = await courierBookingsOf(req.scope, transfers.map((t: any) => t.shipment_id))

  // The place by name: the viewer's own location list does not hold a next maker's workshop.
  const placeIds = [...new Set(transfers.map((t: any) => t.to_location_id).filter(Boolean))] as string[]
  const places: any[] = placeIds.length
    ? await (req.scope.resolve(Modules.STOCK_LOCATION) as any).listStockLocations(
        { id: placeIds },
        { select: ["id", "name"], take: placeIds.length }
      )
    : []
  const names = new Map(places.map((l) => [l.id, l.name]))

  // The same reading the producer's design shows. A maker sees it too, but only the producer counts in.
  const producerId = await producerOfRun(req.scope, run)
  const delivery = producerId ? (await readRunDeliveries(req.scope, [run], producerId)).get(run.id) ?? null : null
  const parcels = new Map((delivery?.parcels ?? []).map((p) => [p.transfer_id, p]))
  const isProducer = producerId === partnerId

  return res.status(200).json({
    goods_transfers: transfers.map((t: any) => ({
      ...t,
      to_location_name: names.get(t.to_location_id) ?? null,
      courier_booking: partnerCourierBooking(bookings.get(t.shipment_id)),
      parcel: parcels.get(t.id) ?? null,
    })),
    // Null on a run no producer asked for.
    delivery: delivery && {
      ...delivery,
      can_count_in: isProducer && delivery.can_count_in,
      can_count_in_by_hand: isProducer && delivery.can_count_in_by_hand,
    },
    // The carrier the form starts with. Null carrier: as before, and `reason` says why.
    preselected_carrier: await firstCarrier(req.scope, run),
    // How a parcel can go by India Post through JYT, or null when it cannot.
    india_post: booker ? pickupOffer(booker.pickup, new Date()) : null,
  })
}
