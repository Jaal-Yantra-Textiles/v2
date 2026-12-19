import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { getPartnerFromAuthContext } from "../helpers"
import { resolvePartnerHomeLocation } from "../lib/partner-home-location"
import { listPartnerInventoryItemsWorkflow } from "../../../workflows/inventory/list-partner-inventory-items"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  // #2286 — the partner's store location, else their linked warehouse. A
  // partner with no store used to see an empty list here however much sat in
  // their warehouse.
  const { location_id: locationId } = await resolvePartnerHomeLocation(
    req.auth_context,
    req.scope
  )

  if (!locationId) {
    return res.json({ inventory_items: [], count: 0, offset: 0, limit: 20 })
  }

  const qv = (req.validatedQuery ?? req.query ?? {}) as Record<string, any>
  const q = typeof qv.q === "string" ? qv.q.trim() : ""
  const limit = Number.isFinite(Number(qv.limit)) ? Number(qv.limit) : 20
  const offset = Number.isFinite(Number(qv.offset)) ? Number(qv.offset) : 0
  // #2935 — materials by default; finished products only when asked for.
  const includeProducts = qv.include_products === true || qv.include_products === "true"

  // Auth + "which location is theirs" is all this route contributes — the
  // listing itself belongs to the workflow so the admin inspection mirror runs
  // the same code rather than a second copy of it (#843).
  const { result } = await listPartnerInventoryItemsWorkflow(req.scope).run({
    input: { locationId, partnerId: partner.id, q, offset, limit, include_products: includeProducts },
  })

  res.json(result)
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  const body = req.body as Record<string, any>
  const inventoryService = req.scope.resolve(Modules.INVENTORY) as any
  const item = await inventoryService.createInventoryItems(body)

  // Auto-create a level at the partner's location
  try {
    const { location_id } = await resolvePartnerHomeLocation(req.auth_context, req.scope)
    if (location_id) {
      await inventoryService.createInventoryLevels([{
        inventory_item_id: item.id,
        location_id,
        stocked_quantity: 0,
      }])
    }
  } catch {
    // Non-critical
  }

  res.status(201).json({ inventory_item: item })
}
