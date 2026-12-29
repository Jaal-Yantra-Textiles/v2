import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { messageView, partnerNames, WORK_MESSAGE_ABOUT } from "../../../lib/work-messages"
import { MESSAGING_MODULE } from "../../../modules/messaging"

/**
 * GET /admin/work-messages?about_type&about_id: what a producer and their
 * makers wrote about one job, estimate request or stock order. A job's messages
 * are also on the run's timeline; the other two have no timeline. Read only.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const about_type = String(req.query.about_type ?? "")
  const about_id = String(req.query.about_id ?? "")
  if (!(WORK_MESSAGE_ABOUT as readonly string[]).includes(about_type) || !about_id)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "about_type (production_run, design_inquiry or maker_order) and about_id are required.")
  const svc: any = req.scope.resolve(MESSAGING_MODULE)
  const rows: any[] = await svc.listPartnerWorkMessages({ about_type, about_id }, { take: 500, order: { created_at: "ASC" } })
  const names = await partnerNames(req.scope, rows.flatMap((r) => [r.from_partner_id, r.to_partner_id]))
  res.json({ messages: rows.map((r) => ({ ...messageView(r, names), about_label: r.about_label })), count: rows.length })
}
