import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { closeRunLeftoversSafely } from "../lib/jyt-materials"

/**
 * #2990 — a run finished: its unused JYT fabric goes back to JYT (no credit
 * to the producer). Safe to race the consumption handler: a line waits while
 * any committed log is not yet off stock, and a run with nothing logged is
 * flagged for an admin instead of returned. The consumption handler calls the
 * same thing once the cut is applied.
 */
export default async function jytMaterialRunLeftoverHandler({
  event: { data, name },
  container,
}: SubscriberArgs<{ id?: string; production_run_id?: string }>) {
  const runId = data?.id ?? data?.production_run_id
  if (!runId) return
  await closeRunLeftoversSafely(container, String(runId), name)
}

export const config: SubscriberConfig = {
  event: "production_run.completed",
}
