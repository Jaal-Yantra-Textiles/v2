/**
 * GET/POST /admin/partners/:id/link-deposit — #3062: an instance partner's
 * deposit with JYT for maker orders. GET: where it stands, its movements and
 * the orders waiting on it. POST: staff record money (a bank transfer
 * received, a correction); waiting orders the new balance covers are released.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { containerMakerOrderDeps, depositStatement } from "../../../../../lib/jyt-link-maker-orders"
import { recordDepositEntryWorkflow } from "../../../../../workflows/jyt-link/maker-orders"
import { requirePartner } from "../../../../../lib/require-partner"
import type { AdminLinkDepositEntryBody } from "./validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json(await depositStatement(containerMakerOrderDeps(req.scope), String(req.params.id)))
}

export const POST = async (req: AuthenticatedMedusaRequest<AdminLinkDepositEntryBody>, res: MedusaResponse) => {
  const body = req.validatedBody as AdminLinkDepositEntryBody
  await requirePartner(req.scope, String(req.params.id))
  const { result } = await recordDepositEntryWorkflow(req.scope).run({
    input: {
      partner_id: String(req.params.id),
      kind: body.kind,
      amount: body.amount,
      reason: body.reason,
      created_by: req.auth_context?.actor_id ?? null,
    },
  })
  res.status(201).json(result)
}
