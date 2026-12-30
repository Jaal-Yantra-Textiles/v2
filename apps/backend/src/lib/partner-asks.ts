/**
 * #3041 slice 2 — "Waiting on you": everything that is waiting on ONE partner.
 *
 * Read from the live state of each thing, never from notifications: a bell row
 * says something was asked once; an ask here says it is STILL open. When the
 * partner acts (accepts the run, counts the parcel, pays the bill) the row
 * disappears on the next read, with no "mark done" of its own.
 *
 * Every reader is scoped by the partner id it is given and reads only rows that
 * carry that id in a typed column (`partner_id`, `maker_partner_id`,
 * `buyer_partner_id`, `supplier_partner_id`, the partner↔task link, the
 * partner's own home location). One reader failing leaves the others standing:
 * its kind is named in `partial` so a screen can say the list may be short.
 *
 * Kinds today (each opens a screen that already exists on the web):
 *   run_to_accept · run_to_count · estimate_request · quote_invite · material_to_confirm ·
 *   delivery_to_count · bill_to_pay · sample_fault · task (includes the producer's quality
 *   check and a maker's rework, which are tasks).
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { readIncomingDeliveries } from "../api/partners/lib/incoming-deliveries"
import { resolvePartnerHomeLocationById } from "../api/partners/lib/partner-home-location"
import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { nextBillStep } from "../modules/inventory_orders/lib/purchase-bill"
import { balanceHeldForQualityCheck } from "../modules/inventory_orders/lib/purchase-bill-job"
import { PARTNER_QUOTE_MODULE } from "../modules/partner-quote"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { TASKS_MODULE } from "../modules/tasks"
import { faultAnswerBy } from "./sample-fault-ask"
import { withoutRunParents } from "./run-parent-task"
import { isJytTask } from "./task-done-by"

export type PartnerAskKind =
  | "run_to_accept"
  | "run_to_count"
  | "estimate_request"
  | "quote_invite"
  | "material_to_confirm"
  | "delivery_to_count"
  | "bill_to_pay"
  | "sample_fault"
  | "task"

/** The screen a phone app opens. `web` = the app has no screen; open `web_path` in the portal. */
export type PartnerAskAppScreen =
  | "run"
  | "inquiry"
  | "enquiry"
  | "incoming_material"
  | "incoming_delivery"
  | "task"
  | "web"

export type PartnerAsk = {
  /** Stable per thing: `<kind>:<resource_id>`. */
  id: string
  kind: PartnerAskKind
  title: string
  /** One short line under the title. */
  line: string | null
  /** high = money or goods are held until the partner acts. */
  priority: "high" | "normal"
  /** When it started waiting on the partner. */
  since: string | null
  /** A date it is due by, when the thing has one. */
  due_at: string | null
  /** Whole days since `since` (0 = today). */
  age_days: number | null
  resource_type: string
  resource_id: string
  /** Other ids a screen may want (design, run, order...). Never secrets. */
  related: Record<string, string>
  /** Path in the partner portal. */
  web_path: string
  /** Where a phone app goes. */
  app: { screen: PartnerAskAppScreen; id: string | null }
}

export type PartnerAsksResult = {
  asks: PartnerAsk[]
  count: number
  /** Kinds whose reader failed this time; the list may be missing those. */
  partial: PartnerAskKind[]
}

const DAY_MS = 86_400_000
const MAX_PER_KIND = 50

const iso = (v: unknown): string | null => {
  if (!v) return null
  const d = v instanceof Date ? v : new Date(String(v))
  return Number.isFinite(d.getTime()) ? d.toISOString() : null
}

/** PURE. Whole days between `since` and `now`; null without a date. */
export function ageDays(since: string | null, now: Date): number | null {
  if (!since) return null
  const ms = now.getTime() - new Date(since).getTime()
  return ms < 0 ? 0 : Math.floor(ms / DAY_MS)
}

const PRIORITY_RANK: Record<PartnerAsk["priority"], number> = { high: 0, normal: 1 }

