import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import type { AdminUpdateQuoteBriefQuestionReqType } from "../../api/admin/quote-briefs/validators"
import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { BRIEF_CHOICE_LOCKED_STATUSES } from "./update-quote-brief-choice"

export type UpdateQuoteBriefQuestionInput = AdminUpdateQuoteBriefQuestionReqType & {
  brief_id: string
  question_id: string
}

const FIELDS = ["label", "help", "options", "required", "option_ids"] as const
const CHOICE_KINDS = ["choice", "multi_choice"]

/**
 * Reword one question of a live brief. The key and kind never change, so her
 * answer keeps its meaning and stays. Same link; sends nothing. Refused once
 * the brief is quoted or closed.
 */
const updateQuoteBriefQuestionStep = createStep(
  "update-quote-brief-question-step",
  async (input: UpdateQuoteBriefQuestionInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)

    const { data } = await query.graph({
      entity: "partner_quote_brief_question",
      fields: ["id", "kind", ...FIELDS, "brief.id", "brief.status", "brief.options.id"],
      filters: { id: input.question_id },
    })
    const question = (data as any[])[0]
    // A question id from another brief reads as not found, never as editable.
    if (!question || question.brief?.id !== input.brief_id) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Question ${input.question_id} not found on brief ${input.brief_id}`)
    }
    const status = question.brief.status
    if ((BRIEF_CHOICE_LOCKED_STATUSES as readonly string[]).includes(status)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This brief is ${status}; its questions can no longer change.`)
    }
    if (input.options != null && !CHOICE_KINDS.includes(question.kind)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Only a choice question has options; this one is "${question.kind}".`)
    }

    if (input.option_ids?.length) {
      const own = new Set(((question.brief.options ?? []) as any[]).map((o) => o.id))
      const foreign = input.option_ids.filter((id) => !own.has(id))
      if (foreign.length) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Not styles of this brief: ${foreign.join(", ")}`)
      }
    }

    const patch: Record<string, unknown> = {}
    const previous: Record<string, unknown> = {}
    for (const f of FIELDS) {
      if (input[f] !== undefined) {
        patch[f] = input[f]
        previous[f] = question[f] ?? null
      }
    }
    if (Object.keys(patch).length) await service.updatePartnerQuoteBriefQuestions({ id: question.id, ...patch })
    return new StepResponse({ id: question.id }, { id: question.id, previous })
  },
  async (comp: { id: string; previous: Record<string, unknown> } | undefined, { container }) => {
    if (!comp || !Object.keys(comp.previous).length) return
    await container.resolve<any>(PARTNER_QUOTE_MODULE).updatePartnerQuoteBriefQuestions({ id: comp.id, ...comp.previous })
  }
)

export const updateQuoteBriefQuestionWorkflow = createWorkflow(
  "update-quote-brief-question",
  (input: UpdateQuoteBriefQuestionInput) => {
    const result = updateQuoteBriefQuestionStep(input)
    return new WorkflowResponse(result)
  }
)
