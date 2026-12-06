/**
 * @route GET  /admin/inventory-orders/:id/quality-checks — the checks on a producer's purchase, newest first (#2732 S1c)
 * @route POST /admin/inventory-orders/:id/quality-checks — record our check: passed, or failed (replace | partial_credit)
 * @scope admin
 *
 * Passing (or failing with a partial credit) is what lets the supplier bill a
 * producer's purchase; nothing else does.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ORDER_INVENTORY_MODULE } from "../../../../../modules/inventory_orders"
import { recordQualityCheckWorkflow } from "../../../../../workflows/inventory_orders/record-quality-check"
import { RecordQualityCheckReq } from "./validators"

const listChecks = async (scope: any, orderId: string) => {
  const svc: any = scope.resolve(ORDER_INVENTORY_MODULE)
  const rows = await svc.listQualityChecks({ inventory_orders_id: orderId }, { order: { created_at: "DESC" } })
  return rows.map((c: any) => ({
    id: c.id,
    result: c.result,
    outcome: c.outcome ?? null,
    credit_amount: c.credit_amount != null ? Number(c.credit_amount) : null,
    notes: c.notes ?? null,
    photos: c.photos ?? [],
    decided_by: c.decided_by ?? null,
    created_at: c.created_at,
  }))
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ quality_checks: await listChecks(req.scope, req.params.id) })
}

export const POST = async (req: AuthenticatedMedusaRequest<RecordQualityCheckReq>, res: MedusaResponse) => {
  const body = req.validatedBody
  const { result } = await recordQualityCheckWorkflow(req.scope).run({
    input: {
      inventory_order_id: req.params.id,
      result: body.result,
      outcome: body.outcome ?? null,
      credit_amount: body.credit_amount ?? null,
      notes: body.notes ?? null,
      photos: body.photos ?? null,
      decided_by: req.auth_context?.actor_id ?? null,
    },
  })
  const checks = await listChecks(req.scope, req.params.id)
  res.status(201).json({ quality_check: checks.find((c: any) => c.id === result.check_id), quality_checks: checks })
}