/**
 * PURE. The order a partner sees: high before normal; then a due date first
 * (soonest), then the newest. Ties keep a stable order by id.
 */
export function sortAsks(asks: PartnerAsk[]): PartnerAsk[] {
  return [...asks].sort((a, b) => {
    const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    if (p) return p
    if (a.due_at && b.due_at && a.due_at !== b.due_at) return a.due_at < b.due_at ? -1 : 1
    if (a.due_at && !b.due_at) return -1
    if (!a.due_at && b.due_at) return 1
    const as = a.since ?? ""
    const bs = b.since ?? ""
    if (as !== bs) return as > bs ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

const ask = (
  now: Date,
  a: Omit<PartnerAsk, "id" | "age_days">
): PartnerAsk => ({ ...a, id: `${a.kind}:${a.resource_id}`, age_days: ageDays(a.since, now) })

async function designNames(container: any, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const unique = Array.from(new Set(ids.filter(Boolean)))
  if (!unique.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "design", fields: ["id", "name"], filters: { id: unique } })
  for (const d of data ?? []) if (d?.name) out.set(d.id, d.name)
  return out
}

const pieces = (n: unknown) => {
  const q = Number(n)
  return Number.isFinite(q) && q > 0 ? `${q} piece${q === 1 ? "" : "s"}` : null
}

/** A production run sent to this partner and not accepted yet. */
async function runsToAccept(container: any, partnerId: string, now: Date): Promise<PartnerAsk[]> {
  const svc: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const runs: any[] = await svc.listProductionRuns(
    { partner_id: partnerId, status: "sent_to_partner" },
    { take: MAX_PER_KIND, order: { created_at: "DESC" } }
  )
  const names = await designNames(container, runs.map((r) => r.design_id))
  return runs
    .filter((r) => r.partner_id === partnerId)
    .map((r) => {
      const design = names.get(r.design_id) ?? r.snapshot?.design?.name ?? null
      return ask(now, {
        kind: "run_to_accept",
        title: design ? `Accept the job: ${design}` : "Accept a new job",
        line: [pieces(r.quantity), r.role ? `${r.role}` : null].filter(Boolean).join(" · ") || null,
        priority: "high",
        since: iso(r.updated_at ?? r.created_at),
        due_at: null,
        resource_type: "production_run",
        resource_id: r.id,
        related: r.design_id ? { design_id: r.design_id } : {},
        web_path: `/production-runs/${r.id}`,
        app: { screen: "run", id: r.id },
      })
    })
}

/** A run this partner finished and has not said how many pieces came out of (#2274). */
async function runsToCount(container: any, partnerId: string, now: Date): Promise<PartnerAsk[]> {
  const svc: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const runs: any[] = await svc.listProductionRuns(
    { partner_id: partnerId, status: "in_progress", finished_at: { $ne: null } },
    { take: MAX_PER_KIND, order: { finished_at: "DESC" } }
  )
  const waiting = runs.filter((r) => r.partner_id === partnerId && r.finished_at)
  const names = await designNames(container, waiting.map((r) => r.design_id))
  return waiting.map((r) => {
    const design = names.get(r.design_id) ?? r.snapshot?.design?.name ?? null
    return ask(now, {
      kind: "run_to_count",
      title: design ? `Say how many you made: ${design}` : "Say how many pieces you made",
      line: pieces(r.quantity) ? `${pieces(r.quantity)} ordered` : null,
      priority: "high",
      since: iso(r.finished_at),
      due_at: null,
      resource_type: "production_run",
      resource_id: r.id,
      related: r.design_id ? { design_id: r.design_id } : {},
      web_path: `/production-runs/${r.id}`,
      app: { screen: "run", id: r.id },
    })
  })
}

/** A design inquiry or estimate request this partner was invited to and has not answered. */
async function estimateRequests(container: any, partnerId: string, now: Date): Promise<PartnerAsk[]> {
  const svc: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const responses: any[] = await svc.listDesignInquiryResponses(
    { partner_id: partnerId } as any,
    { order: { created_at: "DESC" }, take: 200 }
  )
  const open = responses.filter((r) => r.partner_id === partnerId && !r.submitted_at && !r.verdict)
  const inquiryIds = Array.from(new Set(open.map((r) => r.inquiry_id).filter(Boolean)))
  if (!inquiryIds.length) return []
  const inquiries: any[] = await svc.listDesignInquiries({ id: inquiryIds } as any)
  const byId = new Map(inquiries.map((i) => [i.id, i]))
  const names = await designNames(container, inquiries.map((i) => i.design_id))
  const out: PartnerAsk[] = []
  for (const r of open) {
    const inquiry = byId.get(r.inquiry_id)
    if (!inquiry || inquiry.status !== "open" || inquiry.waits_to_send_at) continue
    const isEstimate = inquiry.kind === "estimate"
    const design = names.get(inquiry.design_id) ?? null
    out.push(
      ask(now, {
        kind: "estimate_request",
        title: isEstimate
          ? `Send a price${design ? `: ${design}` : ""}`
          : `Answer questions${design ? `: ${design}` : ""}`,
        line: inquiry.title ?? null,
        priority: "normal",
        since: iso(r.invited_at ?? r.created_at),
        due_at: null,
        resource_type: "design_inquiry",
        resource_id: inquiry.id,
        related: inquiry.design_id ? { design_id: inquiry.design_id } : {},
        web_path: `/inquiries/${inquiry.id}`,
        app: { screen: "inquiry", id: inquiry.id },
      })
    )
    if (out.length >= MAX_PER_KIND) break
  }
  return out
}

/** A buying request (quote enquiry) this partner was invited to quote on. */
async function quoteInvites(container: any, partnerId: string, now: Date): Promise<PartnerAsk[]> {
  const svc: any = container.resolve(PARTNER_QUOTE_MODULE)
  const rows: any[] = await svc.listPartnerQuoteEnquirySuppliers(
    { supplier_partner_id: partnerId, status: "invited" },
    { relations: ["enquiry"], take: MAX_PER_KIND, order: { created_at: "DESC" } }
  )
  return rows
    .filter((s) => s.supplier_partner_id === partnerId && s.enquiry && s.enquiry.status === "open")
    .map((s) =>
      ask(now, {
        kind: "quote_invite",
        title: "Quote on a buying request",
        line: s.enquiry.title ?? null,
        priority: "normal",
        since: iso(s.created_at),
        due_at: null,
        resource_type: "partner_quote_enquiry",
        resource_id: s.enquiry.id,
        related: {},
        web_path: `/orders/enquiries/${s.enquiry.id}`,
        app: { screen: "enquiry", id: s.enquiry.id },
      })
    )
}

/** JYT's own material sent to this maker and not confirmed yet. */
async function materialsToConfirm(container: any, partnerId: string, now: Date): Promise<PartnerAsk[]> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const lines: any[] = await svc.listPurchaseBillMaterials(
    { maker_partner_id: partnerId, status: "active" },
    { take: null, order: { created_at: "DESC" } }
  )
  const waiting = lines.filter((l) => l.maker_partner_id === partnerId && l.transfer_id && !l.received_at).slice(0, MAX_PER_KIND)
  const names = await designNames(container, waiting.map((l) => l.design_id))
  return waiting.map((l) => {
    const qty = Number(l.quantity)
    const amount = Number.isFinite(qty) ? `${qty}${l.unit ? ` ${l.unit}` : ""}` : null
    return ask(now, {
      kind: "material_to_confirm",
      title: `Confirm material arrived${l.title ? `: ${l.title}` : ""}`,
      line: [amount, names.get(l.design_id) ? `for ${names.get(l.design_id)}` : null].filter(Boolean).join(" ") || null,
      priority: "high",
      since: iso(l.updated_at ?? l.created_at),
      due_at: null,
      resource_type: "purchase_bill_material",
      resource_id: l.id,
      related: { ...(l.design_id ? { design_id: l.design_id } : {}), ...(l.transfer_id ? { transfer_id: l.transfer_id } : {}) },
      web_path: `/orders/incoming/materials/${l.id}/receive`,
      app: { screen: "incoming_material", id: l.id },
    })
  })
}

/** A parcel sent to this partner's own location that can be counted in. */
async function deliveriesToCount(container: any, partnerId: string, now: Date): Promise<PartnerAsk[]> {
  const { location_id } = await resolvePartnerHomeLocationById(container, partnerId)
  if (!location_id) return []
  const deliveries: any[] = await readIncomingDeliveries(container, location_id, false)
  return deliveries
    .filter((d) => d.can_confirm)
    .slice(0, MAX_PER_KIND)
    .map((d) => {
      // Overdue against its expected date = the goods are most likely there.
      const expected = iso(d.expected_delivery_date)
      const overdue = !!expected && new Date(expected).getTime() <= now.getTime()
      return ask(now, {
        kind: "delivery_to_count",
        title: `Count in a delivery${d.from ? ` from ${d.from}` : ""}`,
        line: d.outstanding ? `${d.outstanding} still to count` : null,
        priority: overdue ? "high" : "normal",
        since: iso(d.order_date),
        due_at: expected,
        resource_type: "inventory_order",
        resource_id: d.id,
        related: d.for_production_run_id ? { production_run_id: d.for_production_run_id } : {},
        web_path: `/orders/incoming/${d.id}/receive`,
        app: { screen: "incoming_delivery", id: d.id },
      })
    })
}

/** A producer's bill with a payment due now (not a balance held for the quality check). */
async function billsToPay(container: any, partnerId: string, now: Date): Promise<PartnerAsk[]> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const bills: any[] = await svc.listPurchaseBills(
    { buyer_partner_id: partnerId, status: ["awaiting_payment", "deposit_paid"] },
    { relations: ["orders", "payments", "adjustments", "jobs", "materials"], take: MAX_PER_KIND, order: { created_at: "DESC" } }
  )
  const out: PartnerAsk[] = []
  for (const bill of bills) {
    if (bill.buyer_partner_id !== partnerId) continue
    const payments = (bill.payments ?? []).filter(Boolean)
    const adjustments = (bill.adjustments ?? []).filter(Boolean)
    const jobs = (bill.jobs ?? []).filter(Boolean)
    const due = nextBillStep(bill as any, payments as any, adjustments as any)
    if (!due || due.amount <= 0) continue
    if (due.kind === "balance" && balanceHeldForQualityCheck(jobs as any, bill as any)) continue
    const order = (bill.orders ?? []).find(Boolean)
    const designId = jobs[0]?.design_id ?? (bill.materials ?? []).find(Boolean)?.design_id ?? null
    const currency = String(bill.currency_code ?? "inr").toUpperCase()
    const step = due.kind === "deposit" ? "Deposit" : due.kind === "balance" ? "Balance" : "Payment"
    out.push(
      ask(now, {
        kind: "bill_to_pay",
        title: `${step} due: ${currency} ${due.amount.toLocaleString("en-IN")}`,
        line: jobs.length && (order || (bill.materials ?? []).some(Boolean)) ? "Your design, fabric and making" : order ? "Your purchase" : designId ? "Your production job" : null,
        priority: "high",
        since: iso(bill.updated_at ?? bill.created_at),
        due_at: null,
        resource_type: "purchase_bill",
        resource_id: bill.id,
        related: { ...(order ? { inventory_order_id: order.id } : {}), ...(designId ? { design_id: designId } : {}) },
        // Clubbed with a maker's job: paid from the design, where all of it is shown.
        web_path: order && !jobs.length ? `/orders/purchases/${order.id}` : designId ? `/designs/${designId}` : "/orders/purchases",
        app: { screen: "web", id: null },
      })
    )
  }
  return out
}

