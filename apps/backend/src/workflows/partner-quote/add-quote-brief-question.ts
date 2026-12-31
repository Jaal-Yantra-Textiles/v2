import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import type { AdminAddQuoteBriefQuestionReqType } from "../../api/admin/quote-briefs/validators"
import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { questionProblem } from "../../modules/partner-quote/lib/brief-answers"
import { assertQuestionPart } from "../../modules/partner-quote/lib/edit-brief-part"
import { BRIEF_CHOICE_LOCKED_STATUSES } from "./update-quote-brief-choice"

export type AddQuoteBriefQuestionInput = AdminAddQuoteBriefQuestionReqType & { brief_id: string }

/**
 * Add a question to a brief the buyer may already have. Same link; her other
 * answers stay; sends nothing. Questions after the new slot move down one.
 */
const addQuoteBriefQuestionStep = createStep(
  "add-quote-brief-question-step",
  async (input: AddQuoteBriefQuestionInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)

    const { data } = await query.graph({
      entity: "partner_quote_brief",
      fields: ["id", "status", "options.id", "options.parts.id", "questions.id", "questions.key", "questions.position"],
      filters: { id: input.brief_id },
    })
    const brief = (data as any[])[0]
    if (!brief) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Brief ${input.brief_id} not found`)
    if ((BRIEF_CHOICE_LOCKED_STATUSES as readonly string[]).includes(brief.status)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This brief is ${brief.status}; its questions can no longer change.`)
    }

    const problem = questionProblem(input)
    if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)

    const existing = [...((brief.questions ?? []) as any[])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    if (existing.some((q) => q.key === input.key)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `This brief already has a "${input.key}" question. Change that one, or use another key.`)
    }
    const own = new Set(((brief.options ?? []) as any[]).map((o) => o.id))
    const foreign = (input.option_ids ?? []).filter((id) => !own.has(id))
    if (foreign.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Not styles of this brief: ${foreign.join(", ")}`)
    }

    assertQuestionPart(input, brief.options)

    const slot = Math.min(input.position ?? existing.length, existing.length)
    const question = await service.createPartnerQuoteBriefQuestions({
      brief_id: brief.id,
      key: input.key,
      label: input.label,
      help: input.help ?? null,
      kind: input.kind,
      options: input.options?.length ? input.options : null,
      allow_custom: !!input.allow_custom,
      required: !!input.required,
      option_ids: input.option_ids ?? null,
      part_id: input.part_id ?? null,
      only_listed: !!input.only_listed,
      must_add_up: !!input.must_add_up,
      position: slot,
    })
    // Renumber the rest too: old positions can have gaps or repeats.
    if (existing.length) {
      await service.updatePartnerQuoteBriefQuestions(
        existing.map((q, i) => ({ id: q.id, position: i < slot ? i : i + 1 }))
      )
    }
    return new StepResponse(
      { id: question.id as string },
      { id: question.id as string, previous: existing.map((q) => ({ id: q.id as string, position: (q.position ?? 0) as number })) }
    )
  },
  async (comp: { id: string; previous: { id: string; position: number }[] } | undefined, { container }) => {
    if (!comp) return
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    await service.deletePartnerQuoteBriefQuestions([comp.id])
    if (comp.previous.length) await service.updatePartnerQuoteBriefQuestions(comp.previous)
  }
)

export const addQuoteBriefQuestionWorkflow = createWorkflow(
  "add-quote-brief-question",
  (input: AddQuoteBriefQuestionInput) => {
    const result = addQuoteBriefQuestionStep(input)
    return new WorkflowResponse(result)
  }
)
