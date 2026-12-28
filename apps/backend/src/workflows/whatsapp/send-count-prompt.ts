import type { MedusaContainer } from "@medusajs/framework/types"

import { completionPromptText } from "../../modules/social-provider/whatsapp-service"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { sendPartnerText, type PartnerTextOutcome } from "./send-partner-text"

/**
 * #2274 — ask a partner how many pieces they made, once per run.
 *
 * The words are the ones a partner already gets when they tap Complete on
 * WhatsApp (`sendCompletionPrompt`), and the reply is read by the same handler.
 * A partner with no WhatsApp thread is not messaged; the portal asks them.
 */
export async function sendCountPrompt(
  container: MedusaContainer,
  input: { production_run_id: string; partner_id: string }
): Promise<PartnerTextOutcome> {
  const run: any = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveProductionRun(
    input.production_run_id
  )
  const design = run?.design_id
    ? await (container.resolve("design") as any).retrieveDesign(run.design_id).catch(() => null)
    : null
  const designName = design?.name ?? run?.snapshot?.design?.name ?? "Design"
  return sendPartnerText(container, {
    partner_id: input.partner_id,
    context_type: "production_run",
    context_id: `${input.production_run_id}:count`,
    compose: () => completionPromptText(input.production_run_id, designName),
  })
}
