import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { requestOrderApproval } from "../../../../../lib/order-approval/order-approval"
import { ORDER_APPROVAL_MODULE } from "../../../../../modules/order-approval"

/**
 * #2463 — ask the customer to approve the finished goods.
 *
 * POST { photo_urls?, note?, production_run_id?, order_line_item_id? } emails
 * the customer a no-login approve/reject link. With a run or a line it is for
 * ONE piece (its photos, its approval; the balance waits until every piece is
 * approved). Photos default to those attached to the runs, then the design. A
 * new request supersedes any still-open one for the same piece (or order).
 * GET lists the order's requests.
 */
const bodySchema = z.object({
  production_run_id: z.string().min(1).optional(),
  order_line_item_id: z.string().min(1).optional(),
  // Send although the piece / order is not finished (refused by default, 409).
  allow_unfinished: z.boolean().optional(),
  photo_urls: z.array(z.string().url()).optional(),
  note: z.string().max(2000).optional(),
})

const statusFor = (type: string | undefined) =>
  type === MedusaError.Types.NOT_FOUND ? 404 : type === MedusaError.Types.INVALID_DATA ? 400 : 409

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const parsed = bodySchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid request body", details: parsed.error.issues })
  }
  try {
    const approval = await requestOrderApproval(req.scope, {
      order_id: req.params.id,
      production_run_id: parsed.data.production_run_id,
      order_line_item_id: parsed.data.order_line_item_id,
      allow_unfinished: parsed.data.allow_unfinished,
      photo_urls: parsed.data.photo_urls,
      note: parsed.data.note,
      sent_by: (req as any).auth_context?.actor_id ?? null,
    })
    return res.status(200).json({ order_approval: approval })
  } catch (e: any) {
    if (e instanceof MedusaError) {
      return res.status(statusFor(e.type)).json({ message: e.message })
    }
    throw e
  }
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const rows = await req.scope.resolve<any>(ORDER_APPROVAL_MODULE).listForOrder(req.params.id)
  // Never the token hash.
  const order_approvals = rows.map(({ token_hash, ...rest }: any) => rest)
  return res.json({ order_approvals, count: order_approvals.length })
}
