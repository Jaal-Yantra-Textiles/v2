/**
 * @route POST /admin/forms/:id/responses/restore
 * @body { ids: string[] } — responses of THIS form (max 500)
 * Brings back soft-deleted responses.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { softDeleteFormResponsesWorkflow } from "../../../../../../workflows/forms/soft-delete-form-responses"
import type { AdminFormResponsesBatch } from "../../../validators"

export const POST = async (
  req: MedusaRequest<AdminFormResponsesBatch>,
  res: MedusaResponse
) => {
  const { result } = await softDeleteFormResponsesWorkflow(req.scope).run({
    input: { form_id: req.params.id, ids: req.validatedBody.ids, action: "restore" },
  })
  res.status(200).json({ restored: result.count })
}
