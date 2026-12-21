/**
 * @route POST /admin/purchase-bill-materials/:id/receipt — count JYT fabric in, or override the maker's count (#2990)
 * @scope admin
 *
 * Before the maker has counted: this IS the count (stock moves to the maker's
 * warehouse). After: it replaces the maker's count for billing — the credit on
 * the producer's bill is re-booked to match; stock is not moved a second time.
 * A reason is required.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { applyMaterialReceipt, billsWithWaitingJobs } from "../../../../../lib/jyt-materials"
import { startBillJobs } from "../../../../../workflows/design-inquiries/start-estimate-job"
import { adminMaterialReceiptSchema } from "../../../material-earmarks/validators"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const parsed = adminMaterialReceiptSchema.safeParse((req as any).validatedBody ?? req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`)
  }
  const out = await applyMaterialReceipt(req.scope, {
    line_id: req.params.id,
    counted: parsed.data.counted,
    damaged: parsed.data.damaged ?? 0,
    photos: parsed.data.photos ?? [],
    notes: parsed.data.notes,
    by: (req as any).auth_context?.actor_id ?? null,
    by_type: "admin",
  })
  const started: string[] = []
  for (const billId of await billsWithWaitingJobs(req.scope, out.design_id)) {
    started.push(...(await startBillJobs(req.scope, billId)))
  }
  res.json({ ...out, started_job_ids: started })
}
