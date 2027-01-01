import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { beginOrderEditOrderWorkflow } from "@medusajs/medusa/core-flows"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../helpers"
import { personOrPartner } from "../../../lib/partner-actor"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const body = req.body as any
  await validatePartnerOrderOwnership(req.auth_context, body.order_id, req.scope)
  // A work order can't be edited (confirm/cancel refuse it), so never open one.
  await assertNotWorkOrder(body.order_id, req.scope)

  const { result } = await beginOrderEditOrderWorkflow(req.scope).run({
    input: {
      ...body,
      created_by: await personOrPartner(req),
    },
  })

  res.json({ order_change: result })
}
