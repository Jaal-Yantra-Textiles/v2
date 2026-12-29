import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { partnerVisibleRunTasks } from "./partner-visible-run-tasks"
import { inRunStepOrder } from "./run-step-order"

/**
 * What a PRODUCER follows on the job their maker is doing: the steps ticked
 * off so far and the photos put on the job. READ ONLY.
 *
 * Only the fields named here leave the server. A task also carries the maker's
 * own notes and costs, and what JYT wrote for its staff; none of that is the
 * producer's to read, so nothing is spread.
 */

export const RUN_PHOTOS_KIND = "photos_added"

export type ProducerJobStep = { id: string; title: string; done: boolean; done_by: "maker" | "jyt" }
export type ProducerJobPhoto = { url: string; by: "maker" | "producer"; added_at: string | null }

/** PURE: the run's steps as the producer may see them, in order, without the run's own umbrella task. */
export function producerJobSteps(
  tasks: any[] | null | undefined,
  runStatus: unknown,
  dispatchedTemplateIds: string[] | null | undefined
): ProducerJobStep[] {
  const steps = (tasks ?? []).filter((t) => t?.id && !!t.parent_task_id)
  return inRunStepOrder(partnerVisibleRunTasks<any>(steps, runStatus), dispatchedTemplateIds).map((t) => ({
    id: String(t.id),
    title: String(t.title ?? ""),
    done: t.status === "completed",
    done_by: t.done_by === "jyt" ? ("jyt" as const) : ("maker" as const),
  }))
}

/** PURE: the photos recorded on a job's runs, newest first, each address once. */
export function producerJobPhotos(activities: any[] | null | undefined, producerId: string): ProducerJobPhoto[] {
  const seen = new Set<string>()
  const at = (a: any) => new Date(a?.occurred_at ?? 0).getTime() || 0
  return [...(activities ?? [])]
    .filter((a) => a?.kind === RUN_PHOTOS_KIND)
    .sort((a, b) => at(b) - at(a))
    .flatMap((a) =>
      (Array.isArray(a.payload?.urls) ? a.payload.urls : [])
        .filter((u: unknown): u is string => typeof u === "string" && !!u && !seen.has(u) && !!seen.add(u))
        .map((url: string) => ({
          url,
          by: a.actor_id === producerId ? ("producer" as const) : ("maker" as const),
          added_at: a.occurred_at ? new Date(a.occurred_at).toISOString() : null,
        }))
    )
}

/**
 * Steps of the maker's current run, and the photos of every maker run under
 * the producer's run (after a swap the first maker's photos still count).
 */
export async function readProducerJobProgress(
  container: any,
  args: { producerRunId: string; producerId: string; makerRun: any }
): Promise<{ steps: ProducerJobStep[]; photos: ProducerJobPhoto[] }> {
  const query: any = container.resolve("query")
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const [{ data }, children] = await Promise.all([
    query.graph({
      entity: "production_runs",
      fields: ["id", "tasks.id", "tasks.title", "tasks.status", "tasks.done_by", "tasks.parent_task_id", "tasks.metadata", "tasks.created_at"],
      filters: { id: args.makerRun.id },
    }),
    runs.listProductionRuns({ parent_run_id: args.producerRunId }, { select: ["id"], take: 50 }),
  ])
  const activities = await runs.listProductionRunActivities(
    { production_run_id: (children as any[]).map((r) => r.id), kind: RUN_PHOTOS_KIND },
    { order: { occurred_at: "DESC" }, take: 50 }
  )
  return {
    steps: producerJobSteps(data?.[0]?.tasks, args.makerRun.status, args.makerRun.dispatched_template_ids),
    photos: producerJobPhotos(activities, args.producerId),
  }
}

/** Note on the run which photos were put on it, and by whom. Best effort: the photos are saved either way. */
export async function recordRunPhotos(container: any, args: { run: any; partnerId: string; urls: string[] }) {
  if (!args.urls.length) return
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  await runs
    .createProductionRunActivities({
      production_run_id: args.run.id,
      activity_type: "note",
      kind: RUN_PHOTOS_KIND,
      actor_type: "partner",
      actor_id: args.partnerId,
      partner_id: args.partnerId,
      summary: `${args.urls.length} photo${args.urls.length === 1 ? "" : "s"} added`,
      payload: { urls: args.urls },
      occurred_at: new Date(),
    })
    .catch(() => null)
}
