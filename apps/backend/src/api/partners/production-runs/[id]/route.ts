/**
 * @file Partner API route for retrieving a specific production run
 * @description Provides an endpoint for partners to retrieve detailed information about a specific production run including its associated tasks
 * @module API/Partners/ProductionRuns
 */

/**
 * @typedef {Object} ProductionRunTask
 * @property {string} id - The unique identifier for the task
 * @property {string} name - The name of the task
 * @property {string} status - The current status of the task (e.g., "pending", "in_progress", "completed")
 * @property {Date} created_at - When the task was created
 * @property {Date} updated_at - When the task was last updated
 * @property {string} production_run_id - The ID of the associated production run
 */

/**
 * @typedef {Object} ProductionRunResponse
 * @property {string} id - The unique identifier for the production run
 * @property {string} name - The name of the production run
 * @property {string} status - The current status of the production run
 * @property {string} partner_id - The ID of the partner who owns this production run
 * @property {Date} created_at - When the production run was created
 * @property {Date} updated_at - When the production run was last updated
 * @property {Date} scheduled_at - When the production run is scheduled to occur
 * @property {Date} completed_at - When the production run was completed (null if not completed)
 * @property {string} notes - Additional notes about the production run
 * @property {ProductionRunTask[]} tasks - Array of tasks associated with this production run
 */

/**
 * Retrieve a specific production run by ID
 * @route GET /partners/production-runs/{id}
 * @group ProductionRun - Operations related to production runs
 * @param {string} id.path.required - The ID of the production run to retrieve
 * @returns {Object} 200 - The production run object with associated tasks
 * @throws {MedusaError} 401 - Partner authentication required - no actor ID
 * @throws {MedusaError} 404 - ProductionRun not found for this partner
 *
 * @example request
 * GET /partners/production-runs/prun_123456789
 *
 * @example response 200
 * {
 *   "production_run": {
 *     "id": "prun_123456789",
 *     "name": "Summer Collection 2023",
 *     "status": "in_progress",
 *     "partner_id": "partner_987654321",
 *     "created_at": "2023-05-01T08:00:00Z",
 *     "updated_at": "2023-05-15T10:30:00Z",
 *     "scheduled_at": "2023-06-01T00:00:00Z",
 *     "completed_at": null,
 *     "notes": "Initial production run for summer collection",
 *     "tasks": [
 *       {
 *         "id": "task_111111111",
 *         "name": "Fabric Cutting",
 *         "status": "completed",
 *         "created_at": "2023-05-02T09:00:00Z",
 *         "updated_at": "2023-05-05T17:00:00Z",
 *         "production_run_id": "prun_123456789"
 *       },
 *       {
 *         "id": "task_222222222",
 *         "name": "Sewing",
 *         "status": "in_progress",
 *         "created_at": "2023-05-06T08:00:00Z",
 *         "updated_at": "2023-05-15T10:30:00Z",
 *         "production_run_id": "prun_123456789"
 *       }
 *     ]
 *   },
 *   "tasks": [
 *     {
 *       "id": "task_111111111",
 *       "name": "Fabric Cutting",
 *       "status": "completed",
 *       "created_at": "2023-05-02T09:00:00Z",
 *       "updated_at": "2023-05-05T17:00:00Z",
 *       "production_run_id": "prun_123456789"
 *     },
 *     {
 *       "id": "task_222222222",
 *       "name": "Sewing",
 *       "status": "in_progress",
 *       "created_at": "2023-05-06T08:00:00Z",
 *       "updated_at": "2023-05-15T10:30:00Z",
 *       "production_run_id": "prun_123456789"
 *     }
 *   ]
 * }
 *
 * @example response 401
 * {
 *   "error": "Partner authentication required - no actor ID"
 * }
 *
 * @example response 404
 * {
 *   "error": "ProductionRun prun_123456789 not found for this partner partner_987654321"
 * }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PARTNER_MODULE } from "../../../../modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../../../modules/production_runs"
import type ProductionRunService from "../../../../modules/production_runs/service"
import { declineReasonForProducer } from "../../../../lib/decline-run"
import { readRunAllocation } from "../../../../lib/production-run-allocation"
import { partnerVisibleRunTasks } from "../../../../lib/partner-visible-run-tasks"
import { inRunStepOrder } from "../../../../lib/run-step-order"
import { workOrderIdForRun, workOrderReadsEnabled } from "../../../../lib/work-orders/read-work-orders"
import { findEstimateMakerRun } from "../../../../workflows/production-runs/lib/estimate-job-parent"
import { readEstimateJob } from "../../../admin/estimate-jobs/lib/read-estimate-jobs"
import { readProducerJobProgress } from "../../../../lib/producer-job-progress"
import { withRunMoney } from "../../../../lib/work-orders/expected-pay"
import { isStalled, STALL_DAYS } from "../../../../lib/producer-run-sends"
import {
  buyerForPartner,
  resolveRunSendTo,
  resolveRunSendToBuyer,
} from "../../../../workflows/production-runs/lib/run-send-to"

/**
 * #2767 — on the PRODUCER's run of an accepted maker estimate, what the
 * producer follows instead of driving the run: who makes it, the maker's
 * step, and the bill. Never the maker's payout or the check audit trail.
 */
