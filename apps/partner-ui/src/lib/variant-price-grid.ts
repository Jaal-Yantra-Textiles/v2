import { castNumber } from "./cast-number"

/**
 * The price grid has ONE cell per currency and per region. A variant can hold
 * prices that have no cell: quantity steps ("50 or more"), or prices with any
 * other rule. The save route takes the COMPLETE list and deletes every price
 * whose id is not in it, so those must be sent back as they are.
 */
export type GridPrice = {
  id: string
  amount: number | string
  currency_code: string
  min_quantity?: unknown
  max_quantity?: unknown
  rules?: Record<string, unknown> | null
}

export type PriceSaveRow = {
  id?: string
  currency_code: string
  amount: number
  rules?: { region_id: string }
}

const unset = (v: unknown) => v === null || v === undefined || v === ""

/** The cell a price is edited in: a region id, a currency code, or null for none. */
export const priceCellKey = (price: GridPrice): string | null => {
  if (!unset(price.min_quantity) || !unset(price.max_quantity)) return null
  const rules = Object.keys(price.rules ?? {})
  if (!rules.length) return price.currency_code || null
  return rules.length === 1 && rules[0] === "region_id" ? String(price.rules!.region_id) : null
}

/** Cell key -> its price. If two prices claim a cell, the first one has it. */
export const pricesByCell = <T extends GridPrice>(prices: T[] | null | undefined): Record<string, T> => {
  const cells: Record<string, T> = {}
  for (const price of prices ?? []) {
    const key = priceCellKey(price)
    if (key && !(key in cells)) cells[key] = price
  }
  return cells
}

/**
 * The complete list to save: the cells as edited, plus every price without a
 * cell. An emptied cell is left out, which removes that price.
 *
 * `rules` goes only on a NEW region price: left out, a saved price keeps its own.
 */
export const buildPriceSave = (
  existing: GridPrice[] | null | undefined,
  values: Record<string, string | number | undefined> | null | undefined,
  regionCurrency: Record<string, string>
): PriceSaveRow[] => {
  const cells = pricesByCell(existing)
  const inCells = new Set(Object.values(cells).map((p) => p.id))

  const edited = Object.entries(values ?? {})
    .filter(([, value]) => value !== "" && value !== undefined)
    .map(([key, value]): PriceSaveRow => {
      const price = cells[key]
      const amount = castNumber(value!)
      if (price) return { id: price.id, currency_code: price.currency_code, amount }
      return key.startsWith("reg_")
        ? { currency_code: regionCurrency[key], amount, rules: { region_id: key } }
        : { currency_code: key, amount }
    })

  const withoutCell = (existing ?? [])
    .filter((p) => !inCells.has(p.id))
    .map((p) => ({ id: p.id, currency_code: p.currency_code, amount: Number(p.amount) }))

  return [...edited, ...withoutCell]
}
