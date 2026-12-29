/**
 * The currency a task's cost is written in: the task's own, else the store's
 * default, else (a maker with no store) the partner's. Null when none is known.
 */
const clean = (code: unknown): string | null => {
  const value = typeof code === "string" ? code.trim().toLowerCase() : ""
  return /^[a-z]{3}$/.test(value) ? value : null
}

type StoreCurrency = { currency_code?: string | null; is_default?: boolean | null } | null

export const taskCurrency = (
  task: { cost_currency?: string | null } | null | undefined,
  stores: Array<Record<string, any>> | null | undefined,
  partnerCurrency?: string | null
): string | null => {
  const own = clean(task?.cost_currency)
  if (own) return own
  const listed = ((stores?.[0]?.supported_currencies ?? []) as StoreCurrency[]).filter(Boolean)
  return clean((listed.find((c) => c?.is_default) ?? listed[0])?.currency_code) ?? clean(partnerCurrency)
}

/** What the finish form sends. No cost typed: nothing, so no currency is stamped. */
export const taskCostPayload = (typed: string, currency: string | null) => {
  const cost = parseFloat(typed)
  if (!(cost > 0)) return undefined
  return { actual_cost: cost, ...(currency ? { cost_currency: currency } : {}) }
}
