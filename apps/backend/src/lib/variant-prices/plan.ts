/**
 * What setting a variant's prices will change, worked out before anything is
 * written (#1966). Pure: no container, no writes.
 *
 * Only the currencies named are touched, each by its own row id. A price is
 * never lost because the caller did not mention it.
 */
import { MedusaError } from "@medusajs/framework/utils"

export type WantedPrice = { amount: number; currency_code: string }

export type ExistingPrice = {
  id: string
  amount: number
  currency_code: string
  min_quantity?: unknown
  max_quantity?: unknown
  rules_count?: number | null
  price_list_id?: string | null
  /** Present when the FX job made this row from another price. */
  fx_price_meta?: { id: string; base_currency: string; base_amount: unknown } | null
}

export type PricePlan = {
  /** Rows that change. `clear_meta_id`: it was a converted price and is now set by hand. */
  update: Array<{ id: string; currency_code: string; from: number; to: number; clear_meta_id: string | null }>
  add: WantedPrice[]
  /** Asked for, already so. */
  unchanged: Array<{ id: string; currency_code: string; amount: number }>
  /** Converted prices that follow a changed price once the FX job has run. */
  will_reconvert: string[]
  /** Prices nobody asked to change, left as they are. */
  kept: Array<{ currency_code: string; amount: number; converted: boolean }>
}

const lower = (s: unknown) => String(s).toLowerCase()
const unset = (v: unknown) => v === null || v === undefined || v === ""

/** The plain price: no quantity step, no rule (region, customer group), no price list. */
export const isPlain = (p: ExistingPrice) =>
  unset(p.min_quantity) && unset(p.max_quantity) && !Number(p.rules_count ?? 0) && !p.price_list_id

export function planVariantPrices(existing: ExistingPrice[], wanted: WantedPrice[]): PricePlan {
  const plan: PricePlan = { update: [], add: [], unchanged: [], will_reconvert: [], kept: [] }
  const plain = existing.filter(isPlain)
  const asked = new Set<string>()
  const moved = new Map<string, number>()

  for (const w of wanted) {
    const currency_code = lower(w.currency_code)
    if (asked.has(currency_code)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `${currency_code} is given twice. Nothing was changed.`)
    }
    asked.add(currency_code)
    const rows = plain.filter((p) => lower(p.currency_code) === currency_code)
    if (rows.length > 1) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `This variant has ${rows.length} plain ${currency_code} prices, so it is not clear which one to change. Remove the extra ones first. Nothing was changed.`
      )
    }
    const [row] = rows
    if (!row) {
      plan.add.push({ amount: w.amount, currency_code })
      continue
    }
    const from = Number(row.amount)
    const clear_meta_id = row.fx_price_meta?.id ?? null
    if (from === w.amount && !clear_meta_id) {
      plan.unchanged.push({ id: row.id, currency_code, amount: from })
    } else {
      plan.update.push({ id: row.id, currency_code, from, to: w.amount, clear_meta_id })
    }
    moved.set(currency_code, w.amount)
  }

  for (const p of plain) {
    const currency_code = lower(p.currency_code)
    if (asked.has(currency_code)) continue
    const meta = p.fx_price_meta
    const base = meta ? moved.get(lower(meta.base_currency)) : undefined
    if (meta && base !== undefined && Number(meta.base_amount) !== base) plan.will_reconvert.push(currency_code)
    else plan.kept.push({ currency_code, amount: Number(p.amount), converted: !!meta })
  }
  return plan
}

/**
 * The prices to hand to the FX job. It fills every missing currency from EACH
 * price it is given, several at a time, so two sources would both add the same
 * missing currency. One source is enough, plus any price others follow.
 */
export function conversionSources(
  rows: Array<{ id: string; currency_code: string }>,
  existing: ExistingPrice[]
): string[] {
  const followed = new Set(existing.filter(isPlain).map((p) => lower(p.fx_price_meta?.base_currency ?? "")))
  const sources = rows.filter((r) => followed.has(lower(r.currency_code)))
  return (sources.length ? sources : rows.slice(0, 1)).map((r) => r.id)
}
