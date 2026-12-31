import { MedusaError } from "@medusajs/framework/utils"

/**
 * What currency a payout is denominated in (#1612).
 *
 * ## The rule
 *
 * A payout is in the currency of the work it pays for: the run's stated
 * currency, then its design's, then INR (`lib/work-orders/own-currency`), the
 * same currency the partner reads on the job. An AUD design whose run stated
 * nothing used to be paid as rupees.
 *
 * ## 🔴 Nothing is converted, nothing is mixed
 *
 * One payout has one total, so every line must be in one currency. Lines that
 * disagree, with each other or with the currency the caller asked for, are
 * refused with the jobs named. Until 2026-12-29 a run in another currency was
 * converted at the day's rate (#3097). A maker is paid what was agreed, in the
 * currency it was agreed in.
 */

export const normaliseCurrency = (code: unknown): string =>
  String(code ?? "").trim().toLowerCase()

/**
 * The currency a submission is denominated in.
 *
 * Precedence: what the caller explicitly asked for, then the partner's own
 * `currency_code`, then `inr`.
 *
 * ⚠️ The partner fallback is deliberately second, not first. An admin recording
 * a payout they have already made in a particular currency is stating a fact,
 * and a partner default must not silently override it.
 *
 * ⚠️ `inr` last because a partner's `currency_code` is genuinely NULL on real
 * rows. A default is a guess, so it is the last resort rather than the first,
 * and it is one place rather than scattered through the callers.
 */
export function resolveSubmissionCurrency(input: {
  explicit?: string | null
  partnerCurrency?: string | null
  fallback?: string
}): string {
  return (
    normaliseCurrency(input.explicit) ||
    normaliseCurrency(input.partnerCurrency) ||
    normaliseCurrency(input.fallback) ||
    "inr"
  )
}

export type PayoutSource = {
  /** Named in the refusal, e.g. "job prod_run_1". */
  label: string
  /** Null when the record states none: it is in the payout's own currency. */
  currency: string | null
}

/**
 * PURE: the one currency a payout is in. Throws when its sources disagree with
 * each other, or with what the caller asked for.
 */
export function payoutCurrency(input: {
  explicit?: string | null
  partnerCurrency?: string | null
  sources: PayoutSource[]
}): string {
  const explicit = normaliseCurrency(input.explicit)
  const unstated = resolveSubmissionCurrency(input)
  const byCurrency = new Map<string, string[]>()
  for (const source of input.sources) {
    const currency = normaliseCurrency(source.currency) || unstated
    byCurrency.set(currency, [...(byCurrency.get(currency) ?? []), source.label])
  }
  const list = [...byCurrency]
    .map(([currency, labels]) => `${currency.toUpperCase()} (${[...new Set(labels)].join(", ")})`)
    .join(" and ")

  if (byCurrency.size > 1) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `A payout is in one currency, and this one mixes ${list}. Raise a separate payout for each currency.`
    )
  }
  const own = [...byCurrency.keys()][0]
  if (explicit && own && own !== explicit) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `This payout was asked for in ${explicit.toUpperCase()}, but its work is in ${list}. Amounts are never converted: ` +
        `raise it in ${own.toUpperCase()}, or correct the currency on the job or its design first.`
    )
  }
  return own ?? unstated
}
