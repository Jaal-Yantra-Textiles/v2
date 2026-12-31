/**
 * @route POST /partners/production-runs/:id/stage/handover — #2935: send this
 *   stage's finished pieces to the next stage's maker, optionally booking our
 *   courier (Delhivery / Shiprocket, on JYT's account).
 * @scope partner (the run's maker, or the producer who bought the job)
 *
 * The destination is never the caller's to choose: it is the next maker's own
 * warehouse, resolved here. A partner cannot use this to ship anywhere else.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { createProductionRunTransfer } from "../../../../../../workflows/production-runs/create-production-run-transfer"
import { transferQuantity } from "../../../../../../workflows/production-runs/lib/goods-transfer-shipment"
import { ownCourierSchema } from "../../../../../../lib/own-courier"
import { assertWithinSendable, piecesAlreadySent } from "../../../../../../lib/producer-run-sends"
import { HANDOVER_TO_RUN_KEY } from "../../../../../../workflows/production-runs/lib/estimate-stage"
import { resolvePartnerLocation } from "../../../../../../workflows/production-runs/lib/partner-location"
import { findNextStageRuns, listOutgoingHandovers, loadStageRunForPartner, partnerNames } from "../helpers"

const HandoverSchema = z.object({
  /** Which later stage, when there is more than one. */
  to_run_id: z.string().min(1).optional(),
  /** Omit to record a hand-delivery with no courier. */
  /** The sender's own courier instead: we keep its name and number and book nothing. */
  own_courier: ownCourierSchema.optional(),
  carrier: z.string().min(1).optional(),
  /** Insure in transit (Delhivery B2B only). Omitted → the job's own choice, off by default. */
  insurance: z.boolean().optional(),
  quantity: z.number().positive().optional(),
  weight_grams: z.number().positive().optional(),
  dimensions_cm: z
    .object({
      length: z.number().positive().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
    })
    .optional(),
  notes: z.string().max(2000).optional(),
  /** India Post only: the day the postman comes. Omitted: the first possible. */
  pickup_date: z.string().optional(),
})

/** Statuses a run's pieces can be handed on from: being made, or made. */
const HANDOVER_FROM = new Set(["in_progress", "completed"])

export const POST = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const { run, partnerId } = await loadStageRunForPartner(req, req.params.id)

  const parsed = HandoverSchema.safeParse((req as any).validatedBody || req.body || {})
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }
  const body = parsed.data

  if (!HANDOVER_FROM.has(String(run.status))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This job is ${String(run.status).replace(/_/g, " ")}; pieces can be sent on once work has started.`
    )
  }

  const next = await findNextStageRuns(req.scope, run.id)
  const target = body.to_run_id ? next.find((r: any) => r.id === body.to_run_id) : next.length === 1 ? next[0] : null
  if (!target) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      next.length
        ? "This job hands on to more than one stage; say which one (to_run_id)."
        : "No later stage is waiting for these pieces."
    )
  }

  // One live handover per stage: a second booking would ship the same pieces twice.
  const live = (await listOutgoingHandovers(req.scope, run.id)).find(
    (t: any) => t.metadata?.[HANDOVER_TO_RUN_KEY] === target.id && (t.status === "draft" || t.status === "in_transit")
  )
  if (live) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `The pieces are already on their way to the next stage (${live.shipment?.awb ? `AWB ${live.shipment.awb}` : live.id}). Cancel that one first.`
    )
  }

  const destination = await resolvePartnerLocation(req.scope, target.partner_id)
  if (!destination.location_id) {
    const names = await partnerNames(req.scope, [target.partner_id])
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${names.get(target.partner_id) ?? "The next maker"} has no single warehouse address on file, so the pieces cannot be addressed. Ask JYT support to set it.`
    )
  }

  // #3109 gap: never more pieces on the road than the maker made.
  assertWithinSendable(run, await piecesAlreadySent(req.scope, run.id), transferQuantity(run, body.quantity))

  const transfer = await createProductionRunTransfer(req.scope, {
    productionRunId: run.id,
    toLocationId: destination.location_id,
    reason: "finishing",
    quantity: body.quantity,
    carrier: body.carrier,
    ownCourier: body.own_courier,
    insurance: body.insurance,
    weightGrams: body.weight_grams,
    dimensionsCm: body.dimensions_cm as any,
    notes: body.notes,
    pickupDate: body.pickup_date,
    partnerId,
    audience: "partner",
    metadata: { [HANDOVER_TO_RUN_KEY]: target.id },
  })

  res.status(201).json({ handover: transfer, next_stage_run_id: target.id })
}
