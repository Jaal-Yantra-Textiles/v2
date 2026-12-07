import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { MedusaError } from "@medusajs/framework/utils"

import { FORMS_MODULE } from "../../modules/forms"

/**
 * Hide (soft-delete) or bring back responses of ONE form — e.g. clearing
 * contact-form spam. Ids that belong to another form are refused, so a
 * pasted list can't reach outside the form named in the URL. Soft delete
 * only: `restore` undoes it.
 */
export type FormResponsesBatchInput = {
  form_id: string
  ids: string[]
  action: "delete" | "restore"
}

const softDeleteOrRestoreStep = createStep(
  "soft-delete-or-restore-form-responses",
  async (input: FormResponsesBatchInput, { container }) => {
    const service: any = container.resolve(FORMS_MODULE)
    const rows: any[] = await service.listFormResponses(
      { id: input.ids },
      { select: ["id", "form_id"], withDeleted: true }
    )
    const found = new Set(rows.map((r) => r.id))
    const missing = input.ids.filter((id) => !found.has(id))
    const otherForm = rows.filter((r) => r.form_id !== input.form_id).map((r) => r.id)
    if (missing.length || otherForm.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Not responses of form ${input.form_id}: ${[...missing, ...otherForm].join(", ")}`
      )
    }
    if (input.action === "delete") {
      await service.softDeleteFormResponses(input.ids)
    } else {
      await service.restoreFormResponses(input.ids)
    }
    return new StepResponse({ count: input.ids.length }, input)
  },
  async (prev, { container }) => {
    if (!prev) return
    const service: any = container.resolve(FORMS_MODULE)
    if (prev.action === "delete") {
      await service.restoreFormResponses(prev.ids)
    } else {
      await service.softDeleteFormResponses(prev.ids)
    }
  }
)

export const softDeleteFormResponsesWorkflow = createWorkflow(
  "soft-delete-form-responses",
  (input: FormResponsesBatchInput) => {
    const result = softDeleteOrRestoreStep(input)
    return new WorkflowResponse(result)
  }
)
