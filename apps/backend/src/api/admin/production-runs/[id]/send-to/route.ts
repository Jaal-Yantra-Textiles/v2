import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import type ProductionRunService from "../../../../../modules/production_runs/service"
import {
  assertSendToWritable,
  planSendToWrite,
  resolveRunSendTo,
  resolveRunSendToBuyer,
  runSendToTarget,
} from "../../../../../workflows/production-runs/lib/run-send-to"
import { ProductionRunSendToBody } from "./validators"

/**
 * Where a finished run's goods are sent, set by staff.
 *
 *   GET  /admin/production-runs/:id/send-to  — what is set now
 *   POST /admin/production-runs/:id/send-to  — set or clear it
 *
 * Its own route, not a field on the run update: the update refuses a
 * completed run, and the destination is most often decided after the maker
 * has finished. Sends nothing to the partner; they read it on the run and
 * their goods transfer then goes there.
 */
async function retrieveRun(req: MedusaRequest) {
  const service: ProductionRunService = req.scope.resolve(PRODUCTION_RUNS_MODULE)
  const run = (await service.retrieveProductionRun(req.params.id).catch(() => null)) as any
  if (!run) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Production run ${req.params.id} not found`
    )
  }
  return { service, run }
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { run } = await retrieveRun(req)
  res.status(200).json({
    production_run_id: run.id,
    send_to_kind: run.send_to_kind ?? null,
    send_to_location_id: run.send_to_location_id ?? null,
    send_to_order_id: run.send_to_order_id ?? null,
    /** Null: nothing set, or set before this was recorded. */
    send_to_set_by: run.send_to_set_by ?? null,
    send_to: await resolveRunSendTo(req.scope, run),
    // #2949: business / individual buyer (customer leg only), and the lane.
    buyer: await resolveRunSendToBuyer(req.scope, run).catch(() => null),
  })
}

export const POST = async (
  req: MedusaRequest<ProductionRunSendToBody>,
  res: MedusaResponse
) => {
  const { service, run } = await retrieveRun(req)
  if (run.status === "cancelled") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Cannot set a destination on a cancelled production run"
    )
  }

  const body = req.validatedBody
  const place = planSendToWrite(
    { ...body, kind: body.kind === "none" ? null : body.kind },
    run
  )
  // Set here, it is JYT's: the producer can no longer change it, even when it
  // is the place they had chosen themselves.
  const columns = { ...place, send_to_set_by: place.send_to_kind ? ("jyt" as const) : null }
  await assertSendToWritable(req.scope, columns)

  const before = runSendToTarget(run)
  const after = runSendToTarget(columns)
  const changed =
    JSON.stringify(before) !== JSON.stringify(after) || (run.send_to_set_by ?? null) !== columns.send_to_set_by

  if (changed) {
    await service.updateProductionRuns({ id: run.id, ...columns } as any)
  }
  const sendTo = await resolveRunSendTo(req.scope, { id: run.id, ...columns })

  if (changed) {
    const actorId = (req as any).auth_context?.actor_id ?? null
    // The timeline names the place, never the customer.
    const summary = !after
      ? "Destination cleared"
      : after.kind === "location"
        ? `Send finished goods to ${sendTo?.name || after.locationId}`
        : `Send finished goods to the customer (order ${after.orderId})`
    await service
      .createProductionRunActivities({
        production_run_id: run.id,
        activity_type: "note",
        kind: after ? "send_to_set" : "send_to_cleared",
        actor_type: "admin",
        actor_id: actorId,
        partner_id: run.partner_id ?? null,
        channel: null,
        message_id: null,
        template_name: null,
        recipient: null,
        summary,
        payload: { before, after },
        occurred_at: new Date(),
      } as any)
      .catch(() => undefined)
  }

  res.status(200).json({
    production_run_id: run.id,
    ...columns,
    send_to: sendTo,
    buyer: await resolveRunSendToBuyer(req.scope, { id: run.id, ...columns }).catch(() => null),
  })
}
