import { ownFabricOnJob } from "./own-fabric"
import { r2, shareOf } from "./paise"

/**
 * What a producer pays for a SAMPLE (founder, 2026-12-31). PURE.
 *
 * - the fabric, for the metres that are billed for the sample;
 * - the maker's own price;
 * - 20% of those two, half to the maker and half to JYT. JYT's half on its own
 *   fabric IS the fee already on that fabric line, so it is never added again;
 * - once per design and maker, a pattern cost that goes to the maker in full.
 *
 * On such a sample JYT keeps no other share of the maker's pay.
 *
 * The rule is written on the request when it is sent: a request sent before it,
 * or while it is switched off, keeps the price it always had.
 */
export type SamplePriceRule = { maker_bps: number; jyt_bps: number; pattern_fee: number }

export const SAMPLE_PRICE_RULE: SamplePriceRule = { maker_bps: 1000, jyt_bps: 1000, pattern_fee: 1000 }

/** What a new sample request is priced by; null = switched off (`SAMPLE_PRICE_RULE=off`). */
export const samplePriceRule = (env: Record<string, string | undefined> = process.env): SamplePriceRule | null =>
  env.SAMPLE_PRICE_RULE === "off" ? null : SAMPLE_PRICE_RULE

type RuleRow = { purpose?: string | null; sample_maker_bps?: unknown; sample_jyt_bps?: unknown; sample_pattern_fee?: unknown }

/** The rule a request was sent with, or null when it is priced the old way. */
export function ruleOnRequest(inquiry: RuleRow | null | undefined): SamplePriceRule | null {
  if (inquiry?.purpose !== "sample" || inquiry.sample_maker_bps == null || inquiry.sample_jyt_bps == null || inquiry.sample_pattern_fee == null) return null
  return { maker_bps: Number(inquiry.sample_maker_bps), jyt_bps: Number(inquiry.sample_jyt_bps), pattern_fee: Number(inquiry.sample_pattern_fee) }
}

/**
 * One half of the 20% on a sample's fabric, and the ONLY place it is worked
 * out for the maker: on the metres BILLED, also when the smallest amount is
 * more than the sample uses (founder, 2026-12-31). JYT's half is the fee on
 * the same fabric line, so the two are always equal. One figure per line,
 * each to the paisa, as the fee is.
 */
export const fabricShare = (billed: number | number[], bps: number): number =>
  r2([billed].flat().reduce((sum, cost) => sum + shareOf(cost, bps), 0))

export type SampleJobPrice = {
  making_amount: number
  maker_extra_amount: number
  pattern_amount: number
  /** All the maker gets: the three above. */
  maker_amount: number
  /** JYT's half on the maker's price. Its half on the fabric is on the fabric line. */
  jyt_fee_amount: number
  jyt_fee_gst_amount: number
  /** Payments are in whole rupees; never more than half a rupee either way. */
  rounding: number
  /** What the job puts on the producer's bill. */
  amount: number
}

export function priceSampleJob(input: {
  rule: SamplePriceRule
  making: number
  /** The cost of the sample's fabric as it is billed, before any fee or tax: one figure per line. */
  fabric_used: number | number[]
  pattern: number
  gst_bps: number
}): SampleJobPrice {
  const making_amount = r2(input.making)
  const maker_extra_amount = r2(fabricShare(input.fabric_used, input.rule.maker_bps) + shareOf(making_amount, input.rule.maker_bps))
  const pattern_amount = r2(input.pattern)
  const maker_amount = r2(making_amount + maker_extra_amount + pattern_amount)
  const jyt_fee_amount = shareOf(making_amount, input.rule.jyt_bps)
  const jyt_fee_gst_amount = shareOf(jyt_fee_amount, input.gst_bps)
  const exact = r2(maker_amount + jyt_fee_amount + jyt_fee_gst_amount)
  const amount = Math.round(exact)
  return {
    making_amount,
    maker_extra_amount,
    pattern_amount,
    maker_amount,
    jyt_fee_amount,
    jyt_fee_gst_amount,
    rounding: r2(amount - exact),
    amount,
  }
}

/**
 * The pattern cost on this answer. The maker's (or our staff's) own figure
 * wins; left alone it is the usual one, once per design and maker.
 *
 * `made_at`: when this maker was last paid for a pattern of this design. A
 * figure given BEFORE that was not asking for another one.
 */
export function patternCost(input: {
  rule: SamplePriceRule
  given: number | string | null | undefined
  given_at?: Date | string | null
  made_at?: Date | string | null
}): number {
  const made = input.made_at ? new Date(input.made_at).getTime() : null
  if (input.given == null) return made === null ? input.rule.pattern_fee : 0
  if (made !== null && !(input.given_at && new Date(input.given_at).getTime() > made)) return 0
  return Number(input.given)
}

/** Why the maker cannot ask this for the pattern, or null. Staff may set more. */
export function patternRefusal(rule: SamplePriceRule, wanted: number, setByStaff?: number | null): string | null {
  const most = Math.max(rule.pattern_fee, Number(setByStaff ?? 0))
  return wanted > most ? `The pattern can cost at most ${most}. Ask JYT if yours costs more.` : null
}

export type SampleJob = {
  amount?: unknown
  maker_amount?: unknown
  pattern_amount?: unknown
  pattern_kept_at?: Date | string | null
}

/** Priced by the sample rule. Every other job has none of these amounts. */
export const isSamplePriced = (job: SampleJob | null | undefined): boolean => job?.maker_amount != null

/** The one-time pattern on a job, 0 on every other job. */
export const jobPattern = (job: SampleJob | null | undefined): number => (isSamplePriced(job) ? Number(job!.pattern_amount ?? 0) : 0)

/** The parts of a sample's price as they were agreed, or null. The maker's own fabric is a line of its own (`ownFabricView`). */
export function samplePriceOnJob(job: any): SampleJobPrice | null {
  if (!isSamplePriced(job)) return null
  const n = (v: unknown) => Number(v ?? 0)
  const own = ownFabricOnJob(job)
  const amount = r2(Number(job.amount) - (own?.amount ?? 0))
  const maker_amount = r2(n(job.maker_amount) - (own?.maker ?? 0))
  const exact = r2(maker_amount + n(job.jyt_fee_amount) + n(job.jyt_fee_gst_amount))
  return {
    making_amount: r2(maker_amount - n(job.maker_extra_amount) - n(job.pattern_amount)),
    maker_extra_amount: n(job.maker_extra_amount),
    pattern_amount: n(job.pattern_amount),
    maker_amount,
    jyt_fee_amount: n(job.jyt_fee_amount),
    jyt_fee_gst_amount: n(job.jyt_fee_gst_amount),
    rounding: r2(amount - exact),
    amount,
  }
}

/** What the pieces of a job cost its producer: all of it but the pattern. */
export const jobPiecesAmount = (job: SampleJob): number => r2(Number(job.amount) - jobPattern(job))
