import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { isJytTask } from "../../../lib/task-done-by"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import type ProductionRunService from "../../../modules/production_runs/service"
import { sendCountPrompt } from "../../whatsapp/send-count-prompt"
import { acceptProductionRunWorkflow } from "../accept-production-run"
import { finishProductionRunWorkflow } from "../finish-production-run"
import { startProductionRunWorkflow } from "../start-production-run"

/**
 * #2274 — every step of a run is ticked. The run is FINISHED and waits for a
 * count; it is not completed.
 *
 * A ticked step says nothing about how many pieces were made. This used to
 * write `status: completed` straight onto the run, so it closed with no count,
 * no stock, no sizes and no product. Completion now has one door:
 * `completeProductionRunWorkflow`, which refuses a run with no count. That
 * workflow also rolls the parent up, and its `production_run.completed` event
 * releases the runs waiting on this one, so nothing here does either.
 */

type StepLike = {
  id?: string | null
  title?: string | null
  status?: string | null
  done_by?: string | null
}

/**
 * PURE. Has the maker done every step that is theirs?
 *
 * JYT's own step ("JYT Quality Check") does not hold the count back: only staff
 * can tick it, they do so on the finished pieces, and completing the run leaves
 * it open for them. A run whose only steps are JYT's waits for those instead.
 */
export function makerStepsAreDone(runId: string, tasks: StepLike[] | null | undefined): boolean {
  const steps = (tasks ?? []).filter(
    (t) => t?.id && String(t.title ?? "") !== `production-run-${runId}`
  )
  const theirs = steps.filter((t) => !isJytTask(t))
  const counted = theirs.length ? theirs : steps
  return counted.length > 0 && counted.every((t) => String(t.status ?? "") === "completed")
}

export type StepsDoneOutcome =
  | { result: "finished" }
  | { result: "ignored"; reason: string }

const TERMINAL = ["completed", "cancelled"]

/**
 * The lifecycle engine may still be moving from "await start" to "await finish"
 * when the finish signal arrives, and says the step is idle. The finish
 * workflow has undone its own writes by then, so it is safe to run again.
 */
async function finishWithRetry(container: any, input: { production_run_id: string; partner_id: string }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await finishProductionRunWorkflow(container).run({ input })
    } catch (e: any) {
      if (attempt >= 5 || !/status is idle/i.test(String(e?.message ?? ""))) throw e
      await new Promise((r) => setTimeout(r, 300))
    }
  }
}

export async function finishRunWhenStepsDone(container: any, runId: string): Promise<StepsDoneOutcome> {
  const runs = container.resolve(PRODUCTION_RUNS_MODULE) as ProductionRunService
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)

  const { data } = await query.graph({
    entity: "production_runs",
    fields: ["id", "tasks.id", "tasks.title", "tasks.status", "tasks.done_by"],
    filters: { id: runId },
  })
  if (!makerStepsAreDone(runId, data?.[0]?.tasks)) {
    return { result: "ignored", reason: "steps_open" }
  }

  // Two last steps ticked together both see every step done: one finishes.
  const locking: any = container.resolve(Modules.LOCKING)
  const outcome: StepsDoneOutcome & { partner_id?: string } = await locking.execute(
    `production-run-steps-done:${runId}`,
    async () => {
      const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
      if (!run) return { result: "ignored", reason: "run_not_found" }
      if (TERMINAL.includes(String(run.status))) return { result: "ignored", reason: String(run.status) }
      // The partner (or staff) already pressed Finish, or is completing now.
      if (run.finished_at) return { result: "ignored", reason: "already_finished" }
      if (!run.partner_id) return { result: "ignored", reason: "no_partner" }

      const input = { production_run_id: runId, partner_id: String(run.partner_id) }
      // Ticking every step of a job says it was taken on and started, whether
      // or not anyone pressed those buttons. Each workflow keeps its own policy
      // check, so a run that is not in the partner's hands is refused.
      if (String(run.status) !== "in_progress") {
        await acceptProductionRunWorkflow(container).run({ input })
      }
      if (!run.started_at) {
        await startProductionRunWorkflow(container).run({ input })
      }
      await finishWithRetry(container, input)
      return { result: "finished", partner_id: input.partner_id }
    }
  )

  if (outcome.result === "finished") {
    const sent = await sendCountPrompt(container, { production_run_id: runId, partner_id: outcome.partner_id! })
      .catch((e: any) => ({ sent: false as const, reason: String(e?.message ?? e) }))
    if (!sent.sent) {
      logger.info(`[run-steps-done] ${runId}: count prompt not sent on WhatsApp (${sent.reason})`)
    }
    return { result: "finished" }
  }
  return outcome
}
