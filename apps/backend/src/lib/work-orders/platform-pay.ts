import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { normalizeTechnique } from "../../modules/partner_capability/lib/techniques"
import { isProvenanceRun } from "../../workflows/consumption-logs/lib/reconcile-production-consumption"
import { isPartnerSelfServeRun } from "../../workflows/production-runs/lib/run-payable"
import { resolveApprovalCurrency } from "../../workflows/production-runs/approval-pricing"

/**
 * What jobs like this one really paid, across makers.
 *
 * 🔴 PRIVACY. A maker reads this about OTHER makers' pay, so only a rounded
 * range ever leaves this file, never a job, a maker, a design or a count, and
 * only when at least `MIN_OTHER_MAKERS` makers besides the one asking stand
 * behind it. Every one of these is part of that promise:
 *   - each maker counts once (their middle price), so a busy one is not visible;
 *   - quantities are compared in fixed bands: asking for 6 and then for 7
 *     pieces gives the same answer, not a second equation;
 *   - every maker asking gets the same range, so two cannot compare notes;
 *   - the figures move once a month, so one newly finished job does not show.
 *
 * Built from amounts on approved or paid payouts, never from quotes, rate cards
 * or a design's cost (which holds material, the buyer's price and our margin).
 */

export const MIN_OTHER_MAKERS = 3
const MIN_JOBS = 5
/** A maker this many times away from the middle one is an odd job, not a price. */
const ODD_FACTOR = 2
/** A range wider than this says nothing useful. */
const MAX_WIDTH = 1.5
const BANDS = [1, 5, 20, 100]

export type PaidJob = {
  run_id: string
  maker: string
  /** What was finally paid per piece. */
  unit: number
  quantity: number
  sample: boolean
  technique: string | null
  product_type: string
  currency: string
  completed_at: number
}

type RunLike = {
  id: string
  status?: string | null
  run_type?: string | null
  role?: string | null
  quantity?: number | null
  design_id?: string | null
  partner_id?: string | null
  sub_partner_id?: string | null
  cost_currency?: string | null
  profit_share_percent?: number | null
  completed_at?: Date | string | null
  metadata?: Record<string, any> | null
}
type DesignLike = { id: string; product_type?: string | null; cost_currency?: string | null }

const time = (v: unknown) => (v ? new Date(v as any).getTime() || 0 : 0)

/** "Sampling" says what the job is for, not what is done. */
export const techniqueOf = (r: { role?: string | null }) =>
  /sampl/i.test(r.role ?? "") ? null : normalizeTechnique(r.role)

export const isSampleJob = (r: { role?: string | null; run_type?: string | null }) =>
  r.run_type === "sample" || /sampl/i.test(r.role ?? "")

const bandOf = (quantity: number) => {
  const i = BANDS.findIndex((max) => quantity <= max)
  return i < 0 ? BANDS.length : i
}

/** PURE: the value `p` of the way through a sorted list, between two neighbours when it falls there. */
const at = (sorted: number[], p: number) => {
  const x = (sorted.length - 1) * p
  const low = Math.floor(x)
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (x - low)
}

/** 1, 2 or 5 times a power of ten, about a tenth of the price: ₹200 moves in 20s. */
const stepFor = (price: number) => {
  const rough = price / 10
  const power = 10 ** Math.floor(Math.log10(rough))
  return power * (rough / power >= 5 ? 5 : rough / power >= 2 ? 2 : 1)
}
const tidy = (n: number) => Math.round(n * 100) / 100

/**
 * PURE: the rounded per-piece range jobs like `job` paid, or null when too few
 * makers stand behind it or they do not agree.
 */
export function platformRange(input: {
  job: Pick<PaidJob, "sample" | "technique" | "product_type" | "currency" | "quantity"> & { run_id: string; maker: string }
  paid: PaidJob[]
  now: Date
}): { low: number; high: number } | null {
  const { job, now } = input
  const until = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  const from = Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1)
  const like = input.paid.filter(
    (p) =>
      p.run_id !== job.run_id &&
      p.unit > 0 &&
      p.product_type === job.product_type &&
      p.technique === job.technique &&
      p.sample === job.sample &&
      p.currency === job.currency &&
      bandOf(p.quantity) === bandOf(job.quantity) &&
      p.completed_at >= from &&
      p.completed_at < until
  )
  const byMaker = new Map<string, number[]>()
  for (const p of like) byMaker.set(p.maker, [...(byMaker.get(p.maker) ?? []), p.unit])
  const makers = [...byMaker].map(([maker, units]) => ({
    maker,
    jobs: units.length,
    unit: at(units.sort((a, b) => a - b), 0.5),
  }))
  if (!makers.length) return null
  const middle = at(makers.map((m) => m.unit).sort((a, b) => a - b), 0.5)
  const usual = makers.filter((m) => m.unit <= middle * ODD_FACTOR && m.unit >= middle / ODD_FACTOR)

  if (usual.filter((m) => m.maker !== job.maker).length < MIN_OTHER_MAKERS) return null
  if (usual.reduce((s, m) => s + m.jobs, 0) < MIN_JOBS) return null

  const units = usual.map((m) => m.unit).sort((a, b) => a - b)
  const step = stepFor(at(units, 0.5))
  const low = tidy(Math.floor(at(units, 0.25) / step) * step)
  const high = tidy(Math.max(Math.ceil(at(units, 0.75) / step) * step, low + step))
  return low > 0 && high <= low * MAX_WIDTH ? { low, high } : null
}

