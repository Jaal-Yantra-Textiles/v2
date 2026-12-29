/**
 * A run's steps in the order they were picked, JYT's own check last.
 *
 * The order lives on the run: `dispatched_template_ids`, written by the task
 * creator in picked order. The tasks link returns rows in no order at all, so
 * every read that shows a run's steps goes through here. Reading it this way
 * also puts right the runs made before 2026-12-29, with nothing rewritten.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { JYT_QUALITY_CHECK_NAME } from "./production-run-steps"

type StepTask = {
  title?: string | null
  done_by?: string | null
  metadata?: any
  created_at?: unknown
}

const templateIdOf = (t: StepTask) => (t?.metadata?.template_id ? String(t.metadata.template_id) : null)
const isJytCheck = (t: StepTask) => t?.done_by === "jyt" && t?.title === JYT_QUALITY_CHECK_NAME
const madeAt = (t: StepTask) => (t?.created_at ? new Date(t.created_at as any).getTime() || 0 : 0)

/**
 * PURE. The run's own parent task (made from no template) first, then the
 * steps as picked, then any step the run has no record of, then JYT's check.
 * A step dispatched twice keeps its older row first.
 */
export function inRunStepOrder<T extends StepTask>(
  tasks: T[] | null | undefined,
  templateIds: string[] | null | undefined
): T[] {
  const list = Array.isArray(tasks) ? tasks : []
  const at = new Map((Array.isArray(templateIds) ? templateIds : []).map((id, i) => [String(id), i]))
  const rank = (t: T) => {
    if (isJytCheck(t)) return at.size + 1
    const id = templateIdOf(t)
    return id === null ? -1 : at.get(id) ?? at.size
  }
  return list
    .map((t) => ({ t, rank: rank(t), made: madeAt(t) }))
    // A step with no recorded place keeps the place it came in (the sort is stable).
    .sort((a, b) => a.rank - b.rank || (a.rank >= 0 && a.rank < at.size ? a.made - b.made : 0))
    .map((x) => x.t)
}

const runIdOf = (t: StepTask) =>
  t?.metadata?.workflow_type === "production_run" && t.metadata.production_run_id
    ? String(t.metadata.production_run_id)
    : null

/**
 * A mixed list of tasks (a partner's task list), with each run's steps, and the
 * `subtasks` of each, in picked order. Each run keeps the places its rows
 * already had in the list; tasks of no run do not move.
 */
export async function withRunStepOrder<T extends StepTask & { subtasks?: any }>(scope: any, tasks: T[]): Promise<T[]> {
  const runIds = Array.from(new Set(tasks.map(runIdOf).filter((id): id is string => !!id)))
  if (!runIds.length) return tasks

  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "production_runs",
    fields: ["id", "dispatched_template_ids"],
    filters: { id: runIds },
  })
  const picked = new Map<string, string[] | null>((data ?? []).map((r: any) => [String(r.id), r.dispatched_template_ids]))

  const queues = new Map(
    runIds.map((id) => [id, inRunStepOrder(tasks.filter((t) => runIdOf(t) === id), picked.get(id))])
  )
  return tasks.map((t) => {
    const runId = runIdOf(t)
    if (!runId) return t
    const next = queues.get(runId)!.shift() as T
    return Array.isArray(next.subtasks)
      ? { ...next, subtasks: inRunStepOrder(next.subtasks, picked.get(runId)) }
      : next
  })
}
