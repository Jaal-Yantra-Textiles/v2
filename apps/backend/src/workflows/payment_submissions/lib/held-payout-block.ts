import type { MedusaContainer } from "@medusajs/framework/types"

import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import { heldPayoutBlock, type HeldPayoutBlock } from "./run-retention"

/**
 * #3095 — why a held payout may not move forward yet (submit or approve), or
 * null. Reads the run's quality failures; a submission that is not a held
 * payout is never blocked here.
 */
export const heldPayoutBlockFor = async (
  container: MedusaContainer,
  submission: { hold_reason?: string | null; held_until?: Date | string | null; held_for_run_id?: string | null } | null | undefined,
  now: Date = new Date()
): Promise<HeldPayoutBlock> => {
  if (!submission || submission.hold_reason !== "retention") return null
  const runId = submission.held_for_run_id
  const failures = runId
    ? ((await (container.resolve(PRODUCTION_RUNS_MODULE) as any).listRunQualityFailures(
        { production_run_id: runId },
        { select: ["id", "status", "fault"] }
      )) as any[])
    : []
  return heldPayoutBlock(submission, failures, now)
}
