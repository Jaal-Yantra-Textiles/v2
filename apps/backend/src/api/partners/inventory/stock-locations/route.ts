/**
 * @route GET /partners/inventory/stock-locations — your locations (with address)
 * @scope partner — shared JYT: your linked warehouses and store locations, never
 *   JYT's own; dedicated store: every location on the server.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"

import { pageFrom, requireInventoryPartner } from "../../../../lib/partner-inventory-scope"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope } = await requireInventoryPartner(req)
  const qv = (req.query ?? {}) as Record<string, any>
  const { limit, offset } = pageFrom(qv)
  if (scope.locationIds && !scope.locationIds.length) return res.json({ stock_locations: [], count: 0, offset, limit })
  const filters: Record<string, any> = {}
  if (typeof qv.q === "string" && qv.q.trim()) filters.q = qv.q.trim()
  if (scope.locationIds) filters.id = scope.locationIds // applied last
  const sl: any = req.scope.resolve(Modules.STOCK_LOCATION)
  const [stock_locations, count] = await sl.listAndCountStockLocations(filters, {
    skip: offset,
    take: limit,
    relations: ["address"],
    order: { name: "ASC" },
  })
  res.json({ stock_locations, count, offset, limit })
}