/** The producer says a sample is not right and this maker has not said whether it is their mistake. */
async function sampleFaults(container: any, partnerId: string, now: Date): Promise<PartnerAsk[]> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const jobs: any[] = await svc.listPurchaseBillJobs(
    { maker_partner_id: partnerId, status: "sent", fault_check_id: { $ne: null }, fault_with_jyt_at: null },
    { relations: ["checks"], take: MAX_PER_KIND, order: { updated_at: "DESC" } }
  )
  const names = await designNames(container, jobs.map((j) => j.design_id))
  return jobs
    .filter((j) => j.maker_partner_id === partnerId)
    .map((j) => {
      const check = (j.checks ?? []).find((c: any) => c?.id === j.fault_check_id)
      const design = names.get(j.design_id)
      return ask(now, {
        kind: "sample_fault",
        title: `Please answer about your sample${design ? ` of ${design}` : ""}`,
        line: check?.notes ? String(check.notes).slice(0, 140) : null,
        priority: "high",
        since: iso(check?.created_at ?? j.updated_at),
        due_at: iso(faultAnswerBy(j.fault_told_at)),
        resource_type: "purchase_bill_job",
        resource_id: j.id,
        related: { design_id: j.design_id, ...(j.production_run_id ? { production_run_id: j.production_run_id } : {}) },
        web_path: `/production-runs/${j.production_run_id}`,
        // No app screen takes the answer yet: the portal page does.
        app: { screen: "web", id: null },
      })
    })
}

