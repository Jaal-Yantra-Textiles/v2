/**
 * @route POST /admin/production-runs/:id/add-steps — give steps (tasks) to a
 *   run already with its maker that has none. Same task creator as dispatch;
 *   the run's status is unchanged and the maker is not messaged again.
 *   409 when the run already has steps; the same steps asked again answer
 *   `already: true` and write nothing.
 * @scope admin
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { addStepsToRun } from "../../../../../lib/run-add-steps"
import type { AdminAddRunStepsReq } from "./validators"

export const POST = async (req: MedusaRequest<AdminAddRunStepsReq>, res: MedusaResponse) => {
  try {
    const out = await addStepsToRun(req.scope, req.params.id, req.validatedBody?.template_ids ?? null)
    res.status(out.already ? 200 : 201).json(out)
  } catch (e: any) {
    // Medusa answers CONFLICT with a generic idempotency text; say why.
    if (e instanceof MedusaError && e.type === MedusaError.Types.CONFLICT) {
      res.status(409).json({ type: "conflict", message: e.message })
      return
    }
    throw e
  }
}
