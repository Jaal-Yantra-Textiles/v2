/**
 * @route POST /admin/forms/:id/responses/delete
 * @body { ids: string[] } — responses of THIS form (max 500)
 * Soft-deletes them (hidden from lists; POST …/restore brings them back).
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { softDeleteFormResponsesWorkflow } from "../../../../../../workflows/forms/soft-delete-form-responses"
import type { AdminFormResponsesBatch } from "../../../validators"

export const POST = async (
  req: MedusaRequest<AdminFormResponsesBatch>,
  res: MedusaResponse
) => {
  const { result } = await softDeleteFormResponsesWorkflow(req.scope).run({
    input: { form_id: req.params.id, ids: req.validatedBody.ids, action: "delete" },
  })
  res.status(200).json({ deleted: result.count })
}
