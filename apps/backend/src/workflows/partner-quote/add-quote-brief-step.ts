import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import type { AdminAddQuoteBriefStepReqType } from "../../api/admin/quote-briefs/validators"
import { assertFibreMaterials } from "../../modules/partner-quote/lib/brief-fibre"
import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { assertBriefChoiceOwnership } from "../../modules/partner-quote/lib/brief-choice-ownership"
import { BRIEF_CHOICE_LOCKED_STATUSES } from "./update-quote-brief-choice"

export type AddQuoteBriefStepInput = AdminAddQuoteBriefStepReqType & {
  brief_id: string
  option_id: string
}

/**
 * Add a step (with its partners) to one option of a brief that already
 * exists, e.g. an optional "Your colour" extra after the buyer has the link.
 * The link, her answers and her picks stay. Sends nothing.
 *
 * Steps after the new slot move down one, so the order she sees stays the
 * order the work happens in.
 */
const addQuoteBriefStepStep = createStep(
  "add-quote-brief-step-step",
  async (input: AddQuoteBriefStepInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)

    const { data } = await query.graph({
      entity: "partner_quote_brief_option",
      fields: ["id", "brief.id", "brief.status", "steps.id", "steps.position", "parts.id"],
      filters: { id: input.option_id },
    })
    const option = (data as any[])[0]
    // An option id from another brief reads as not found, never as editable.
    if (!option || option.brief?.id !== input.brief_id) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Option ${input.option_id} not found on brief ${input.brief_id}`)
    }
    const status = option.brief.status
    if ((BRIEF_CHOICE_LOCKED_STATUSES as readonly string[]).includes(status)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This brief is ${status}; its steps can no longer change.`)
    }

    if (input.part_id && !((option.parts ?? []) as any[]).some((p) => p?.id === input.part_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Part ${input.part_id} is not in this style.`)
    }

    const choices = input.choices ?? []
    const partnerIds = [...new Set(choices.map((c) => c.partner_id))]
    if (partnerIds.length !== choices.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A partner can be offered only once per step.")
    }
    if (partnerIds.length) {
      const { data: partners } = await query.graph({ entity: "partners", fields: ["id"], filters: { id: partnerIds } })
      const found = new Set((partners as any[]).map((p) => p.id))
      const missing = partnerIds.filter((id) => !found.has(id))
      if (missing.length) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Partner(s) not found: ${missing.join(", ")}`)
      await assertBriefChoiceOwnership(
        container,
        choices.map((c) => ({ partner_id: c.partner_id, rate_id: c.rate_id ?? null, sample_ids: c.sample_ids ?? null }))
      )
    }

    await assertFibreMaterials(container, [input.fibre_material_id])

    const existing = [...((option.steps ?? []) as any[])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    const slot = input.position != null ? Math.min(input.position, existing.length) : existing.length
    // Renumber the whole option first so the new slot is unambiguous even
    // when old positions had gaps or repeats.
    const renumber = existing.map((s, i) => ({ id: s.id, position: i < slot ? i : i + 1 }))
    if (renumber.length) await service.updatePartnerQuoteBriefSteps(renumber)

    const step = await service.createPartnerQuoteBriefSteps({
      option_id: option.id,
      part_id: input.part_id ?? null,
      position: slot,
      label: input.label,
      kind: input.kind ?? (input.technique ? "process" : "fabric"),
      technique: input.technique ?? null,
      qty_per_piece: input.qty_per_piece ?? null,
      note: input.note ?? null,
      lead_days: input.lead_days ?? null,
      optional: !!input.optional,
      per_order: !!input.per_order,
      fibre_material_id: input.fibre_material_id ?? null,
      fibre_grams: input.fibre_grams ?? null,
    })
    if (choices.length) {
      await service.createPartnerQuoteBriefChoices(
        choices.map((c, ci) => ({
          step_id: step.id,
          partner_id: c.partner_id,
          rate_id: c.rate_id ?? null,
          sample_ids: c.sample_ids?.length ? c.sample_ids : null,
          note: c.note ?? null,
          position: ci,
        }))
      )
    }
    return new StepResponse(
      { id: step.id },
      { id: step.id, previous: existing.map((s) => ({ id: s.id, position: s.position ?? 0 })) }
    )
  },
  async (comp: { id: string; previous: { id: string; position: number }[] } | undefined, { container }) => {
    if (!comp) return
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const choices = await service.listPartnerQuoteBriefChoices({ step_id: comp.id })
    if (choices.length) await service.deletePartnerQuoteBriefChoices(choices.map((c: any) => c.id))
    await service.deletePartnerQuoteBriefSteps([comp.id])
    if (comp.previous.length) await service.updatePartnerQuoteBriefSteps(comp.previous)
  }
)

export const addQuoteBriefStepWorkflow = createWorkflow(
  "add-quote-brief-step",
  (input: AddQuoteBriefStepInput) => {
    const result = addQuoteBriefStepStep(input)
    return new WorkflowResponse(result)
  }
)
