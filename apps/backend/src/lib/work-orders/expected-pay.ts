import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { estimateTotal, pickRate, type RateLike } from "../../modules/design_inquiry/lib/estimate"
import { MAKERS_OWN } from "../../modules/partner_capability/lib/rate-kind"
import { isProvenanceRun } from "../../workflows/consumption-logs/lib/reconcile-production-consumption"
import { resolveApprovalCurrency } from "../../workflows/production-runs/approval-pricing"
import {
  isPartnerSelfServeRun,
  runPayableAmount,
  runUnitCost,
} from "../../workflows/production-runs/lib/run-payable"
import { pickRatesForProduct, productOfSamples } from "../rates-for-product"
import { runIdsOf } from "./own-currency"
import { isSampleJob, loadPaidJobs, platformRange, techniqueOf, type PaidJob } from "./platform-pay"

/**
 * What a maker can expect to be paid for a design job that is still open.
 *
 * A job's price is often agreed only at the end. Until then this answers from
 * the maker's own evidence, then from what jobs like it paid, or answers nothing.
 *
 * 🔴 For reading only. It must never fill a price field, a payout, a claim or
 * an approval: nobody has agreed to it.
 *
 * 🔴 Everything read is scoped to the partner asking: their runs, their rates.
 * The one exception is the range in `platform-pay`, which has its own privacy
 * rules. A design's `estimated_cost` is deliberately not read. It holds material and
 * our margin, and may be another maker's price.
 *
 * Order of evidence, checked against 62 priced production jobs (2026-12-29):
 * the maker's last price for this design was within 23% (5 of 5), three
 * agreeing jobs of the same kind were exact (2 of 2), while a technique-wide
 * rate missed often. So the rate card comes last, and only as "up to".
 */

const YEAR_MS = 365 * 24 * 60 * 60 * 1000
const MIN_SIMILAR_JOBS = 3
/** Past prices further apart than this do not predict the next one. */
const MAX_SPREAD = 1.5
const OPEN = new Set(["approved", "sent_to_partner", "in_progress"])

export type ExpectedPay = {
  /** `agreed` = the price on the job. `estimate` = nobody has agreed to it. */
  kind: "agreed" | "estimate"
  amount: number
  /** Set when the evidence is a range; `amount` is then its low end. */
  amount_max: number | null
  /** `amount` is the most it could be, not what to expect: show "Up to ₹4,000". */
  amount_is_max: boolean
  currency_code: string
  basis: "agreed_price" | "same_design" | "similar_jobs" | "platform_jobs" | "own_rate" | "mixed"
  /** One plain English line saying where the figure comes from. */
  basis_text: string
  /** The price per piece behind it, when there is one. */
  unit_amount: number | null
  /** With a range, its high end per piece. */
  unit_amount_max: number | null
  quantity: number | null
  /** How many of the maker's OWN past jobs it rests on. Never other makers'. */
  jobs: number | null
}

export type PayRun = {
  id: string
  status?: string | null
  run_type?: string | null
  role?: string | null
  quantity?: number | null
  design_id?: string | null
  partner_id?: string | null
  sub_partner_id?: string | null
  partner_cost_estimate?: number | null
  cost_type?: "per_unit" | "total" | null
  cost_currency?: string | null
  profit_share_percent?: number | null
  completed_at?: Date | string | null
  metadata?: Record<string, any> | null
}

