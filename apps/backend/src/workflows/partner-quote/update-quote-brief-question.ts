import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import type { AdminUpdateQuoteBriefQuestionReqType } from "../../api/admin/quote-briefs/validators"
import { briefAnswerText } from "../../lib/brief-answer-text"
import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { answerFits, questionProblem } from "../../modules/partner-quote/lib/brief-answers"
import { assertQuestionPart } from "../../modules/partner-quote/lib/edit-brief-part"
import { BRIEF_CHOICE_LOCKED_STATUSES } from "./update-quote-brief-choice"

export type UpdateQuoteBriefQuestionInput = AdminUpdateQuoteBriefQuestionReqType & {
  brief_id: string
  question_id: string
}

const FIELDS = ["label", "help", "kind", "options", "allow_custom", "required", "option_ids", "part_id", "only_listed", "must_add_up"] as const

/**
 * Change one question of a live brief. The key never changes. A new kind,
 * options or allow_custom is refused when what she already answered would no
 * longer fit: her answer is never altered or dropped. Same link; sends
 * nothing. Refused once the brief is quoted or closed.
 */
const updateQuoteBriefQuestionStep = createStep(
  "update-quote-brief-question-step",
  async (input: UpdateQuoteBriefQuestionInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)

    const { data } = await query.graph({
      entity: "partner_quote_brief_question",
      fields: ["id", "key", "answer", ...FIELDS, "brief.id", "brief.status", "brief.options.id", "brief.options.parts.id"],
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

    // A new kind starts without the old kind's options and switch, unless sent:
    // "Leather" is no preset colour, and a text question has no options.
    const change: Partial<Record<(typeof FIELDS)[number], unknown>> = { ...input }
    const newKind = input.kind !== undefined && input.kind !== question.kind
    const sameFamily = newKind && [input.kind, question.kind].every((k) => k === "choice" || k === "multi_choice")
    if (newKind && !sameFamily) {
      change.options = input.options ?? null
      change.allow_custom = input.allow_custom ?? false
      change.only_listed = input.only_listed ?? false
      change.must_add_up = input.must_add_up ?? false
    }
    // A part's question belongs to the part's own style.
    if (input.part_id && input.option_ids === undefined) change.option_ids = null
    assertQuestionPart(
      {
        part_id: (change.part_id !== undefined ? change.part_id : question.part_id) as string | null,
        option_ids: (change.option_ids !== undefined ? change.option_ids : question.option_ids) as string[] | null,
      },
      question.brief.options
    )
    const shape = ["kind", "options", "allow_custom", "part_id", "only_listed", "must_add_up"] as const
    if (shape.some((f) => input[f] !== undefined)) {
      const next = {
        key: question.key,
        label: question.label,
        kind: (change.kind ?? question.kind) as string,
        options: (change.options !== undefined ? change.options : question.options) as string[] | null,
        allow_custom: (change.allow_custom ?? question.allow_custom) as boolean,
        part_id: (change.part_id !== undefined ? change.part_id : question.part_id) as string | null,
        only_listed: (change.only_listed ?? question.only_listed) as boolean,
        must_add_up: (change.must_add_up ?? question.must_add_up) as boolean,
      }
      const problem = questionProblem(next)
      if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)
      if (!answerFits(next, question.answer)) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `The buyer already answered "${question.label}" with: ${briefAnswerText(question)}. That does not fit the change, so nothing was changed. Keep this question and add a new one instead.`
        )
      }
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
      if (change[f] !== undefined) {
        patch[f] = change[f]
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
