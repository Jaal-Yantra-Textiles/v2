/**
 * GET|POST /partners/production-runs/:id/transit-insurance — the producer asks
 * for (or drops) insurance on this job's pieces in transit (founder,
 * 2026-12-28: off by default, the producer may ask for it).
 *
 * Body: { insure_in_transit: boolean }
 *
 * When on, every courier booking for the job's pieces is insured, and a carrier
 * that cannot insure (anything but Delhivery B2B today) is refused rather than
 * booked uninsured. A loss on an insured booking becomes a courier claim for
 * staff; without insurance JYT absorbs it. Only the producer who owns the job
 * may change it (404 for anyone else).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { retrieveRunForProducer } from "../../../../../lib/producer-run-access"
import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"

const Schema = z.object({ insure_in_transit: z.boolean() })

const view = (run: any) => ({
  production_run_id: run.id as string,
  insure_in_transit: run.insure_in_transit === true,
  insurable_carriers: ["delhivery"],
})

export const GET = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  const run = await retrieveRunForProducer(req.scope, req.params.id, partnerId)
  res.json(view(run))
}

export const POST = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  const parsed = Schema.safeParse(req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
  }
  const run = await retrieveRunForProducer(req.scope, req.params.id, partnerId)
  if (run.status === "cancelled") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This job is cancelled.")
  }
  const next = parsed.data.insure_in_transit
  if ((run.insure_in_transit === true) !== next) {
    await (req.scope.resolve(PRODUCTION_RUNS_MODULE) as any).updateProductionRuns({ id: run.id, insure_in_transit: next })
  }
  res.json({ ...view({ ...run, insure_in_transit: next }), changed: (run.insure_in_transit === true) !== next })
}
