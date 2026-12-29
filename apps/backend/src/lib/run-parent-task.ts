/**
 * The task a run makes for itself (`production-run-<run id>`): it only holds
 * the steps together. Nobody works on it, and its title is an id, so a partner
 * is shown the steps, or, where the task itself is opened, the design's name.
 */
type RunTask = {
  title?: string | null
  parent_task_id?: string | null
  metadata?: any
}

/** The run a task is a step (or the parent task) of. */
export const runIdOfTask = (t: RunTask | null | undefined): string | null =>
  t?.metadata?.workflow_type === "production_run" && t.metadata.production_run_id
    ? String(t.metadata.production_run_id)
    : null

export const isRunParentTask = (t: RunTask | null | undefined): boolean => {
  const runId = runIdOfTask(t)
  return !!runId && !t?.parent_task_id && t?.title === `production-run-${runId}`
}

/** Drops each run's parent task where at least one of its steps is in `known`. */
export function withoutRunParents<T extends RunTask>(tasks: T[], known: RunTask[] = tasks): T[] {
  const withSteps = new Set(known.filter((t) => !isRunParentTask(t)).map(runIdOfTask))
  return tasks.filter((t) => !(isRunParentTask(t) && withSteps.has(runIdOfTask(t))))
}

/** What the job is, in words: "Indigo jacket · 12 pieces" ("sample" for a sample run). */
export const runJobTitle = (
  run: { design_name?: string | null; quantity?: number | null; run_type?: string | null } | null | undefined
): string =>
  [
    run?.design_name?.trim() || "Production job",
    run?.run_type === "sample" ? "sample" : null,
    run?.quantity ? `${run.quantity} ${Number(run.quantity) === 1 ? "piece" : "pieces"}` : null,
  ]
    .filter(Boolean)
    .join(" · ")
