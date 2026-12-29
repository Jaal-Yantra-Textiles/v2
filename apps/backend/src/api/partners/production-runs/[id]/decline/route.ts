import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import type ProductionRunService from "../../../../../modules/production_runs/service"
import { DECLINE_REASON_LABELS, declineRun, NO_REASON_GIVEN, readDecline } from "../../../../../lib/decline-run"

/**
 * POST /partners/production-runs/:id/decline
 *
 * Lets a partner refuse a run they've been assigned before they've started
 * working on it. Intended for capacity/materials/scheduling conflicts
 * surfaced via the WhatsApp "Decline" button or the `decline` text command.
 *
 * Body: { reason, notes }. `reason` is one of DECLINE_REASONS; "other" needs
 * `notes`. No `reason` at all is accepted for phone apps from before it was
 * asked, and recorded as that.
 *
 * Guards:
 *   - Partner must own the run (partner_id match)
 *   - Run must be in a pre-work state (not started, not completed, not
 *     already cancelled). `started_at` being set means real work began,
 *     which makes this a mid-flight cancellation — that path stays admin-only.
 *
 * Side effects (#1093 — decline now REASSIGNS, it does not cancel):
 *   - Status → "awaiting_reassignment"; the partner is unassigned
 *     (`previous_partner_id` retained for audit) so an admin can re-dispatch
 *     the run to a new partner. The customer's order is untouched.
 *   - `cancelled_reason` carries the attribution string for the admin feed.
 *   - Linked tasks cancelled (clean slate for re-dispatch).
 *   - Emits `production_run.reassignment_needed` (drives the admin queue) AND
 *     `production_run.declined` (audit + existing decline listeners).
 */

export async function POST(
  req: AuthenticatedMedusaRequest & { params: { id: string } },
  res: MedusaResponse
) {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    return res.status(401).json({ error: "Partner authentication required - no actor ID" })
  }

  const { id } = req.params
  const decline = readDecline((req as any).validatedBody ?? req.body)

  const productionRunService: ProductionRunService = req.scope.resolve(PRODUCTION_RUNS_MODULE)

  // Fetch + ownership / state guards (kept in the route so they surface as
  // clean HTTP errors; the mutations live in reassignProductionRunWorkflow).
  let run: any
  try {
    run = await productionRunService.retrieveProductionRun(id)
  } catch {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Production run not found")
  }

  // Idempotent re-decline (#1093): once a run is parked for reassignment the
  // partner has been unassigned (partner_id null), so the ownership check below
  // would 404. Short-circuit for the partner who declined it — matched on
  // previous_partner_id so an unrelated partner still gets a clean 404.
  if (
    run.status === "awaiting_reassignment" &&
    run.previous_partner_id === partnerId
  ) {
    return res.json({ production_run: run, message: "Already queued for reassignment" })
  }
  if (run.partner_id !== partnerId) {
    // Surface as NOT_FOUND so we don't leak that the run exists to a
    // partner it isn't assigned to. Maps to 404 via Medusa's error handler.
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Production run not found")
  }
  if (run.status === "cancelled") {
    return res.json({ production_run: run, message: "Already cancelled" })
  }
  // Transition rules live in ProductionPolicyService: completed runs and
  // runs with started work can't be partner-declined (admin cancel is the
  // mid-flight path).
  await declineRun(req.scope, run, partnerId, decline)

  const final = await productionRunService.retrieveProductionRun(id)
  return res.json({
    production_run: final,
    message: `Production run declined (${decline.reason ? DECLINE_REASON_LABELS[decline.reason] : NO_REASON_GIVEN}) — queued for reassignment`,
  })
}
