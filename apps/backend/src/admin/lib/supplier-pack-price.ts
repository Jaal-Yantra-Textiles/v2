import { jytPack, unitCostFor } from "../../modules/inventory_orders/lib/jyt-material"

/**
 * What the supplier asks per unit for this quantity: their price for whole
 * packs when THEY give the discount, else the material's normal cost. A
 * discount JYT gives itself never lowers what JYT owes.
 */
export const supplierUnitPrice = (
  rm: { unit_cost?: unknown; pack_size?: unknown; pack_discount_percent?: unknown; pack_discount_from_supplier?: unknown },
  quantity: unknown
): number | null => {
  const cost = Number(rm.unit_cost)
  if (rm.unit_cost == null || !Number.isFinite(cost)) return null
  const pack = rm.pack_discount_from_supplier === true ? jytPack(rm) : null
  return unitCostFor({ unit_cost: cost, quantity: Number(quantity) || 0, pack }).unit_cost
}
