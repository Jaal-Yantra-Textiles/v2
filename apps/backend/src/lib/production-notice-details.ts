/**
 * Extra, factual detail for the customer's "Production started" and
 * "Production complete" emails (founder 2026-12-19: "a little bit more
 * details"). Before this the templates only had the design name.
 *
 * Facts only. Past dates (started on, finished on) are things that happened;
 * we never put a FUTURE date in a template (see seed-email-templates: a date
 * there is a promise made by a template, not by a person). "What happens next"
 * repeats the steps the welcome email already promised.
 *
 * Read when the email is SENT (flushDesignNotices), so a notice queued before
 * this existed still gets the detail. A failed read must never stop the email:
 * the loader returns {} on any error.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"

export type ProductionNoticeKind = "production_started" | "production_completed"

export type ProductionNoticeDetails = {
  order_ref?: string
  item_title?: string
  item_variant?: string
  quantity?: number
  quantity_label?: string
  stage_names?: string[]
  stage_count?: number
  started_on?: string
  completed_on?: string
  next_steps?: string[]
}

/** The earliest valid date in the list, or undefined. */
export function earliest(values: unknown[]): Date | undefined {
  const ts = values
    .filter((v) => v !== null && v !== undefined && v !== "")
    .map((v) => new Date(v as any).getTime())
    .filter((t) => Number.isFinite(t))
  return ts.length ? new Date(Math.min(...ts)) : undefined
}

/** "19 December 2026" — day first, as our customers write it. */
export function formatNoticeDate(value: unknown): string | undefined {
  if (!value) return undefined
  const d = new Date(value as any)
  if (Number.isNaN(d.getTime())) return undefined
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })
}

const titleCase = (s: string) => s.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().replace(/^./, (c) => c.toUpperCase())

const NEXT_STEPS: Record<ProductionNoticeKind, string[]> = {
  production_started: [
    "Our maker is now making your piece.",
    "When it is finished, we check it and email you photos.",
    "You approve it, or tell us what to change, before anything is sent.",
  ],
  production_completed: [
    "We check the finished piece against your design.",
    "We email you photos and a link to approve it, or tell us what to change.",
    "Once you approve, you pay the balance and we send it to you.",
  ],
}

/**
 * PURE. Shape the template fields from what we read. Anything unknown is left
 * out, so a template's {{#if}} simply hides that line.
 */
export function buildProductionNoticeDetails(
  kind: ProductionNoticeKind,
  input: {
    run: {
      quantity?: number | null
      produced_quantity?: number | null
      started_at?: unknown
      accepted_at?: unknown
      dispatch_started_at?: unknown
      dispatch_completed_at?: unknown
      completed_at?: unknown
      created_at?: unknown
    }
    /** Parent run, whose dates count as this job's start too. */
    parent?: { started_at?: unknown; accepted_at?: unknown; dispatch_started_at?: unknown; dispatch_completed_at?: unknown } | null
    order?: { display_id?: number | string | null } | null
    item?: { title?: string | null; product_title?: string | null; variant_title?: string | null } | null
    stages?: Array<{ role?: string | null; status?: string | null }>
  }
): ProductionNoticeDetails {
  const out: ProductionNoticeDetails = { next_steps: NEXT_STEPS[kind] }
  const { run, order, item } = input

  if (order?.display_id !== null && order?.display_id !== undefined && String(order.display_id) !== "") {
    out.order_ref = `#${order.display_id}`
  }
  const title = item?.product_title || item?.title
  if (title) out.item_title = String(title)
  const variant = item?.variant_title
  if (variant && !/^default/i.test(String(variant)) && String(variant) !== title) out.item_variant = String(variant)

  // 0 is a real (if odd) count; only null/undefined means "unknown".
  const qty = kind === "production_completed" ? run.produced_quantity ?? run.quantity : run.quantity
  if (qty !== null && qty !== undefined && Number.isFinite(Number(qty)) && Number(qty) > 0) {
    out.quantity = Number(qty)
    out.quantity_label = Number(qty) === 1 ? "1 piece" : `${Number(qty)} pieces`
  }

  const names = (input.stages || [])
    .filter((s) => String(s.status ?? "") !== "cancelled")
    .map((s) => (s.role ? titleCase(String(s.role)) : ""))
    .filter(Boolean)
  const unique = [...new Set(names)]
  if (unique.length > 1) {
    out.stage_names = unique
    out.stage_count = unique.length
  }

  /**
   * When the making began: the EARLIEST real event (sent to the maker,
   * accepted, started) on this run or its parent. Not `started_at` alone: a run
   * the admin closes in one step gets started_at = completed_at (Sreeni's
   * trouser read "started 19 Dec" though the maker took it on 14 Dec).
   */
  const startedAt = earliest([
    run.dispatch_started_at, run.dispatch_completed_at, run.accepted_at, run.started_at,
    input.parent?.dispatch_started_at, input.parent?.dispatch_completed_at, input.parent?.accepted_at, input.parent?.started_at,
    kind === "production_started" ? run.created_at : undefined,
  ])
  const started = formatNoticeDate(startedAt)
  const done = kind === "production_completed" ? formatNoticeDate(run.completed_at) : undefined
  if (done) out.completed_on = done
  // Same day as the finish says nothing true about the making; leave it out.
  if (started && started !== done) out.started_on = started
  return out
}

/** Reads the run, its order line and its sibling stages. Never throws. */
export async function loadProductionNoticeDetails(
  container: any,
  kind: ProductionNoticeKind,
  runId: string | null | undefined
): Promise<ProductionNoticeDetails> {
  if (!runId) return {}
  try {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const run = await runs.retrieveProductionRun(runId)
    let order: any = null
    let item: any = null
    if (run.order_id) {
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: ["id", "display_id", "items.id", "items.title", "items.product_title", "items.variant_title"],
        filters: { id: run.order_id },
      })
      order = data?.[0] ?? null
      item = (order?.items || []).find((i: any) => i?.id === run.order_line_item_id) ?? null
    }
    let stages: any[] = []
    if (run.design_id) {
      const all = await runs.listProductionRuns({ design_id: run.design_id }, { take: 200, order: { created_at: "ASC" } })
      const parentIds = new Set((all || []).map((r: any) => r.parent_run_id).filter(Boolean))
      stages = (all || []).filter(
        (r: any) =>
          !parentIds.has(r.id) &&
          (run.order_line_item_id
            ? r.order_line_item_id === run.order_line_item_id
            : r.id === run.id || (!!run.parent_run_id && r.parent_run_id === run.parent_run_id))
      )
    }
    const parent = run.parent_run_id ? await runs.retrieveProductionRun(run.parent_run_id).catch(() => null) : null
    return buildProductionNoticeDetails(kind, { run, parent, order, item, stages })
  } catch {
    return {}
  }
}
