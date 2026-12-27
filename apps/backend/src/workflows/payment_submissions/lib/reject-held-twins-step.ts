import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

import { rejectHeldTwins, restoreHeldTwins, type HeldTwinUndo } from "./apply-run-retention"

/**
 * #3095 — reject a pay-now payout's held twin with it (review → reject, and
 * deleting a Draft). Undone if a later step fails.
 */
export const rejectHeldTwinsStep = createStep(
  "reject-held-retention-twins",
  async (input: { submission_id: string; why: string }, { container }) => {
    const undo = await rejectHeldTwins(
      container as any,
      input.submission_id,
      `The pay-now part of this run payout (${input.submission_id}) was ${input.why}, so the held part goes with it — the run is billed again as one figure.`
    )
    return new StepResponse({ rejected: undo.map((u) => u.id) }, undo)
  },
  async (undo: HeldTwinUndo | undefined, { container }) => {
    await restoreHeldTwins(container as any, undo)
  }
)