export type PayDesign = {
  id: string
  product_type?: string | null
  cost_currency?: string | null
  revised_from_id?: string | null
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const time = (v: unknown) => (v ? new Date(v as any).getTime() || 0 : 0)
const runType = (r: PayRun) => r.run_type ?? "production"

const money = (amount: number, currency: string) => {
  try {
    return new Intl.NumberFormat(currency === "inr" ? "en-IN" : "en", {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    }).format(amount)
  } catch {
    return `${amount} ${currency.toUpperCase()}`
  }
}
const pieces = (n: number) => `${n} ${n === 1 ? "piece" : "pieces"}`

const currencyOf = (r: PayRun, designs: Map<string, PayDesign>) =>
  resolveApprovalCurrency({
    runCurrency: r.cost_currency,
    designCurrency: r.design_id ? designs.get(r.design_id)?.cost_currency : null,
  }).toLowerCase()

/** PURE: an open job this partner is paid for by the piece or the job. */
export const isPaidJob = (run: PayRun, partnerId: string, rollups: Set<string>): run is PayRun & { design_id: string } =>
  !!run.design_id &&
  run.partner_id === partnerId &&
  !run.sub_partner_id &&
  OPEN.has(String(run.status)) &&
  // Not their own production, a group of other runs, or a share of sales.
  !rollups.has(run.id) &&
  !isPartnerSelfServeRun(run) &&
  !isProvenanceRun(run as any) &&
  !(Number(run.profit_share_percent) > 0)

/** PURE: what this partner can expect for this job, or null when we cannot say. */
export function expectedPayForRun(input: {
  run: PayRun
  partnerId: string
  /** The partner's completed runs. Anyone else's are ignored. */
  history: PayRun[]
  /** The partner's own rate card. */
  rates: Array<RateLike & { partner_id?: string | null; sample_id?: string | null }>
  /** The product each rate's sample shows; a shirt is not priced by a jacket's rate. */
  rate_products?: Map<string, string | null>
  /** What finished jobs paid, across makers. Only a rounded range leaves this function. */
  paid?: PaidJob[]
  designs: Map<string, PayDesign>
  /** Runs that only group other runs: the money is on their parts. */
  rollups: Set<string>
  now: Date
}): ExpectedPay | null {
  const { run, partnerId, designs, rollups, now } = input
  if (!isPaidJob(run, partnerId, rollups)) return null

  const currency_code = currencyOf(run, designs)
  const quantity = Number(run.quantity) > 0 ? Number(run.quantity) : null

  const agreed = runPayableAmount(run)
  if (agreed > 0) {
    const perPiece = run.cost_type === "per_unit"
    return {
      kind: "agreed",
      amount: agreed,
      amount_max: null,
      amount_is_max: false,
      currency_code,
      basis: "agreed_price",
      basis_text:
        perPiece && quantity
          ? `Agreed: ${money(runUnitCost(run), currency_code)} a piece × ${pieces(quantity)}`
          : "The agreed price for the job",
      unit_amount: perPiece ? runUnitCost(run) : null,
      unit_amount_max: null,
      quantity,
      jobs: null,
    }
  }
  if (!quantity) return null

  const estimate = (
    basis: ExpectedPay["basis"],
    unit: number,
    basis_text: string,
    jobs: number | null
  ): ExpectedPay => ({
    kind: "estimate",
    amount: round2(unit * quantity),
    amount_max: null,
    amount_is_max: false,
    currency_code,
    basis,
    basis_text,
    unit_amount: unit,
    unit_amount_max: null,
    quantity,
    jobs,
  })

  const technique = techniqueOf(run)
  const fresh = (at: unknown) => time(at) > 0 && now.getTime() - time(at) <= YEAR_MS
  const past = input.history
    .filter(
      (h) =>
        h.id !== run.id &&
        h.partner_id === partnerId &&
        !h.sub_partner_id &&
        h.status === "completed" &&
        runType(h) === runType(run) &&
        fresh(h.completed_at) &&
        !rollups.has(h.id) &&
        !isPartnerSelfServeRun(h) &&
        !isProvenanceRun(h as any) &&
        runUnitCost(h) > 0 &&
        currencyOf(h, designs) === currency_code
    )
    .sort((a, b) => time(b.completed_at) - time(a.completed_at))

  const design = designs.get(run.design_id)
  const same = past.filter((h) => {
    if (h.design_id !== run.design_id && h.design_id !== design?.revised_from_id) return false
    const did = techniqueOf(h)
    return !technique || !did || technique === did
  })
  if (same.length) {
    const unit = runUnitCost(same[0])
    return estimate(
      "same_design",
      unit,
      `Your last price for this design: ${money(unit, currency_code)} a piece × ${pieces(quantity)}`,
      1
    )
  }

  const kind = design?.product_type
  const similar = kind
    ? past
        .filter((h) => designs.get(h.design_id ?? "")?.product_type === kind && techniqueOf(h) === technique)
        .map(runUnitCost)
        .sort((a, b) => a - b)
    : []
  if (similar.length >= MIN_SIMILAR_JOBS && similar[similar.length - 1] <= similar[0] * MAX_SPREAD) {
    // The lower middle one: a price they really had, never an average.
    const unit = similar[Math.floor((similar.length - 1) / 2)]
    return estimate(
      "similar_jobs",
      unit,
      `From your last ${similar.length} jobs like this: about ${money(unit, currency_code)} a piece × ${pieces(quantity)}`,
      similar.length
    )
  }

  const range = kind
    ? platformRange({
        job: { run_id: run.id, maker: partnerId, sample: isSampleJob(run), technique, product_type: kind, currency: currency_code, quantity },
        paid: input.paid ?? [],
        now,
      })
    : null
  if (range) {
    return {
      kind: "estimate",
      amount: round2(range.low * quantity),
      amount_max: round2(range.high * quantity),
      amount_is_max: false,
      currency_code,
      basis: "platform_jobs",
      basis_text: `Jobs like this usually paid ${money(range.low, currency_code)} to ${money(range.high, currency_code)} a piece`,
      unit_amount: range.low,
      unit_amount_max: range.high,
      quantity,
      jobs: null,
    }
  }

  if (!technique || isSampleJob(run)) return null
  const rate = pickRate(
    (kind ? pickRatesForProduct(input.rates, kind, input.rate_products ?? new Map()) : input.rates).filter(
      (r) =>
        r.partner_id === partnerId &&
        r.unit === "piece" &&
        String(r.currency_code || "inr").toLowerCase() === currency_code &&
        Number(r.price_low) > 0 &&
        fresh(r.observed_at) &&
        (r.min_qty == null || quantity >= r.min_qty) &&
        (r.max_qty == null || quantity <= r.max_qty)
    ),
    { technique, quantity }
  )
  if (!rate) return null
  const low = Number(rate.price_low)
  const top = Math.max(low, Number(rate.price_high) || 0)
  const setup = Number(rate.setup_fee) || 0
  return {
    kind: "estimate",
    amount: estimateTotal(top, quantity, setup),
    amount_max: null,
    amount_is_max: true,
    currency_code,
    basis: "own_rate",
    basis_text:
      `From your own rate: up to ${money(top, currency_code)} a piece × ${pieces(quantity)}` +
      (setup > 0 ? ` + ${money(setup, currency_code)} set-up` : ""),
    unit_amount: top,
    unit_amount_max: null,
    quantity,
    jobs: null,
  }
}

/** PURE: one figure for an order of several jobs. Any job without one, or two currencies, means none. */
export function sumExpectedPay(parts: Array<ExpectedPay | null | undefined>): ExpectedPay | null {
  const all = parts.filter((p): p is ExpectedPay => !!p)
  if (!all.length || all.length !== parts.length) return null
  if (all.length === 1) return all[0]
  if (new Set(all.map((p) => p.currency_code)).size > 1) return null
  const estimated = all.some((p) => p.kind === "estimate")
  const amount = round2(all.reduce((s, p) => s + p.amount, 0))
  const max = round2(all.reduce((s, p) => s + (p.amount_max ?? p.amount), 0))
  // One job known only as "up to" makes the whole order "up to".
  const isMax = all.some((p) => p.amount_is_max)
  return {
    kind: estimated ? "estimate" : "agreed",
    amount: isMax ? max : amount,
    amount_max: !isMax && max > amount ? max : null,
    amount_is_max: isMax,
    currency_code: all[0].currency_code,
    basis: estimated ? "mixed" : "agreed_price",
    basis_text: estimated
      ? `Added up from ${all.length} jobs. Open a job to see where its figure comes from.`
      : `The agreed prices of ${all.length} jobs`,
    unit_amount: null,
    unit_amount_max: null,
    quantity: null,
    jobs: null,
  }
}

const RUN_FIELDS = [
  "id",
  "status",
  "run_type",
  "role",
  "quantity",
  "design_id",
  "partner_id",
  "sub_partner_id",
  "partner_cost_estimate",
  "fixed_pay",
  "cost_type",
  "cost_currency",
  "profit_share_percent",
  "completed_at",
  "metadata",
]

/**
 * Expected pay by run id, for runs of this one partner. `null` = this partner's
 * job, but no figure; absent = cancelled or not theirs. Never fails the page.
 */
export async function loadExpectedPay(
  container: any,
  partnerId: string | null | undefined,
  runIds: string[],
  /** Filled with the paid jobs that have no figure yet: "Price not set yet". */
  unset: Set<string> = new Set()
): Promise<Map<string, ExpectedPay | null>> {
  const out = new Map<string, ExpectedPay | null>()
  const ids = [...new Set(runIds.filter(Boolean))]
  if (!partnerId || !ids.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const read = async (entity: string, fields: string[], filters: any, pagination?: any) =>
    ((await query.graph({ entity, fields, filters, ...(pagination ? { pagination } : {}) })).data ?? []) as any[]

  try {
    const mine = await read("production_runs", RUN_FIELDS, { id: ids, partner_id: partnerId })
    const runs: any[] = []
    for (const r of mine) {
      if (OPEN.has(String(r.status))) runs.push(r)
      else if (r.status !== "cancelled") out.set(r.id, null)
    }
    if (!runs.length) return out
    const unpriced = runs.some((r) => !(runPayableAmount(r) > 0))
    const [history, rates] = unpriced
      ? await Promise.all([
          read(
            "production_runs",
            RUN_FIELDS,
            { partner_id: partnerId, status: "completed" },
            { skip: 0, take: 300, order: { completed_at: "DESC" } }
          ),
          (container.resolve("partner_capability") as any)
            .listPartnerCapabilityRates({ partner_id: partnerId, ...MAKERS_OWN })
            .catch(() => []),
        ])
      : [[], []]
    const rate_products = await productOfSamples(container, rates).catch(() => new Map<string, string | null>())
    const known = [...runs, ...history]
    const [designRows, children] = await Promise.all([
      read("design", ["id", "product_type", "cost_currency", "revised_from_id"], {
        id: [...new Set(known.map((r) => r.design_id).filter(Boolean))],
      }),
      read("production_runs", ["id", "parent_run_id"], { parent_run_id: known.map((r) => r.id) }),
    ])
    const designs = new Map<string, PayDesign>(designRows.map((d) => [d.id, d]))
    const rollups = new Set<string>(children.map((c) => c.parent_run_id))
    const now = new Date()
    const answer = (paid: PaidJob[]) => {
      for (const run of runs) {
        const pay = expectedPayForRun({ run, partnerId, history, rates, rate_products, designs, rollups, paid, now })
        out.set(run.id, pay)
        if (!pay && isPaidJob(run, partnerId, rollups)) unset.add(run.id)
        else unset.delete(run.id)
      }
    }
    answer([])
    // Other makers' pay is read only for a job nothing better answers.
    const unanswered = runs.filter((r) => !out.get(r.id) || out.get(r.id)?.basis === "own_rate")
    const kinds = unanswered.map((r) => designs.get(r.design_id)?.product_type).filter(Boolean) as string[]
    if (kinds.length) answer(await loadPaidJobs(container, kinds, now))
  } catch (e: any) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`[work-orders] could not work out expected pay: ${e?.message}`)
  }
  return out
}

