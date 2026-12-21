/**
 * @route POST /admin/purchase-bill-materials/:id/resolve-shortfall — close a short count JYT has dealt with (#2990)
 * @scope admin
 *
 * The producer's bill was already lowered when the maker counted. This only
 * records that JYT settled the missing fabric with its supplier or carrier.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../../../../modules/inventory_orders"
import { adminResolveShortfallSchema } from "../../../material-earmarks/validators"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const parsed = adminResolveShortfallSchema.safeParse((req as any).validatedBody ?? req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`)
  }
  const svc: any = req.scope.resolve(ORDER_INVENTORY_MODULE)
  const line = await svc.retrievePurchaseBillMaterial(req.params.id)
  if (line.shortfall_status !== "open") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This line has no open shortfall.")
  }
  const updated = await svc.updatePurchaseBillMaterials({
    id: line.id,
    shortfall_status: "resolved",
    metadata: {
      ...(line.metadata ?? {}),
      shortfall_resolved: { notes: parsed.data.notes, by: (req as any).auth_context?.actor_id ?? null, at: new Date().toISOString() },
    },
  })
  res.json({ id: updated.id, shortfall_status: updated.shortfall_status })
}
