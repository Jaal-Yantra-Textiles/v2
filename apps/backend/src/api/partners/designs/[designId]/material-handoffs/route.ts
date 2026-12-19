/**
 * @route POST /partners/designs/:designId/material-handoffs — #2935 S3: the
 *   producer sends this design's material from their own warehouse to a maker
 *   working the job, optionally on our courier. The material is LENT to the
 *   maker's run: it is set aside for that run once counted in.
 * @scope partner (design OWNER)
 *
 * Both ends are resolved here, never taken from the body: from = the
 * producer's own warehouse, to = the maker's. A producer cannot use this to
 * move stock anywhere else.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import { bookMaterialTransferCourier } from "../../../../../workflows/inventory-transfers/book-material-transfer-courier"
import { createMaterialTransfer } from "../../../../../workflows/inventory-transfers/material-transfer"
import { isEstimateRun } from "../../../../../workflows/production-runs/lib/estimate-stage"
import { resolvePartnerLocation } from "../../../../../workflows/production-runs/lib/partner-location"
import { assertPartnerOwnsDesign } from "../../helpers"

const MaterialHandoffSchema = z.object({
  /** The maker's run (a job from an accepted estimate on this design). */
  run_id: z.string().min(1),
  inventory_item_id: z.string().min(1),
  quantity: z.number().positive(),
  /** Omit to record a hand-delivery with no courier. */
  carrier: z.string().min(1).optional(),
  weight_grams: z.number().positive().optional(),
  /** Bring back what the maker does not use, once their job is done. */
  return_leftovers: z.boolean().optional(),
  notes: z.string().max(2000).optional(),
})

const LENDABLE_RUN_STATUS = new Set(["approved", "sent_to_partner", "in_progress"])

export const POST = async (
  req: AuthenticatedMedusaRequest & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)

  const parsed = MaterialHandoffSchema.safeParse((req as any).validatedBody || req.body || {})
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }
  const body = parsed.data

  const runs: any = req.scope.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(body.run_id).catch(() => null)
  if (
    !run ||
    !isEstimateRun(run) ||
    run.design_id !== design.id ||
    run.metadata?.producer_partner_id !== partner.id
  ) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "That job is not one of yours on this design")
  }
  if (!LENDABLE_RUN_STATUS.has(String(run.status))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This job is ${String(run.status).replace(/_/g, " ")}; it can use no more material.`
    )
  }

  // Only this design's own materials go to its makers.
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: designs } = await query.graph({
    entity: "design",
    fields: ["id", "inventory_items.id"],
    filters: { id: design.id },
  })
  const linked = new Set(((designs?.[0]?.inventory_items ?? []) as any[]).map((i) => i?.id).filter(Boolean))
  if (!linked.has(body.inventory_item_id)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Add this material to the design first")
  }

  const [from, to] = await Promise.all([
    resolvePartnerLocation(req.scope, partner.id),
    resolvePartnerLocation(req.scope, run.partner_id),
  ])
  if (!from.location_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Your warehouse is not set up (or you have more than one), so we cannot tell where the material leaves from."
    )
  }
  if (!to.location_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The maker has no single warehouse address on file. Ask JYT support to set it."
    )
  }

  // Never lend more than is on the shelf: the receipt would drive it negative.
  const inventory: any = req.scope.resolve(Modules.INVENTORY)
  const [level] = await inventory.listInventoryLevels({
    inventory_item_id: body.inventory_item_id,
    location_id: from.location_id,
  })
  const available = Number(level?.stocked_quantity ?? 0) - Number(level?.reserved_quantity ?? 0)
  if (!(available >= body.quantity)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Only ${Math.max(0, available)} of this material is free in your warehouse.`
    )
  }

  const transfer = await createMaterialTransfer(req.scope, {
    inventoryItemId: body.inventory_item_id,
    fromLocationId: from.location_id,
    toLocationId: to.location_id,
    quantity: body.quantity,
    reason: "other",
    notes: body.notes ?? null,
    actingUserId: partner.id,
    forProductionRunId: run.id,
    returnToOrigin: Boolean(body.return_leftovers),
  })

  // The movement stands even if the courier cannot be booked; say so, and the
  // producer can hand-deliver or try again.
  let courier: any = null
  let courier_error: string | null = null
  if (body.carrier) {
    try {
      courier = await bookMaterialTransferCourier(req.scope, {
        transferId: transfer.id,
        carrier: body.carrier,
        weightGrams: body.weight_grams,
        // The maker counts it in; a carrier scan is not their count.
        autoReceiveOnDelivery: false,
      })
    } catch (e: any) {
      courier_error = String(e?.message || e)
    }
  }

  res.status(201).json({ material_handoff: transfer, courier, courier_error })
}