/** Runs with `expected_pay` and `currency_code` (what the job's money is in). */
export async function withRunMoney<T extends Record<string, any>>(
  container: any,
  partnerId: string,
  runs: T[]
): Promise<Array<T & { expected_pay: ExpectedPay | null; price_unset: boolean; currency_code: string }>> {
  const unset = new Set<string>()
  const pay = await loadExpectedPay(container, partnerId, runs.map((r) => r.id), unset)
  const unstated = [...new Set(runs.filter((r) => !r.cost_currency && r.design_id).map((r) => r.design_id))]
  let designs: any[] = []
  if (unstated.length) {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    designs = await query
      .graph({ entity: "design", fields: ["id", "cost_currency"], filters: { id: unstated } })
      .then((r: any) => r.data ?? [])
      .catch(() => [])
  }
  const byId = new Map<string, PayDesign>(designs.map((d) => [d.id, d]))
  return runs.map((r) => ({
    ...r,
    expected_pay: pay.get(r.id) ?? null,
    price_unset: unset.has(r.id),
    currency_code: currencyOf(r as any, byId),
  }))
}

/** Design work orders with `expected_pay`; every other row comes back as it was. */
export async function withOrderPay<T extends Record<string, any>>(
  container: any,
  partnerId: string | null | undefined,
  rows: T[]
): Promise<T[]> {
  const runsOf = new Map(rows.filter((r) => r.order_kind === "design").map((r) => [r.id, runIdsOf(r)]))
  const unset = new Set<string>()
  const pay = await loadExpectedPay(container, partnerId, [...runsOf.values()].flat(), unset)
  return rows.map((r) => {
    const ids = runsOf.get(r.id)
    if (!ids) return r
    const expected_pay = sumExpectedPay(ids.filter((id) => pay.has(id)).map((id) => pay.get(id)))
    return { ...r, expected_pay, price_unset: !expected_pay && ids.some((id) => unset.has(id)) }
  })
}
