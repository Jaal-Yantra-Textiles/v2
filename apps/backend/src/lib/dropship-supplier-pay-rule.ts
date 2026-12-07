/**
 * #2732 Flow B — the drop-ship supplier pay RULE, alone, so `lib/dropship.ts`
 * can validate it without importing the pay module (which imports it back).
 * See `lib/dropship-supplier-pay.ts` for what the rule means.
 */
import { MedusaError } from "@medusajs/framework/utils"

export const SUPPLIER_PAY_CUT_MIN = 15
export const SUPPLIER_PAY_CUT_MAX = 20
export const SUPPLIER_PAY_DEFAULT_CUT = 20

export type SupplierPayRule =
  | { mode: "cut"; cut_percent: number }
  | { mode: "fixed"; amount: number }

export const DEFAULT_SUPPLIER_PAY: SupplierPayRule = { mode: "cut", cut_percent: SUPPLIER_PAY_DEFAULT_CUT }

const round2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** PURE — a valid rule or a thrown INVALID_DATA. `undefined` → the default. */
export function normalizeSupplierPayRule(input: unknown): SupplierPayRule {
  if (input == null) return DEFAULT_SUPPLIER_PAY
  const r = input as any
  if (r.mode === "fixed") {
    const amount = round2(num(r.amount))
    if (!(amount > 0)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Enter the supplier's price per piece in rupees.")
    }
    return { mode: "fixed", amount }
  }
  if (r.mode === "cut" || r.mode == null) {
    const cut = r.cut_percent == null ? SUPPLIER_PAY_DEFAULT_CUT : num(r.cut_percent)
    if (cut < SUPPLIER_PAY_CUT_MIN || cut > SUPPLIER_PAY_CUT_MAX) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Your cut must be between ${SUPPLIER_PAY_CUT_MIN}% and ${SUPPLIER_PAY_CUT_MAX}%.`
      )
    }
    return { mode: "cut", cut_percent: round2(cut) }
  }
  throw new MedusaError(MedusaError.Types.INVALID_DATA, "Supplier pay is either a cut or a fixed price.")
}

