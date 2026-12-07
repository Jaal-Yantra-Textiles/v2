import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import type { AdminAddQuoteBriefChoiceReqType } from "../../api/admin/quote-briefs/validators"
import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { assertBriefChoiceOwnership } from "../../modules/partner-quote/lib/brief-choice-ownership"
import { BRIEF_CHOICE_LOCKED_STATUSES } from "./update-quote-brief-choice"

export type AddQuoteBriefChoiceInput = AdminAddQuoteBriefChoiceReqType & {
  brief_id: string
  step_id: string
}

/**
 * Add a partner to one step of a brief that already exists, e.g. once a
 * workshop for "Digital print" is found after the buyer has the link. The
 * link, her answers and her picks all stay; she sees the new partner on her
 * next view. Sends nothing.
 */
const addQuoteBriefChoiceStep = createStep(
  "add-quote-brief-choice-step",
  async (input: AddQuoteBriefChoiceInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)

    const { data } = await query.graph({
      entity: "partner_quote_brief_step",
      fields: ["id", "option.brief.id", "option.brief.status", "choices.id", "choices.partner_id", "choices.position"],
      filters: { id: input.step_id },
    })
    const step = (data as any[])[0]
    // A step id from another brief reads as not found, never as editable.
    if (!step || step.option?.brief?.id !== input.brief_id) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Step ${input.step_id} not found on brief ${input.brief_id}`)
    }
    const status = step.option.brief.status
    if ((BRIEF_CHOICE_LOCKED_STATUSES as readonly string[]).includes(status)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This brief is ${status}; its partners can no longer change.`)
    }
    const choices = (step.choices ?? []) as any[]
    if (choices.some((c) => c.partner_id === input.partner_id)) {
      throw new MedusaError(
        MedusaError.Types.DUPLICATE_ERROR,
        `Partner ${input.partner_id} is already on this step; change their rate on the existing choice instead.`
      )
    }

    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id"],
      filters: { id: input.partner_id },
    })
    if (!(partners as any[])?.length) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Partner ${input.partner_id} not found`)
    }

    await assertBriefChoiceOwnership(container, [
      { partner_id: input.partner_id, rate_id: input.rate_id ?? null, sample_ids: input.sample_ids ?? null },
    ])

    const position = choices.reduce((m, c) => Math.max(m, Number(c.position ?? 0) + 1), 0)
    const created = await service.createPartnerQuoteBriefChoices({
      step_id: step.id,
      partner_id: input.partner_id,
      rate_id: input.rate_id ?? null,
      sample_ids: input.sample_ids?.length ? input.sample_ids : null,
      note: input.note ?? null,
      position,
    })
    const id = Array.isArray(created) ? created[0].id : created.id
    return new StepResponse({ id }, id)
  },
  async (id: string | undefined, { container }) => {
    if (!id) return
    await container.resolve<any>(PARTNER_QUOTE_MODULE).deletePartnerQuoteBriefChoices([id])
  }
)

export const addQuoteBriefChoiceWorkflow = createWorkflow(
  "add-quote-brief-choice",
  (input: AddQuoteBriefChoiceInput) => {
    const result = addQuoteBriefChoiceStep(input)
    return new WorkflowResponse(result)
  }
)
