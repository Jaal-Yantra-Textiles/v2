/**
 * @route GET  /partners/inventory/items — inventory items at your locations (#3062 slice 6)
 * @route POST /partners/inventory/items — create one, stocked at your location(s)
 * @scope partner — shared JYT: only items with a level at your locations;
 *   dedicated store: every item on the server. See lib/partner-inventory-scope.ts.
 *
 * Same shape as Medusa's `GET/POST /admin/inventory-items`, with each item's
 * `location_levels` limited to your locations and its totals summed from them.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { createInventoryItemsWorkflow } from "@medusajs/medusa/core-flows"

import {
  assertOwnsLocation,
  itemIdsAtLocations,
  ownsLocation,
  pageFrom,
  presentItem,
  requireInventoryPartner,
  scopedLocationFilter,
} from "../../../../lib/partner-inventory-scope"
import { PartnerInventoryItemCreate } from "../validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope } = await requireInventoryPartner(req)
  const qv = (req.query ?? {}) as Record<string, any>
  const { limit, offset, order } = pageFrom(qv)
  const locations = scopedLocationFilter(scope, qv.location_id)
  const ids = await itemIdsAtLocations(req.scope, locations)
  if (ids && !ids.length) return res.json({ inventory_items: [], count: 0, offset, limit })

  const filters: Record<string, any> = {}
  if (ids) filters.id = ids
  if (typeof qv.id === "string" && qv.id) filters.id = ids ? ids.filter((i) => i === qv.id) : [qv.id]
  if (typeof qv.q === "string" && qv.q.trim()) filters.q = qv.q.trim()
  if (typeof qv.sku === "string" && qv.sku) filters.sku = qv.sku
  if (filters.id && !filters.id.length) return res.json({ inventory_items: [], count: 0, offset, limit })

  const inv: any = req.scope.resolve(Modules.INVENTORY)
  const [items, count] = await inv.listAndCountInventoryItems(filters, { skip: offset, take: limit, order })
  const itemIds = (items ?? []).map((i: any) => i.id)
  const levels: any[] = itemIds.length ? await inv.listInventoryLevels({ inventory_item_id: itemIds }, { take: null }) : []
  const inventory_items = (items ?? []).map((i: any) =>
    presentItem(
      i,
      levels.filter((l) => l.inventory_item_id === i.id && ownsLocation(scope, l.location_id))
    )
  )
  res.json({ inventory_items, count, offset, limit })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope } = await requireInventoryPartner(req)
  const body = PartnerInventoryItemCreate.parse(req.validatedBody ?? req.body)
  for (const l of body.location_levels) assertOwnsLocation(scope, l.location_id)
  const { location_levels, ...fields } = body
  const { result } = await createInventoryItemsWorkflow(req.scope).run({
    input: { items: [{ ...(fields as any), location_levels }] },
  })
  const created = (result as any[])[0]
  const inv: any = req.scope.resolve(Modules.INVENTORY)
  const levels = await inv.listInventoryLevels({ inventory_item_id: created.id }, { take: null })
  res.status(201).json({ inventory_item: presentItem(created, levels.filter((l: any) => ownsLocation(scope, l.location_id))) })
}