/** PURE: the jobs whose final pay is known and comparable. */
export function paidJobsFrom(input: {
  /** Payout lines with their `submission`. */
  items: any[]
  runs: RunLike[]
  designs: Map<string, DesignLike>
  /** Runs that only group other runs. */
  rollups: Set<string>
  /** Makers kept for testing. */
  testMakers: Set<string>
  /** Runs with a quality failure that was the maker's fault: their pay was argued about. */
  disputed: Set<string>
  /** Payouts approved at another figure than their lines add up to. */
  overridden: Set<string>
}): PaidJob[] {
  const runs = new Map(input.runs.map((r) => [r.id, r]))
  const paid = new Map<string, { amount: number; quantity: number; currency: string; ok: boolean }>()
  for (const item of input.items) {
    const sub = item?.submission
    if (!sub || !["Approved", "Paid"].includes(String(sub.status))) continue
    const ids: string[] = Array.isArray(item.production_run_ids) ? item.production_run_ids : []
    const breakdown = item.cost_breakdown ?? {}
    const currency = String(sub.currency || "inr").toLowerCase()
    for (const id of ids) {
      const before = paid.get(id)
      paid.set(id, {
        // Part of the pay may be held back for a while: it is still what the job paid.
        amount: (before?.amount ?? 0) + Number(breakdown.retention?.full_amount ?? item.amount),
        quantity: (before?.quantity ?? 0) + Number(item.quantity),
        currency,
        // One figure over several runs, a converted or an overruled one is nobody's price.
        ok:
          (before?.ok ?? true) &&
          ids.length === 1 &&
          !breakdown.fx &&
          !input.overridden.has(String(sub.id)) &&
          (!before || before.currency === currency),
      })
    }
  }

  const out: PaidJob[] = []
  for (const [id, p] of paid) {
    const run = runs.get(id)
    const design = run?.design_id ? input.designs.get(run.design_id) : undefined
    if (!p.ok || !run || !run.partner_id || !design?.product_type || run.status !== "completed") continue
    if (run.sub_partner_id || Number(run.profit_share_percent) > 0) continue
    if (isPartnerSelfServeRun(run as any) || isProvenanceRun(run as any)) continue
    if (input.rollups.has(id) || input.testMakers.has(run.partner_id) || input.disputed.has(id)) continue
    const own = resolveApprovalCurrency({ runCurrency: run.cost_currency, designCurrency: design.cost_currency })
    if (own !== p.currency || !(p.amount > 0) || !(p.quantity > 0) || !time(run.completed_at)) continue
    out.push({
      run_id: id,
      maker: run.partner_id,
      unit: p.amount / p.quantity,
      quantity: Number(run.quantity) > 0 ? Number(run.quantity) : p.quantity,
      sample: isSampleJob(run),
      technique: techniqueOf(run),
      product_type: design.product_type,
      currency: p.currency,
      completed_at: time(run.completed_at),
    })
  }
  return out
}

/** Reads what jobs for these kinds of product paid in the last year or so. */
export async function loadPaidJobs(container: any, productTypes: string[], now = new Date()): Promise<PaidJob[]> {
  const types = [...new Set(productTypes.filter(Boolean))]
  if (!types.length) return []
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const read = async (entity: string, fields: string[], filters: any): Promise<any[]> =>
    (await query.graph({ entity, fields, filters })).data ?? []

  const designs = await read("design", ["id", "product_type", "cost_currency"], { product_type: types })
  if (!designs.length) return []
  const since = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1))
  const runs = await read(
    "production_runs",
    ["id", "status", "run_type", "role", "quantity", "design_id", "partner_id", "sub_partner_id", "cost_currency", "profit_share_percent", "completed_at", "metadata"],
    { design_id: designs.map((d) => d.id), status: "completed", completed_at: { $gte: since } }
  )
  const makers = [...new Set(runs.map((r) => r.partner_id).filter(Boolean))]
  // Too few makers to ever show anything: stop before reading anybody's pay.
  if (makers.length < MIN_OTHER_MAKERS) return []

  const runIds = runs.map((r) => r.id)
  const items: any[] = await (container.resolve("payment_submissions") as any).listPaymentSubmissionItems(
    {
      submission: { status: ["Approved", "Paid"] },
      // A run line names no design.
      $or: [{ design_id: [...new Set(runs.map((r) => r.design_id))] }, { source_type: "run" }],
    },
    { relations: ["submission"] }
  )
  const submissionIds = [...new Set(items.map((i) => String(i.submission?.id ?? "")).filter(Boolean))]
  const [children, partners, failures, reconciled] = await Promise.all([
    read("production_runs", ["id", "parent_run_id"], { parent_run_id: runIds }),
    read("partner", ["id", "metadata"], { id: makers }),
    (container.resolve("production_runs") as any).listRunQualityFailures({ production_run_id: runIds, fault: "maker" }),
    submissionIds.length
      ? (container.resolve("payment_reports") as any).listPaymentReconciliations({
          reference_type: "payment_submission",
          reference_id: submissionIds,
        })
      : [],
  ])
  return paidJobsFrom({
    items,
    runs,
    designs: new Map(designs.map((d) => [d.id, d])),
    rollups: new Set(children.map((c) => c.parent_run_id)),
    testMakers: new Set(partners.filter((p) => String(p.metadata?.is_test).toLowerCase() === "true").map((p) => p.id)),
    disputed: new Set((failures as any[]).filter((f) => f.status !== "waived").map((f) => f.production_run_id)),
    overridden: new Set(
      (reconciled as any[])
        .filter((r) => r.actual_amount != null && Math.abs(Number(r.actual_amount) - Number(r.expected_amount)) > 0.01)
        .map((r) => String(r.reference_id))
    ),
  })
}
