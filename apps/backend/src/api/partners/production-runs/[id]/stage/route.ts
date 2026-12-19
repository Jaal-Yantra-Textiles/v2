/**
 * @route GET /partners/production-runs/:id/stage — #2935: where a stage of a
 *   producer's quote job stands: what it waits on, the pieces coming in, and
 *   the stage it hands on to.
 * @scope partner (the run's maker, or the producer who bought the job)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { describeStageWait, loadStageReadiness } from "../../../../../workflows/production-runs/lib/estimate-stage"
import {
  findNextStageRuns,
  listIncomingHandovers,
  listIncomingMaterials,
  listOutgoingHandovers,
  loadStageRunForPartner,
  partnerNames,
} from "./helpers"

export const GET = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const { run, role } = await loadStageRunForPartner(req, req.params.id)

  const waiting = run.status === "approved" ? await loadStageReadiness(req.scope, run) : { ready: true, waiting_on: [] }
  const [incoming, outgoing, next, materials] = await Promise.all([
    listIncomingHandovers(req.scope, run),
    listOutgoingHandovers(req.scope, run.id),
    findNextStageRuns(req.scope, run.id),
    listIncomingMaterials(req.scope, run.id),
  ])
  const names = await partnerNames(req.scope, next.map((r: any) => r.partner_id))

  res.json({
    stage: {
      run_id: run.id,
      status: run.status,
      viewer_role: role,
      waiting: run.status === "approved" && !waiting.ready,
      waiting_on: waiting.waiting_on,
      waiting_reason: waiting.ready ? null : describeStageWait(waiting.waiting_on),
      incoming,
      outgoing,
      materials_incoming: materials,
      next_stages: next.map((r: any) => ({
        run_id: r.id,
        status: r.status,
        maker: { id: r.partner_id, name: names.get(r.partner_id) ?? null },
      })),
    },
  })
}
