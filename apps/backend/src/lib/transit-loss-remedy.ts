import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { transitLossReplacementWorkflow } from "../workflows/production-runs/transit-loss-replacement"
import { chooseTransitLossCredit, loadTransitLoss, transitLossView, type TransitLossChoice } from "./transit-loss-choice"

/**
 * Founder 2026-12-28 — one entry point for the producer's choice on a transit
 * loss, used by the partner route (the producer) and the admin route (staff
 * acting for them). See `transit-loss-choice.ts`.
 */
export const ChooseTransitLossSchema = z.object({
  choice: z.enum(["credit", "replacement"]),
  /** Replacement only: another maker for the lost pieces (default: the maker who made them). */
  maker_partner_id: z.string().min(1).optional(),
})

export type ChooseTransitLossBody = z.infer<typeof ChooseTransitLossSchema>

export function parseChooseBody(body: unknown): ChooseTransitLossBody {
  const parsed = ChooseTransitLossSchema.safeParse(body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
  }
  if (parsed.data.choice === "credit" && parsed.data.maker_partner_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "maker_partner_id is for a replacement only.")
  }
  return parsed.data
}

export async function chooseTransitLossRemedy(
  container: any,
  id: string,
  input: { choice: TransitLossChoice; partner_id: string | null; actor_id: string | null; maker_partner_id?: string | null }
): Promise<{ transit_loss: any; replacement?: { bill_id: string; job_id: string; started_job_ids: string[] } }> {
  if (input.choice === "credit") {
    const row = await chooseTransitLossCredit(container, id, input)
    return { transit_loss: await transitLossView(container, row) }
  }
  const { result } = await transitLossReplacementWorkflow(container).run({
    input: {
      transit_loss_id: id,
      partner_id: input.partner_id,
      actor_id: input.actor_id,
      maker_partner_id: input.maker_partner_id ?? null,
    },
  })
  const row = await loadTransitLoss(container, id)
  return {
    transit_loss: await transitLossView(container, row),
    replacement: { bill_id: result.bill_id, job_id: result.job_id, started_job_ids: result.started_job_ids ?? [] },
  }
}
