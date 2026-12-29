/**
 * What a run pays its maker, in the run's own currency. Pure. The same rule as
 * the payout the server drafts: good pieces, never more than were ordered.
 */
type PayRun = {
  quantity?: number | string | null
  partner_cost_estimate?: number | string | null
  cost_type?: string | null
}

const round = (n: number) => Math.round(n * 100) / 100
const positive = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** The agreed pay for the whole job, or null when no price was agreed. */
export const offeredPay = (run: PayRun | null | undefined): { total: number; pieces: number | null } | null => {
  const cost = positive(run?.partner_cost_estimate)
  if (!cost) return null
  const pieces = positive(run?.quantity)
  return { total: round(run?.cost_type === "per_unit" ? cost * (pieces ?? 1) : cost), pieces }
}

/**
 * What `good` pieces come to. A maker's job from an accepted estimate is paid
 * piece by piece even when its price was one total; a total JYT agreed stands.
 */
export const payForGood = (input: {
  cost: number
  costType: "per_unit" | "total"
  ordered: number
  good: number
  perPieceShare?: boolean
}): number => {
  const billed = Math.max(0, input.ordered > 0 ? Math.min(input.good, input.ordered) : input.good)
  if (input.costType === "per_unit") return round(input.cost * billed)
  return input.perPieceShare && input.ordered > 0 ? round((input.cost * billed) / input.ordered) : round(input.cost)
}

/** A maker's run made from a producer's accepted estimate. */
export const isProducerJob = (run: { metadata?: Record<string, unknown> | null } | null | undefined): boolean =>
  run?.metadata?.source === "partner.estimate_accepted"
