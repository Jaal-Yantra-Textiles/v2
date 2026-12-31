/**
 * The price of whole packs, worked out the way the server does
 * (`modules/inventory_orders/lib/jyt-material.ts`): what is shown before taking
 * a fabric. The server's figure is the one billed.
 */
export type JytPack = { size: number; discount_percent: number }

const q6 = (v: number) => Number(v.toFixed(6))

/** 0 = a cut length. Whole = packs of the exact size, or everything left when that is a pack give or take a few centimetres. */
export const wholePacks = (quantity: number, pack: JytPack | null | undefined, available?: number | null): number => {
  const wanted = q6(quantity)
  if (!pack || !(wanted > 0)) return 0
  const count = Math.round(wanted / pack.size)
  if (count < 1) return 0
  const off = Math.abs(wanted - count * pack.size)
  if (off < 1e-6) return count
  const takesAll = available != null && Math.abs(available - wanted) < 1e-6
  return takesAll && off <= Math.min(0.025 * count, 0.1) * pack.size + 1e-9 ? count : 0
}

export const packUnitCost = (unitCost: number, pack: JytPack) => q6((unitCost * (100 - pack.discount_percent)) / 100)

/** The price per unit for this quantity: whole packs cost less, all of it or none. */
export const unitCostFor = (unitCost: number, quantity: number, pack?: JytPack | null, available?: number | null) => {
  const packs = wholePacks(quantity, pack, available)
  return { unit_cost: packs ? packUnitCost(unitCost, pack!) : unitCost, packs }
}