const OPEN_TASK = new Set(["pending", "assigned", "accepted", "in_progress"])

/** A task assigned to this partner that is still open: not JYT's own step, nor the task that only groups a run's steps. */
async function tasks(container: any, partnerId: string, now: Date): Promise<PartnerAsk[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "partner", fields: ["id", "tasks.id"], filters: { id: partnerId } })
  const ids = ((data?.[0]?.tasks ?? []) as any[]).map((t) => t?.id).filter(Boolean)
  if (!ids.length) return []
  const svc: any = container.resolve(TASKS_MODULE)
  const rows: any[] = await svc.listTasks({ id: ids }, { take: 200, order: { created_at: "DESC" } })
  return withoutRunParents(rows)
    .filter((t) => OPEN_TASK.has(String(t.status)) && !isJytTask(t))
    .slice(0, MAX_PER_KIND)
    .map((t) =>
      ask(now, {
        kind: "task",
        title: t.title ?? "A task for you",
        line: t.description ? String(t.description).slice(0, 140) : null,
        priority: t.priority === "high" ? "high" : "normal",
        since: iso(t.start_date ?? t.created_at),
        due_at: iso(t.end_date),
        resource_type: "task",
        resource_id: t.id,
        related: {},
        web_path: `/tasks/${t.id}`,
        app: { screen: "task", id: t.id },
      })
    )
}

