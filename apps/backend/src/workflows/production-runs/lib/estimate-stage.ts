import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { createPartnerNotification } from "../../../lib/notifications/create-partner-notification"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import { ESTIMATE_RUN_SOURCE } from "../../design-inquiries/estimate-job-constants"
import { sendPartnerText } from "../../whatsapp/send-partner-text"
import { projectRunToUnifiedOrder } from "../dual-write-unified-run-order"
import { cleanIds } from "./run-dependencies"

/**
 * #2935 — a producer's job in STAGES: maker 1 stitches, maker 2 embroiders.
 *
 * The later maker's run is born `approved` with `depends_on_run_ids` = the
 * earlier maker's run. It starts (→ `sent_to_partner`, maker told) only when
 * BOTH hold:
 *
 *  · the earlier run is `completed` — that maker says the work is done; and
 *  · the pieces have been RECEIVED by this stage: a goods transfer off the
 *    earlier run, stamped `metadata.handover_to_run_id` = this run, delivered.
 *
 * 🔴 Why not the generic release (`releaseRunIfReady`)? A quote job carries no
 * task templates. The generic path would either dispatch it with the policy's
 * default templates (tasks nobody agreed to) or tell an admin to dispatch it
 * by hand — for a job that only needs its status flipped. So the generic path
 * hands quote-job runs to `releaseEstimateStageRun` instead.
 *
 * 🔴 Why wait for the receipt and not just completion? A maker marks the run
 * done when they finish sewing; the embroiderer cannot start until the box is
 * in their hands. Starting the clock on "finished" would start it days early.
 */

/** Written on a handover transfer's metadata: the run the pieces are for. */
export const HANDOVER_TO_RUN_KEY = "handover_to_run_id"

/** A run born from an accepted estimate (either stage). */
export function isEstimateRun(run: { metadata?: Record<string, any> | null } | null | undefined): boolean {
  return run?.metadata?.source === ESTIMATE_RUN_SOURCE
}

export type StageWait = {
  run_id: string
  /** `missing`: the earlier run no longer exists; it can never release this one. */
  reason: "not_finished" | "not_received" | "missing" | "cancelled"
}

export type StageReadiness = { ready: boolean; waiting_on: StageWait[] }

/**
 * PURE: may this later stage start?
 *
 * Every earlier run must be completed AND have handed its pieces to THIS run
 * (a delivered transfer stamped for it). A transfer to some other run, or one
 * still in transit, does not count.
 */
export function stageReadiness(
  runId: string,
  upstreamIds: string[],
  upstreamRuns: Array<{ id: string; status?: string | null }>,
  transfers: Array<{
    production_run_id?: string | null
    status?: string | null
    metadata?: Record<string, any> | null
  }>
): StageReadiness {
  const waiting_on: StageWait[] = []
  for (const id of upstreamIds) {
    const run = upstreamRuns.find((r) => r.id === id)
    if (!run) {
      waiting_on.push({ run_id: id, reason: "missing" })
      continue
    }
    if (run.status === "cancelled") {
      waiting_on.push({ run_id: id, reason: "cancelled" })
      continue
    }
    if (run.status !== "completed") {
      waiting_on.push({ run_id: id, reason: "not_finished" })
      continue
    }
    const received = transfers.some(
      (t) =>
        t.production_run_id === id &&
        t.status === "delivered" &&
        t.metadata?.[HANDOVER_TO_RUN_KEY] === runId
    )
    if (!received) waiting_on.push({ run_id: id, reason: "not_received" })
  }
  return { ready: waiting_on.length === 0, waiting_on }
}

export function describeStageWait(waits: StageWait[]): string {
  return waits
    .map((w) =>
      w.reason === "not_finished"
        ? `the earlier stage (${w.run_id}) to finish`
        : w.reason === "not_received"
          ? `the pieces from ${w.run_id} to be received`
          : w.reason === "cancelled"
            ? `a replacement for the cancelled stage ${w.run_id}`
            : `the earlier stage ${w.run_id}, which no longer exists`
    )
    .join(" and ")
}

/** The facts `stageReadiness` needs, read for one waiting run. */
export async function loadStageReadiness(container: any, run: any): Promise<StageReadiness> {
  const upstreamIds = cleanIds(run?.depends_on_run_ids)
  if (!upstreamIds.length) return { ready: true, waiting_on: [] }
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const transfersService: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const [upstreamRuns, transfers] = await Promise.all([
    runs.listProductionRuns({ id: upstreamIds }, { select: ["id", "status"] }),
    transfersService.listGoodsTransfers({ production_run_id: upstreamIds }),
  ])
  return stageReadiness(String(run.id), upstreamIds, upstreamRuns ?? [], transfers ?? [])
}

export type EstimateStageOutcome =
  | { run_id: string; result: "dispatched" }
  | { run_id: string; result: "waiting"; reason: string }
  | { run_id: string; result: "failed"; message: string }

/**
 * Start a waiting later stage if its pieces have arrived. Safe to call from
 * every trigger (the earlier run completing, the pieces being received): the
 * flip is ONE conditional UPDATE, so two triggers landing together start the
 * job once and message the maker once.
 */
export async function releaseEstimateStageRun(container: any, run: any): Promise<EstimateStageOutcome> {
  const runId = String(run?.id)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const readiness = await loadStageReadiness(container, run)
    if (!readiness.ready) {
      return { run_id: runId, result: "waiting", reason: describeStageWait(readiness.waiting_on) }
    }

    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const claimed = await pg.raw(
      `update production_runs set status = 'sent_to_partner', updated_at = now()
        where id = ? and status = 'approved' and deleted_at is null
        returning id`,
      [runId]
    )
    if (!(claimed?.rows ?? []).length) {
      return { run_id: runId, result: "waiting", reason: "already started by another trigger" }
    }

    // The maker's work-order line appears now that the job is theirs to accept.
    await projectRunToUnifiedOrder(container, runId).catch((e: any) =>
      logger.warn(`[estimate-stage] ${runId} started but the work order did not update: ${e?.message}`)
    )
    await notifyStageStarted(container, run)
    logger.info(`[estimate-stage] released ${runId}: earlier stage finished and its pieces were received`)
    return { run_id: runId, result: "dispatched" }
  } catch (e: any) {
    return { run_id: runId, result: "failed", message: String(e?.message || e) }
  }
}

async function notifyStageStarted(container: any, run: any): Promise<void> {
  const base = (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")
  const url = `/production-runs/${run.id}`
  let designName = "your job"
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "design", fields: ["id", "name"], filters: { id: run.design_id } })
    designName = data?.[0]?.name || designName
  } catch {
    /* the message still goes */
  }
  try {
    await createPartnerNotification(container, {
      partner_id: run.partner_id,
      title: "The pieces have reached you",
      description: `${designName}: the earlier stage is done and the pieces are with you. Accept the job to start.`,
      url,
      resource_type: "production_run",
      resource_id: run.id,
      trigger_type: "estimate_stage_ready",
      idempotency_key: `estimate_stage_ready:${run.id}`,
    } as any)
  } catch {
    /* best-effort */
  }
  try {
    await sendPartnerText(container, {
      partner_id: run.partner_id,
      context_type: "estimate_stage_ready",
      context_id: run.id,
      compose: ({ greet_name }) =>
        `Namaste ${greet_name}, the pieces for "${designName}" have reached you and your job can start. ` +
        `Please accept it: ${base}${url}`,
    })
  } catch {
    /* best-effort */
  }
}