async function producerEstimateJob(scope: any, service: ProductionRunService, runId: string, producerId: string) {
  const firstMakerRun = await findEstimateMakerRun(service as any, runId)
  if (!firstMakerRun) return null
  const jobId = (firstMakerRun.metadata as any)?.purchase_bill_job_id
  const job = jobId ? await readEstimateJob(scope, jobId).catch(() => null) : null
  // After a maker swap the producer's run has two maker runs; the job points at
  // the one that holds it now (founder 2026-12-28, swap shape A).
  const currentId = job?.maker_run?.id
  const makerRun =
    currentId && currentId !== firstMakerRun.id
      ? await (service as any).retrieveProductionRun(currentId).catch(() => firstMakerRun)
      : firstMakerRun
  const meta = (makerRun.metadata as any) ?? {}
  const quantity = Number(job?.quantity ?? makerRun.quantity ?? 0) || 0
  const agreed = Number(job?.amount ?? makerRun.partner_cost_estimate ?? 0) || 0
  const swappedIn = !!meta.swapped_from_run_id
  const declinedSwap = swappedIn && makerRun.status === "awaiting_reassignment"
  // The swap needs the job still with a maker (status `sent`).
  const jobOpen = !job || job.state == null || !["cancelled", "awaiting_payment", "checked"].includes(String(job.state))
  const updatedAt = makerRun.updated_at ? new Date(makerRun.updated_at) : null
  // The job keeps the first maker's id; after a swap name the maker who has it now.
  let makerName: string | null = job?.maker?.name ?? null
  if (makerRun.partner_id && makerRun.partner_id !== job?.maker?.id) {
    const partners: any = scope.resolve(PARTNER_MODULE)
    const p: any = await partners.retrievePartner(makerRun.partner_id).catch(() => null)
    makerName = p?.name ?? null
  } else if (swappedIn && !makerRun.partner_id) {
    makerName = null
  }
  const progress = await readProducerJobProgress(scope, { producerRunId: runId, producerId, makerRun })
  return {
    state: job?.state ?? null,
    /** What the maker has ticked off, and the photos on the job. Read only. */
    steps: progress.steps,
    photos: progress.photos,
    maker: { id: makerRun.partner_id ?? null, name: makerName },
    maker_run: {
      id: makerRun.id,
      status: makerRun.status,
      accepted_at: makerRun.accepted_at ?? null,
      started_at: makerRun.started_at ?? null,
      finished_at: makerRun.finished_at ?? null,
      completed_at: makerRun.completed_at ?? null,
      updated_at: updatedAt ? updatedAt.toISOString() : null,
    },
    // Swapping a stalled maker (POST /partners/production-runs/:maker_run_id/swap-maker).
    // The server decides again on the swap itself; this only says whether to offer it.
    swap: {
      can_swap: jobOpen && (declinedSwap || isStalled(makerRun)),
      stall_days: STALL_DAYS,
      available_at:
        updatedAt && !declinedSwap
          ? new Date(updatedAt.getTime() + STALL_DAYS * 24 * 60 * 60 * 1000).toISOString()
          : null,
      swapped_in: swappedIn,
      waiting_for_accept: swappedIn && makerRun.status === "sent_to_partner" && !makerRun.accepted_at,
      declined: declinedSwap,
      declined_reason: declinedSwap ? declineReasonForProducer(makerRun.cancelled_reason) : null,
      quantity,
      unit_rate: quantity > 0 ? Math.round((agreed / quantity) * 100) / 100 : null,
    },
    /** The maker's own count, once they gave it: only the good pieces are paid and sent on. */
    pieces:
      makerRun.produced_quantity == null
        ? null
        : {
            ordered: Number(makerRun.quantity) || quantity,
            good: Number(makerRun.produced_quantity),
            failed: Number(makerRun.rejected_quantity ?? 0),
            failed_reason: (makerRun.rejection_reason ?? null) as string | null,
            failed_notes: (makerRun.rejection_notes ?? null) as string | null,
          },
    amount: job?.amount ?? Number(makerRun.partner_cost_estimate ?? 0),
    currency_code: makerRun.cost_currency ?? null,
    quality_check_task_id: job?.quality_check_task_id ?? null,
    reworks_used: job?.reworks_used ?? 0,
    reworks_allowed: job?.reworks_allowed ?? null,
    bill: job?.bill
      ? {
          id: job.bill.id,
          total: job.bill.total,
          paid: job.bill.paid,
          waived: job.bill.waived ?? 0,
          due_now: job.bill.due_now,
          balance_on_hold: job.bill.balance_on_hold,
          refund_due: job.bill.refund_due,
          pay_url: job.bill.open_link?.url ?? null,
        }
      : null,
  }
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

  const id = req.params.id
  const productionRunService: ProductionRunService = req.scope.resolve(
    PRODUCTION_RUNS_MODULE
  )

  let run: any
  try {
    run = await productionRunService.retrieveProductionRun(id)
  } catch {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `ProductionRun ${id} not found for this partner ${partnerId}`
    )
  }

  // #2028 item 5 — scope is the originator (`partner_id`) OR the outsourced
  // executor (`sub_partner_id`). This route used to admit the originator only,
  // so a sub-partner 404'd on the run they were actually executing while
  // `cost-summary` and `transfers` — same resource, same actor — let them
  // straight in. Founder's call (2026-09-13): the executor may see their run.
  const persistedPartnerId = run?.partner_id ?? run?.partnerId ?? null
  const persistedSubPartnerId = run?.sub_partner_id ?? run?.subPartnerId ?? null
  const isOriginator = !!persistedPartnerId && persistedPartnerId === partnerId
  const isExecutor = !!persistedSubPartnerId && persistedSubPartnerId === partnerId
  if (!isOriginator && !isExecutor) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `ProductionRun ${id} not found for this partner ${partnerId}`
    )
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  // NOTE: In some cases, filtering by `id` alone via query.graph can behave unexpectedly
  // (even though the run is present in the partner list query). We therefore use the
  // same query shape as the list endpoint (filter by partner_id) and select the run
  // in application code.
  //
  // #2028 item 5 — that shape is kept, but keyed on whichever field admitted
  // this actor. A sub-partner filtered on `partner_id` matches NOTHING: `node`
  // then falls back to the bare `retrieveProductionRun` result, which carries
  // no `tasks` and no `order.id`, so the executor gets a run detail quietly
  // missing the parts they came for. An empty graph result reads as a thinner
  // page, never an error, so the scoping key has to follow the guard.
  const { data } = await query.graph({
    entity: "production_runs",
    // `order.id` resolves the order↔production_run link forward (#342 D5) so the
    // partner-ui can redirect the retired `/production-runs/:id` to the unified
    // order detail. Managed link → bidirectional; forward `.order` works here.
    fields: ["*", "tasks.*", "order.id"],
    filters: isOriginator
      ? { id, partner_id: partnerId }
      : { id, sub_partner_id: partnerId },
    pagination: { skip: 0, take: 1 },
  })

  const node = (data || [])[0] || run

  const mirrorOrderId = Array.isArray((node as any)?.order)
    ? (node as any).order[0]?.id
    : (node as any)?.order?.id
  // #2264 S2c — from work_order's own run link when reads are flipped; the
  // mirror's answer stays as the fallback.
  const unifiedOrderId = workOrderReadsEnabled()
    ? (await workOrderIdForRun(req.scope, id)) ?? mirrorOrderId
    : mirrorOrderId

  // The materials THIS run was assigned. Empty means no selection was ever
  // made, which is not the same as "no materials" — the UI falls back to the
  // design's full bill of materials in that case, as it always did. Sent as an
  // explicit `materials_constrained` flag so the client does not have to infer
  // that distinction from an empty array and get it wrong.
  const allocation = await readRunAllocation(req.scope, id)

  // Also hung on the run itself: every consumer that has the run object (the
  // card is rendered from three places) then has the allocation with it,
  // instead of some of them silently falling back to the design's full BOM and
  // offering the partner materials the consumption gate will refuse.
  // A re-dispatched run keeps its first dispatch's tasks, cancelled. Both
  // copies of the list drop them, or the partner sees every step twice.
  const tasks = inRunStepOrder(
    partnerVisibleRunTasks<any>((node as any)?.tasks, (node as any)?.status),
    (node as any)?.dispatched_template_ids
  )

  const estimateJob = isOriginator
    ? await producerEstimateJob(req.scope, productionRunService, id, partnerId)
    : null

  // Where JYT wants the finished goods sent (null = not said yet). For a
  // customer this is the shipping label only.
  const sendTo = await resolveRunSendTo(req.scope, { ...(run as any), id })
  // #2949: the buyer's type (business / individual) when the goods go to a
  // customer, and so the courier lane. OPT-IN (`?include=buyer`): apps on
  // phones decode this response, and only new clients ask for the new key.
  const includeBuyer = String((req.query as any)?.include ?? "")
    .split(",")
    .map((s) => s.trim())
    .includes("buyer")
  const sendToBuyer = includeBuyer
    ? buyerForPartner(
        await resolveRunSendToBuyer(req.scope, { ...(run as any), id }).catch(() => null)
      )
    : undefined

  // What the job's money is in, and what the maker can expect for it before a
  // price is agreed. The pay is the maker's own; anyone else reads null.
  const [money] = await withRunMoney(req.scope, partnerId, [{ ...(node as any), id }])

  const runWithMaterials = {
    ...(node as any),
    currency_code: money.currency_code,
    expected_pay: money.expected_pay,
    price_unset: money.price_unset,
    tasks,
    send_to: sendTo,
    materials: allocation,
    materials_constrained: allocation.length > 0,
    estimate_job: estimateJob,
  }

  return res.status(200).json({
    production_run: runWithMaterials,
    tasks,
    unified_order_id: unifiedOrderId,
    send_to: sendTo,
    ...(includeBuyer ? { send_to_buyer: sendToBuyer } : {}),
    materials: allocation,
    materials_constrained: allocation.length > 0,
    estimate_job: estimateJob,
  })
}