const READERS: Record<PartnerAskKind, (c: any, p: string, now: Date) => Promise<PartnerAsk[]>> = {
  run_to_accept: runsToAccept,
  run_to_count: runsToCount,
  estimate_request: estimateRequests,
  quote_invite: quoteInvites,
  material_to_confirm: materialsToConfirm,
  delivery_to_count: deliveriesToCount,
  bill_to_pay: billsToPay,
  sample_fault: sampleFaults,
  task: tasks,
}

export const PARTNER_ASK_KINDS = Object.keys(READERS) as PartnerAskKind[]

export async function listPartnerAsks(
  container: any,
  partnerId: string,
  opts: { kinds?: PartnerAskKind[]; now?: Date } = {}
): Promise<PartnerAsksResult> {
  if (!partnerId) return { asks: [], count: 0, partial: [] }
  const now = opts.now ?? new Date()
  const kinds = opts.kinds?.length ? opts.kinds : PARTNER_ASK_KINDS
  const logger: any = (() => {
    try {
      return container.resolve(ContainerRegistrationKeys.LOGGER)
    } catch {
      return console
    }
  })()
  const partial: PartnerAskKind[] = []
  const results = await Promise.all(
    kinds.map(async (kind) => {
      try {
        return await READERS[kind](container, partnerId, now)
      } catch (e: any) {
        partial.push(kind)
        logger.warn?.(`[partner-asks] ${kind} for ${partnerId} failed: ${e?.message ?? e}`)
        return []
      }
    })
  )
  const asks = sortAsks(results.flat())
  return { asks, count: asks.length, partial: partial.sort() }
}
