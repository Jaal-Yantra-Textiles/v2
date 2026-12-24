import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { FULLFILLED_ORDERS_MODULE } from "../../../../../modules/fullfilled_orders"
import { listRunTransfersWithCarrier } from "../../../../../modules/fullfilled_orders/lib/transfer-carrier"
import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import { createProductionRunTransfer } from "../../../../../workflows/production-runs/create-production-run-transfer"
import { resolveTransferDestination } from "../../../../../workflows/production-runs/lib/run-send-to"

/**
 * Admin goods movement for a production run (#891).
 *
 *   POST /admin/production-runs/:id/transfers  — move the run's output onwards
 *   GET  /admin/production-runs/:id/transfers  — the hops so far
 *
 * The partner route (`/partners/production-runs/:id/transfers`) mirrors this
 * one; admin can move any run's output, and gets carrier-account errors phrased
 * for someone who can actually open the carrier dashboard.
 */

const CreateTransferSchema = z.object({
  /**
   * Omit to use the destination set on the run (`send_to`). Staff may also
   * name another location here; the run's own destination is left as it is.
   */
  to_location_id: z.string().min(1).optional(),
  from_location_id: z.string().optional(),
  reason: z
    .enum(["finishing", "qc", "packaging", "stock", "customer", "other"])
    .optional(),
  quantity: z.number().positive().optional(),
  /** Omit to record the hop without booking a carrier. */
  carrier: z.string().optional(),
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
   * #2949, Delhivery B2B only (same as inventory-order shipments). Left out:
   * the freight comes off our account. "fod": the consignee pays on delivery;
   * its GST number is read from our records when the billing address has
   * none (a business buyer's own on the customer leg, never JYT's).
   */
  freight_mode: z.enum(["fod", "fop"]).optional(),
  billing_address: z
    .object({
      name: z.string().trim(),
      company: z.string().trim(),
      consignor: z.string().trim(),
      address: z.string().trim(),
      city: z.string().trim(),
      state: z.string().trim(),
      pincode: z.string().trim(),
      phone: z.string().trim(),
      gst_number: z.string().trim().max(20),
      pan: z.string().trim().max(15),
    })
    .partial()
    .optional(),
  notes: z.string().optional(),
  /**
   * Re-book a hop the carrier cancelled, keeping the original row (#891
   * follow-up). Both transfers survive and link to each other; the named one
   * must be `cancelled`, on this run, or the create is refused.
   */
  replaces_transfer_id: z.string().min(1).optional(),
})

export const POST = async (
  req: MedusaRequest & { params: { id: string } },
  res: MedusaResponse
) => {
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

  const runService: any = req.scope.resolve(PRODUCTION_RUNS_MODULE)
  const run = await runService.retrieveProductionRun(req.params.id).catch(() => null)
  if (!run) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Production run ${req.params.id} not found`
    )
  }
  const destination = resolveTransferDestination({
    run,
    requestedLocationId: body.to_location_id,
    audience: "admin",
  })

  const transfer = await createProductionRunTransfer(req.scope, {
    productionRunId: req.params.id,
    toLocationId: destination.kind === "location" ? destination.locationId : undefined,
    toOrderId: destination.kind === "customer" ? destination.orderId : undefined,
    fromLocationId: body.from_location_id,
    reason: body.reason,
    quantity: body.quantity,
    carrier: body.carrier,
    weightGrams: body.weight_grams,
    dimensionsCm: body.dimensions_cm as any,
    preferredCourierId: body.preferred_courier_id,
    freightMode: body.freight_mode,
    billingAddress: body.billing_address as any,
    notes: body.notes,
    replacesTransferId: body.replaces_transfer_id,
    actingEmail: (req as any).auth_context?.app_metadata?.user_email,
  })

  res.status(200).json({ goods_transfer: transfer })
}

export const GET = async (
  req: MedusaRequest & { params: { id: string } },
  res: MedusaResponse
) => {
  const service: any = req.scope.resolve(FULLFILLED_ORDERS_MODULE)
  /**
   * Carrier facts included (#1553). The AWB used to be shown once, in the
   * booking toast, and never again — `shipment_id` was returned raw, so the
   * waybill never left the server.
   */
  const transfers = await listRunTransfersWithCarrier(service, req.params.id)

  res.status(200).json({ goods_transfers: transfers })
}
