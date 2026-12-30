import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import type { AdminUpdateQuoteBriefStepReqType } from "../../api/admin/quote-briefs/validators"
import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { assertFibreMaterials } from "../../modules/partner-quote/lib/brief-fibre"
import { BRIEF_CHOICE_LOCKED_STATUSES } from "./update-quote-brief-choice"

export type UpdateQuoteBriefStepInput = AdminUpdateQuoteBriefStepReqType & {
  brief_id: string
  step_id: string
}

const FIELDS = ["label", "note", "lead_days", "qty_per_piece", "per_order", "part_id", "hidden", "fibre_material_id", "fibre_grams", "work_label", "work_days", "work_day_rate"] as const

/**
 * Change one step of a live brief: its wording, its days, or the fibre inside
 * its price. Same link; her answers and picks stay. Sends nothing. Refused
 * once the brief is quoted or closed, like its rates.
 */
const updateQuoteBriefStepStep = createStep(
  "update-quote-brief-step-step",
  async (input: UpdateQuoteBriefStepInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)

    const { data } = await query.graph({
      entity: "partner_quote_brief_step",
      fields: ["id", ...FIELDS, "option.brief.id", "option.brief.status", "option.parts.id"],
      filters: { id: input.step_id },
    })
    const step = (data as any[])[0]
    // A step id from another brief reads as not found, never as editable.
    if (!step || step.option?.brief?.id !== input.brief_id) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Step ${input.step_id} not found on brief ${input.brief_id}`)
    }
    const status = step.option.brief.status
    if ((BRIEF_CHOICE_LOCKED_STATUSES as readonly string[]).includes(status)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This brief is ${status}; its steps can no longer change.`)
    }

    if (input.part_id && !((step.option.parts ?? []) as any[]).some((p) => p?.id === input.part_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Part ${input.part_id} is not in this step's style.`)
    }
    // "3 pieces, charged once" turned into a per-piece step of a 3-piece part
    // would count 3 × 3 if the old 3 stayed.
    const inPart = input.part_id !== undefined ? input.part_id : step.part_id
    if (inPart && step.per_order && input.per_order === false && input.qty_per_piece === undefined && Number(step.qty_per_piece ?? 1) !== 1) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `"${step.label}" was charged once with a quantity of ${Number(step.qty_per_piece)}. The part now counts the pieces, so also send qty_per_piece: how much one piece needs, usually 1.`
      )
    }

    await assertFibreMaterials(container, [input.fibre_material_id])

    const patch: Record<string, unknown> = {}
    const previous: Record<string, unknown> = {}
    for (const f of FIELDS) {
      if (input[f] !== undefined) {
        patch[f] = input[f]
        previous[f] = step[f] ?? null
      }
    }
    if (Object.keys(patch).length) await service.updatePartnerQuoteBriefSteps({ id: step.id, ...patch })
    return new StepResponse({ id: step.id }, { id: step.id, previous })
  },
  async (comp: { id: string; previous: Record<string, unknown> } | undefined, { container }) => {
    if (!comp || !Object.keys(comp.previous).length) return
    await container.resolve<any>(PARTNER_QUOTE_MODULE).updatePartnerQuoteBriefSteps({ id: comp.id, ...comp.previous })
  }
)

export const updateQuoteBriefStepWorkflow = createWorkflow(
  "update-quote-brief-step",
  (input: UpdateQuoteBriefStepInput) => {
    const result = updateQuoteBriefStepStep(input)
    return new WorkflowResponse(result)
  }
)
