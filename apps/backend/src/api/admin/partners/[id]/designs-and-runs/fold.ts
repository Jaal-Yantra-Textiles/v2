/**
 * One partner's designs and production runs, grouped by design, with the
 * quantities that answer "what is X making for us" (#2775 follow-up,
 * founder 2026-12-05: "so that I don't have to ask you").
 *
 * Pure. The route reads the partner's runs, the designs they are linked to and
 * those designs' names; this folds them.
 *
 * Rules:
 *  - A cancelled run is listed (state matters) but counts toward no total.
 *  - `ordered` = run quantity; `made` = produced_quantity of COMPLETED runs.
 *  - `finished_not_completed` = work done (finished_at set) but not completed —
 *    the state the founder parks runs in so the partner enters the price.
 *  - A design linked to the partner with no run still appears (runs: 0).
 *  - Designs sort by their latest run (or the link/design date), newest first.
 */

export type RunLike = {
  id: string
  design_id?: string | null
  status?: string | null
  run_type?: string | null
  role?: string | null
  quantity?: number | string | null
  produced_quantity?: number | string | null
  rejected_quantity?: number | string | null
  partner_cost_estimate?: number | string | null
  cost_type?: string | null
  planned_output?: Array<{ size_label?: string; color?: string; quantity: number }> | null
  produced_output?: Array<{ size_label?: string; color?: string; quantity: number }> | null
  created_at?: string | Date | null
  started_at?: string | Date | null
  finished_at?: string | Date | null
  completed_at?: string | Date | null
  cancelled_at?: string | Date | null
  parent_run_id?: string | null
}

export type DesignLike = {
  id: string
  name?: string | null
  status?: string | null
  thumbnail_url?: string | null
  product_type?: string | null
  created_at?: string | Date | null
}

export type DesignLinkLike = { design_id: string; stage_role?: string | null; role?: string | null }

export type RunState =
  | "cancelled"
  | "completed"
  | "finished_not_completed"
  | "in_progress"
  | "sent"
  | "not_sent"

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const iso = (v: unknown): string | null => {
  if (!v) return null
  const d = new Date(v as any)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export const runState = (r: RunLike): RunState => {
  const s = String(r.status || "")
  if (s === "cancelled") return "cancelled"
  if (s === "completed") return "completed"
  if (r.finished_at) return "finished_not_completed"
  if (s === "in_progress") return "in_progress"
  if (s === "sent_to_partner") return "sent"
  return "not_sent"
}

const OPEN: RunState[] = ["finished_not_completed", "in_progress", "sent", "not_sent"]

export const foldPartnerDesignsAndRuns = (input: {
  runs: RunLike[]
  designs: DesignLike[]
  links: DesignLinkLike[]
}) => {
  const designById = new Map(input.designs.map((d) => [d.id, d]))
  const linkById = new Map(input.links.map((l) => [l.design_id, l]))

  const byDesign = new Map<string, RunLike[]>()
  for (const r of input.runs) {
    const key = r.design_id || "__none__"
    const list = byDesign.get(key) ?? []
    list.push(r)
    byDesign.set(key, list)
  }
  for (const l of input.links) if (!byDesign.has(l.design_id)) byDesign.set(l.design_id, [])

  const groups = [...byDesign.entries()].map(([key, runs]) => {
    const design = key === "__none__" ? null : designById.get(key) ?? null
    const link = key === "__none__" ? null : linkById.get(key) ?? null
    const rows = [...runs]
      .sort((a, b) => String(iso(b.created_at) || "").localeCompare(String(iso(a.created_at) || "")))
      .map((r) => {
        const state = runState(r)
        return {
          id: r.id,
          state,
          status: r.status ?? null,
          run_type: r.run_type ?? null,
          role: r.role ?? null,
          quantity: num(r.quantity),
          produced_quantity: r.produced_quantity == null ? null : num(r.produced_quantity),
          rejected_quantity: r.rejected_quantity == null ? null : num(r.rejected_quantity),
          price: r.partner_cost_estimate == null ? null : num(r.partner_cost_estimate),
          price_basis: r.cost_type ?? null,
          output: (r.produced_output?.length ? r.produced_output : r.planned_output) ?? null,
          created_at: iso(r.created_at),
          started_at: iso(r.started_at),
          finished_at: iso(r.finished_at),
          completed_at: iso(r.completed_at),
        }
      })
    const live = rows.filter((r) => r.state !== "cancelled")
    const totals = {
      runs: live.length,
      ordered: live.reduce((t, r) => t + r.quantity, 0),
      made: live
        .filter((r) => r.state === "completed")
        .reduce((t, r) => t + (r.produced_quantity ?? r.quantity), 0),
      open_runs: live.filter((r) => OPEN.includes(r.state)).length,
      open_pieces: live.filter((r) => OPEN.includes(r.state)).reduce((t, r) => t + r.quantity, 0),
      finished_not_completed: live.filter((r) => r.state === "finished_not_completed").length,
      no_price: live.filter((r) => r.price == null).length,
    }
    const latest =
      rows[0]?.created_at || iso(design?.created_at) || null
    return {
      design_id: key === "__none__" ? null : key,
      name: design?.name ?? (key === "__none__" ? "Runs with no design" : null),
      status: design?.status ?? null,
      product_type: design?.product_type ?? null,
      thumbnail_url: design?.thumbnail_url ?? null,
      linked: !!link,
      stage_role: link?.stage_role ?? null,
      latest_at: latest,
      totals,
      runs: rows,
    }
  })

  groups.sort((a, b) => String(b.latest_at || "").localeCompare(String(a.latest_at || "")))

  const sum = (k: keyof (typeof groups)[number]["totals"]) =>
    groups.reduce((t, g) => t + g.totals[k], 0)

  return {
    designs: groups,
    totals: {
      designs: groups.filter((g) => g.design_id).length,
      designs_with_runs: groups.filter((g) => g.design_id && g.totals.runs > 0).length,
      runs: sum("runs"),
      ordered: sum("ordered"),
      made: sum("made"),
      open_runs: sum("open_runs"),
      open_pieces: sum("open_pieces"),
      finished_not_completed: sum("finished_not_completed"),
      no_price: sum("no_price"),
    },
  }
}
