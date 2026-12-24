import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { releaseOnCancelSafely } from "../lib/jyt-materials"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { networkOnly } from "../lib/instance-profile"

/**
 * #2990 — a run was cancelled: the JYT fabric held for its design at that
 * maker is let go when nothing was cut and no other run still wants it. An
 * unpaid line is withdrawn; a paid line becomes a credit on the producer's
 * bill (never a refund); cut fabric is flagged for an admin. Never throws.
 *
 * The cancel event names the parent run only; children cancelled with it are
 * read here.
 */
async function jytMaterialRunCancelledHandler({
  event: { data, name },
  container,
}: SubscriberArgs<{ id?: string; production_run_id?: string }>) {
  const runId = data?.id ?? data?.production_run_id
  if (!runId) return
  const ids = [String(runId)]
  try {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const children: any[] = await runs.listProductionRuns({ parent_run_id: String(runId), status: "cancelled" }, { select: ["id"], take: null })
    ids.push(...children.map((c) => c.id))
  } catch {
    /* the parent alone */
  }
  for (const id of ids) await releaseOnCancelSafely(container, { run_id: id }, name)
}

export const config: SubscriberConfig = {
  event: "production_run.cancelled",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(jytMaterialRunCancelledHandler)
