/**
 * A payout that carries maker estimate jobs may never ask more than the maker
 * is owed for them (after JYT's share and any partial credit). The cap used
 * to apply only when the payout carried exactly ONE estimate run, so a payout
 * with two jobs (or a job plus other work) was approved at whatever it asked.
 *
 * PURE. `owed` is keyed by estimate run id. Returns why the payout is refused,
 * or null.
 */
export type CapItem = { amount: number | string | null | undefined; production_run_ids?: string[] | null }

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const r2 = (v: number) => Math.round(v * 100) / 100

export function estimatePayoutOverCap(input: {
  items: CapItem[]
  owed: Map<string, number>
  total_amount?: number | string | null
  amount_override?: number | null
}): { run_id: string | null; asked: number; owed: number } | null {
  const runsOf = (i: CapItem) => (Array.isArray(i.production_run_ids) ? i.production_run_ids : []).filter(Boolean)
  const touchesEstimate = (i: CapItem) => runsOf(i).some((id) => input.owed.has(id))

  // Per job: lines that are for one estimate run alone (pay-now and held
  // twins together). Only when no override: an override is one figure for
  // the whole payout and cannot be split by job.
  if (input.amount_override == null) {
    const perRun = new Map<string, number>()
    for (const i of input.items) {
      const runs = runsOf(i)
      if (runs.length === 1 && input.owed.has(runs[0])) perRun.set(runs[0], (perRun.get(runs[0]) ?? 0) + n(i.amount))
    }
    for (const [runId, asked] of perRun) {
      const owed = input.owed.get(runId)!
      if (asked > owed + 0.5) return { run_id: runId, asked: r2(asked), owed: r2(owed) }
    }
  }

  // The whole payout: what the jobs are owed, plus every line that is not a job.
  const referenced = new Set<string>()
  for (const i of input.items) for (const id of runsOf(i)) if (input.owed.has(id)) referenced.add(id)
  const owedJobs = Array.from(referenced).reduce((t, id) => t + input.owed.get(id)!, 0)
  const other = input.items.filter((i) => !touchesEstimate(i)).reduce((t, i) => t + n(i.amount), 0)
  const asked = n(input.amount_override ?? input.total_amount ?? input.items.reduce((t, i) => t + n(i.amount), 0))
  if (asked > owedJobs + other + 0.5) return { run_id: null, asked: r2(asked), owed: r2(owedJobs + other) }
  return null
}
