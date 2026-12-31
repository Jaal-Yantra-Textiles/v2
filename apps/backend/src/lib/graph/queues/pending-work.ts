import { Modules } from "@medusajs/framework/utils"

import designLineItemLink from "../../../links/design-line-item-link"
import { PAYMENT_SCHEDULE_MODULE } from "../../../modules/payment_schedule"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../../modules/payment_submissions"
import { PARTNER_QUOTE_MODULE } from "../../../modules/partner-quote"
import { NOTE_MODULE } from "../../../modules/notes"
import { countByBox, dueLabel, formatRef, isOverdue, sortOpenNotes } from "../../../modules/notes/lib/work-notes"
import { effectiveQuoteStatus } from "../../../modules/partner-quote/lib/token"
import { readPartnerLedger } from "../../../api/admin/payments/partners/[id]/ledger/read-ledger"
import { listOrdersAwaitingCount } from "../../../workflows/inventory_orders/lib/awaiting-count"
import { listMaterialAsksForStaff } from "../../material-asks"
import { listDeliveredUncounted } from "../../../workflows/inventory_orders/lib/delivered-uncounted"
import { GraphBuilder, asArray, money } from "../builder"
import type { Graph, GraphNode, NodeItem, SpineContext } from "../types"
import { resolveParcelsToConfirm } from "./parcels-to-confirm"
import { resolveProductsAwaiting } from "./products-awaiting"
import { resolveRunsRejected } from "./runs-rejected"
import { resolveRunsAwaitingDispatch } from "./runs-awaiting-dispatch"

/**
 * PENDING WORK — one board for everything that is waiting (#2625 S1).
 *
 * Each box is a BUCKET: a reader that returns how many records are waiting and
 * which ones. Every bucket reuses the reader that already answers its question
 * elsewhere — the queue boards, the partner ledger fold, the awaiting-count
 * dispatch ledger, the design-order cancel rule, the quote effective status —
 * so the board can never disagree with the screen it links to.
 *
 * 🔴 A bucket that FAILS is drawn as a failure, never as zero. "0 waiting" and
 * "we could not look" are different facts, and a board whose whole job is to
 * say what is still open must not turn the second into the first.
 */

export type BucketResult = {
  /** How many are waiting. May exceed items.length when a reader caps its rows. */
  count: number
  items: NodeItem[]
  /** One line under the label, e.g. "₹12,505 outstanding". */
  summary?: string | null
  /** Open notes per board box — only the notes bucket sets it (#2625 S2). */
  byBox?: Record<string, number>
}

type Bucket = {
  key: string
  label: string
  /** Who has to move: us, a partner, or a customer. Shown as the node status. */
  side: "us" | "partner" | "customer"
  href: string | null
  load: (ctx: SpineContext) => Promise<BucketResult>
}

const DAY_MS = 24 * 60 * 60 * 1000
const daysSince = (at: unknown, now = Date.now()): number | null => {
  const t = at ? new Date(at as any).getTime() : NaN
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY_MS)) : null
}
const ago = (at: unknown): string | null => {
  const d = daysSince(at)
  return d === null ? null : d === 0 ? "today" : `${d} day${d === 1 ? "" : "s"} ago`
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A sub-board's cohort, as rows: each of its nodes becomes one member. */
const fromQueue = async (
  ctx: SpineContext,
  resolve: (c: SpineContext) => Promise<Graph>
): Promise<BucketResult> => {
  const g = await resolve(ctx)
  return {
    count: Number(g.spine.count) || 0,
    summary: g.spine.sublabel,
    items: g.nodes.map((n) => ({
      id: n.key,
      label: n.label,
      sublabel: n.sublabel,
      status: n.status,
      href: n.href,
      props: n.props,
      remove: null,
    })),
  }
}

// ---------------------------------------------------------------- PURE RULES

/** A leaf run handed to a partner and not yet closed. */
export const isWithPartner = (r: any): boolean =>
  Boolean(r?.partner_id) && ["sent_to_partner", "in_progress"].includes(String(r?.status))

/** Finished, and nobody has said how many were made (#2274). */
export const isAwaitingRunCount = (r: any): boolean =>
  Boolean(r?.partner_id) && String(r?.status) === "in_progress" && Boolean(r?.finished_at)

/** A finished partner run nobody has priced — its payout cannot be billed. */
export const isClosedWithoutPrice = (r: any, now = Date.now(), withinDays = 90): boolean => {
  if (!r?.partner_id || String(r?.status) !== "completed") return false
  const cost = r?.partner_cost_estimate
  if (cost !== null && cost !== undefined && Number(cost) > 0) return false
  const d = daysSince(r?.completed_at, now)
  return d !== null && d <= withinDays
}

/** Deposit taken, balance not yet collected. */
export const isBalanceOpen = (s: any): boolean =>
  String(s?.deposit_status) === "paid" &&
  ["not_due", "due", "failed"].includes(String(s?.balance_status)) &&
  Boolean(s?.order_id)

/**
 * Whether an open balance should be ASKED FOR now, and the words for it.
 *
 * 🔴 `balance_status` alone is not that answer. Design orders are minted with
 * `balance_trigger: "manual"`, so nothing ever flips them to `due` — the
 * column keeps saying `not_due` after the goods have been delivered (orders
 * #5016 and #5022 on 2026-12-06, both delivered weeks earlier). For a manual or
 * dispatch trigger, goods that have shipped or arrived mean the balance is
 * due whatever the column says. A sample-release deal waits on the sample
 * approval instead. Read-only: this never writes the status (asking for the
 * balance is still `request_order_balance`).
 */
export const balanceStanding = (
  s: any,
  fulfillments: any[] = []
): { due: boolean; label: string } => {
  const live = asArray<any>(fulfillments).filter((f) => f && !f.canceled_at)
  const delivered = live.find((f) => f.delivered_at)
  const shipped = live.find((f) => f.shipped_at)
  const day = (at: unknown) => new Date(String(at)).toDateString().slice(4)
  const asked = s?.balance_link_ref ? "link sent" : "not asked yet"
  if (String(s?.balance_status) === "failed") return { due: true, label: "payment failed" }
  if (String(s?.balance_status) === "due") return { due: true, label: `due · ${asked}` }
  if ((s?.balance_trigger ?? "dispatch") === "sample_approved" && !s?.sample_approved_at) {
    return { due: false, label: "not due · waiting on sample approval" }
  }
  if (delivered) return { due: true, label: `due · delivered ${day(delivered.delivered_at)} · ${asked}` }
  if (shipped) return { due: true, label: `due · shipped ${day(shipped.shipped_at)} · ${asked}` }
  return { due: false, label: "not due · nothing shipped yet" }
}

/** A design order a buyer has been sent and has not paid (or that never got a buyer). */
export const isDesignOrderAwaitingBuyer = (cart: any): boolean =>
  Boolean(cart) && !cart.completed_at && !cart?.metadata?.cancelled_at

// --------------------------------------------------------------- THE BUCKETS

const runsWithPartner = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const query = scope.resolve("query")
  const { data } = await query.graph({
    entity: "production_runs",
    fields: ["id", "status", "partner_id", "design_id", "quantity", "updated_at", "accepted_at", "created_at", "finished_at"],
    filters: { status: ["sent_to_partner", "in_progress"] },
  })
  // A finished run waiting for its count has its own box.
  const runs = asArray<any>(data).filter((r) => isWithPartner(r) && !isAwaitingRunCount(r))
  const names = await nameMaps(scope, runs)
  runs.sort((a, b) => new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime())
  return {
    count: runs.length,
    summary: `${plural(runs.length, "run")} with ${plural(new Set(runs.map((r) => r.partner_id)).size, "partner")}`,
    items: runs.map((r) => ({
      id: r.id,
      label: names.design.get(r.design_id) || r.id,
      sublabel: [names.partner.get(r.partner_id), r.status === "in_progress" ? "started" : "sent", ago(r.accepted_at || r.created_at)]
        .filter(Boolean)
        .join(" · "),
      status: r.status,
      href: `/production-runs/${r.id}`,
      props: [
        { key: "quantity", value: String(r.quantity ?? "—") },
        { key: "last change", value: ago(r.updated_at) ?? "—" },
      ],
      remove: null,
    })),
  }
}

const runsAwaitingCount = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const query = scope.resolve("query")
  const { data } = await query.graph({
    entity: "production_runs",
    fields: ["id", "status", "partner_id", "design_id", "quantity", "finished_at"],
    filters: { status: ["in_progress"] },
  })
  const runs = asArray<any>(data).filter(isAwaitingRunCount)
  const names = await nameMaps(scope, runs)
  runs.sort((a, b) => new Date(a.finished_at).getTime() - new Date(b.finished_at).getTime())
  return {
    count: runs.length,
    summary: runs.length ? `oldest finished ${ago(runs[0].finished_at)}` : "every finished run is counted",
    items: runs.map((r) => ({
      id: r.id,
      label: names.design.get(r.design_id) || r.id,
      sublabel: [names.partner.get(r.partner_id), `${r.quantity ?? "?"} ordered`, `finished ${ago(r.finished_at)}`]
        .filter(Boolean)
        .join(" · "),
      status: "count missing",
      href: `/production-runs/${r.id}`,
      props: [{ key: "why", value: "no stock, payout or next stage until the pieces made are entered" }],
      remove: null,
    })),
  }
}

const runsWithoutPrice = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const query = scope.resolve("query")
  const { data } = await query.graph({
    entity: "production_runs",
    fields: ["id", "status", "partner_id", "design_id", "produced_quantity", "partner_cost_estimate", "completed_at"],
    filters: { status: ["completed"] },
  })
  const now = Date.now()
  const runs = asArray<any>(data).filter((r) => isClosedWithoutPrice(r, now))
  const names = await nameMaps(scope, runs)
  return {
    count: runs.length,
    summary: `closed in the last 90 days with no rate`,
    items: runs.map((r) => ({
      id: r.id,
      label: names.design.get(r.design_id) || r.id,
      sublabel: [names.partner.get(r.partner_id), `${r.produced_quantity ?? "?"} made`, ago(r.completed_at)]
        .filter(Boolean)
        .join(" · "),
      status: "completed",
      href: `/production-runs/${r.id}`,
      props: [{ key: "why", value: "no partner rate, so its payout cannot be billed" }],
      remove: null,
    })),
  }
}

const partnersToPay = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const subs: any = scope.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const open = asArray<any>(
    await subs.listPaymentSubmissions({ status: ["Draft", "Pending", "Approved"] }, { select: ["id", "partner_id"] })
  )
  const partnerIds = [...new Set(open.map((s) => s.partner_id).filter(Boolean))] as string[]
  const names = await partnerNames(scope, partnerIds)

  // The ledger FOLD, not the payout rows: a payout paid outside the system and
  // linked to its payment is settled there even while its status says Draft.
  const rows: Array<NodeItem & { _outstanding: number }> = []
  let total = 0
  let currency: string | null = null
  for (let i = 0; i < partnerIds.length; i += 3) {
    const batch = partnerIds.slice(i, i + 3)
    const ledgers = await Promise.all(batch.map((id) => readPartnerLedger(scope, id).catch(() => null)))
    batch.forEach((id, j) => {
      const t: any = ledgers[j]?.totals
      const outstanding = Number(t?.outstanding)
      if (!Number.isFinite(outstanding) || outstanding < 1) return
      total += outstanding
      currency = currency ?? t?.currency ?? "inr"
      rows.push({
        _outstanding: outstanding,
        id,
        label: names.get(id) || id,
        sublabel: `${money(outstanding, t?.currency) ?? outstanding} outstanding of ${money(Number(t?.billed), t?.currency) ?? t?.billed} billed`,
        status: null,
        href: `/partners/${id}`,
        props: [
          { key: "billed", value: String(money(Number(t?.billed), t?.currency) ?? t?.billed) },
          { key: "paid", value: String(money(Number(t?.paid), t?.currency) ?? t?.paid) },
        ],
        remove: null,
      })
    })
  }
  rows.sort((a, b) => b._outstanding - a._outstanding)
  return {
    count: rows.length,
    summary: rows.length ? `${money(total, currency) ?? total} outstanding` : "nobody is owed",
    items: rows.map(({ _outstanding, ...row }) => row),
  }
}

const balancesDue = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const schedules: any = scope.resolve(PAYMENT_SCHEDULE_MODULE)
  const rows = asArray<any>(await schedules.listPaymentSchedules({ deposit_status: "paid" })).filter(isBalanceOpen)
  const query = scope.resolve("query")
  const orderIds = rows.map((r) => r.order_id)
  const { data: orders } = orderIds.length
    ? await query.graph({ entity: "order", fields: ["id", "display_id", "email", "fulfillments.shipped_at", "fulfillments.delivered_at", "fulfillments.canceled_at"], filters: { id: orderIds } })
    : { data: [] }
  const byId = new Map(asArray<any>(orders).map((o) => [o.id, o]))
  const standing = new Map(rows.map((r) => [r.order_id, balanceStanding(r, byId.get(r.order_id)?.fulfillments)]))
  // Due ones first: they are the money to chase today.
  rows.sort((a, b) => Number(standing.get(b.order_id)!.due) - Number(standing.get(a.order_id)!.due))
  const dueCount = rows.filter((r) => standing.get(r.order_id)!.due).length
  return {
    count: rows.length,
    summary: `${dueCount} due now, ${rows.length - dueCount} not yet`,
    items: rows.map((r) => {
      const o = byId.get(r.order_id)
      const st = standing.get(r.order_id)!
      return {
        id: r.order_id,
        label: o?.display_id ? `Order #${o.display_id}` : r.order_id,
        sublabel: [o?.email, `${money(Number(r.balance_amount), r.currency_code) ?? r.balance_amount} balance`, st.label]
          .filter(Boolean)
          .join(" · "),
        status: st.due ? "due" : "not due",
        href: `/orders/${r.order_id}`,
        props: [
          { key: "total", value: String(money(Number(r.total_due), r.currency_code) ?? r.total_due) },
          { key: "deposit paid", value: ago(r.deposit_paid_at) ?? "—" },
        ],
        remove: null,
      }
    }),
  }
}

const goodsToCount = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const orders = await listOrdersAwaitingCount(scope)
  // Parcels the courier delivered with no dispatch row behind them: invisible
  // to the dispatch ledger above, and just as uncounted.
  const delivered = await listDeliveredUncounted(scope, { excludeOrderIds: orders.map((o: any) => o.id) })
  const count = orders.length + delivered.length
  return {
    count,
    summary: delivered.length
      ? `${delivered.length} delivered by the courier, ${orders.length} dispatched; not yet counted in`
      : `dispatched, not yet counted in`,
    items: [
      ...delivered.map((o) => ({
        id: o.id,
        label: [o.partner_name, "→", o.destination_name].filter(Boolean).join(" "),
        sublabel: [
          `${o.awaiting_quantity} to count`,
          o.days_since_delivered != null ? `courier delivered ${o.days_since_delivered === 0 ? "today" : `${o.days_since_delivered} day${o.days_since_delivered === 1 ? "" : "s"} ago`}` : "courier says delivered",
        ].join(" · "),
        status: o.status ?? null,
        href: `/orders/inventory/${o.id}`,
        props: [{ key: "why", value: "delivered is the courier's word; stock moves only when it is counted in" }],
        remove: null,
      })),
      ...orders.map((o: any) => ({
        id: o.id,
        label: [o.partner_name, "→", o.destination_name].filter(Boolean).join(" "),
        sublabel: [`${o.awaiting_quantity} to count`, o.days_since_dispatch != null ? `sent ${o.days_since_dispatch} days ago` : null, o.carrier_delivered ? "carrier says delivered" : null]
          .filter(Boolean)
          .join(" · "),
        status: o.status ?? null,
        href: `/orders/inventory/${o.id}`,
        props: [],
        remove: null,
      })),
    ],
  }
}

const designOrdersAwaitingBuyer = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const query = scope.resolve("query")
  const { data: links } = await query.graph({ entity: designLineItemLink.entryPoint, fields: ["design_id", "line_item_id"] })
  const lineIds = asArray<any>(links).map((l) => l.line_item_id)
  if (!lineIds.length) return { count: 0, items: [] }
  const cartService: any = scope.resolve(Modules.CART)
  const lines = asArray<any>(await cartService.listLineItems({ id: lineIds }, { select: ["id", "cart_id", "title"] }))
  const firstLineByCart = new Map<string, any>()
  for (const li of lines) if (li.cart_id && !firstLineByCart.has(li.cart_id)) firstLineByCart.set(li.cart_id, li)
  const cartIds = [...firstLineByCart.keys()]
  if (!cartIds.length) return { count: 0, items: [] }
  const { data: carts } = await query.graph({
    entity: "cart",
    fields: ["id", "email", "currency_code", "total", "metadata", "created_at", "completed_at"],
    filters: { id: cartIds },
  })
  const open = asArray<any>(carts).filter(isDesignOrderAwaitingBuyer)
  open.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
  return {
    count: open.length,
    summary: `sent or drafted, not paid`,
    items: open.map((c) => ({
      id: c.id,
      label: c.email || "No buyer attached",
      sublabel: [firstLineByCart.get(c.id)?.title, money(Number(c.total), c.currency_code), ago(c.created_at)].filter(Boolean).join(" · "),
      status: c.email ? "awaiting payment" : "no buyer",
      href: `/design-orders/${firstLineByCart.get(c.id)?.id}`,
      props: [{ key: "cart", value: c.id }],
      remove: null,
    })),
  }
}

const quotesAwaitingBuyer = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const svc: any = scope.resolve(PARTNER_QUOTE_MODULE)
  const now = new Date()
  const [quotes] = await svc.listAndCountPartnerQuotes({ status: "active" }, { take: 200 })
  const waitingQuotes = asArray<any>(quotes).filter((q) => effectiveQuoteStatus(q, now) === "active")
  const [briefs] = await svc.listAndCountPartnerQuoteBriefs({ status: ["open", "submitted", "sampling"] }, { take: 200 })
  const items: NodeItem[] = [
    ...waitingQuotes.map((q) => ({
      id: q.id,
      label: q.buyer_email || q.title || q.id,
      sublabel: ["quote", q.view_count ? `viewed ${q.view_count}×` : "not opened yet", q.expires_at ? `expires ${new Date(q.expires_at).toDateString()}` : null]
        .filter(Boolean)
        .join(" · "),
      status: "active",
      href: `/quotes/${q.id}`,
      props: [],
      remove: null,
    })),
    ...asArray<any>(briefs).map((b) => ({
      id: b.id,
      label: b.buyer_email || b.title || b.id,
      sublabel: ["brief", b.status, b.view_count ? `viewed ${b.view_count}×` : null].filter(Boolean).join(" · "),
      status: b.status,
      href: `/quotes/briefs/${b.id}`,
      props: [],
      remove: null,
    })),
  ]
  return { count: items.length, summary: `${plural(waitingQuotes.length, "quote")}, ${plural(asArray(briefs).length, "brief")}`, items }
}

/**
 * NOTES — what the founder (or a Claude session) wrote down to do (#2625 S2).
 *
 * Each row's "Mark done" names the note's own update route, so closing one
 * from the drawer is the same write as closing it from chat.
 */
const workNotes = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const svc: any = scope.resolve(NOTE_MODULE)
  const rows = sortOpenNotes(asArray<any>(await svc.listWorkNotes({ status: "open", board: "pending-work" }, { take: 200 })))
  const now = Date.now()
  const overdue = rows.filter((n) => isOverdue(n, now)).length
  const boxLabel = new Map(PENDING_WORK_BUCKETS.map((b) => [b.key, b.label]))
  return {
    count: rows.length,
    summary: overdue ? `${overdue} overdue` : rows.length ? "none overdue" : "nothing written down",
    byBox: Object.fromEntries(countByBox(rows)),
    items: rows.map((n) => ({
      id: n.id,
      label: `${formatRef(n.ref)} · ${n.body.length > 90 ? `${n.body.slice(0, 89)}…` : n.body}`,
      sublabel: [
        n.kind === "follow_up" ? "follow-up" : null,
        dueLabel(n.due_at, now),
        n.node_key ? `on ${boxLabel.get(n.node_key) ?? n.node_key}` : null,
        `added ${ago(n.created_at)}`,
      ]
        .filter(Boolean)
        .join(" · "),
      status: isOverdue(n, now) ? "overdue" : "open",
      href: n.href,
      props: [{ key: "reference", value: formatRef(n.ref) }],
      // Edit text, kind, due date, box and link in place (same route as Mark done).
      edit: { kind: "work_note", path: `/admin/work-notes/${n.id}` },
      remove: {
        method: "POST",
        path: `/admin/work-notes/${n.id}`,
        body: { status: "done" },
        label: "Mark done",
        confirm: `Mark ${formatRef(n.ref)} done? It drops off the board but keeps its reference.`,
      },
    })),
  }
}

/** Producers waiting for JYT to answer about a fabric. Oldest first. */
const materialAsks = async ({ scope }: SpineContext): Promise<BucketResult> => {
  const { asks, count } = await listMaterialAsksForStaff(scope, { status: "open" }, { take: 200, skip: 0 })
  return {
    count,
    summary: count ? `oldest asked ${ago(asks[asks.length - 1].created_at)}` : "every question is answered",
    items: [...asks].reverse().map((a) => ({
      id: a.id,
      label: `${a.quantity} ${a.unit === "Meter" ? "m" : a.unit} of ${a.fabric}`,
      sublabel: [a.partner_name, a.design_name, a.needed_by ? `needed by ${a.needed_by}` : null, ago(a.created_at)].filter(Boolean).join(" · "),
      status: "waiting for an answer",
      href: "/jyt-materials?tab=asks",
      props: a.note ? [{ key: "note", value: a.note }] : [],
      remove: null,
    })),
  }
}

// ----------------------------------------------------------------- HELPERS

const partnerNames = async (scope: any, ids: string[]): Promise<Map<string, string>> => {
  if (!ids.length) return new Map()
  const { data } = await scope.resolve("query").graph({ entity: "partners", fields: ["id", "name"], filters: { id: ids } })
  return new Map(asArray<any>(data).map((p) => [p.id, p.name]))
}

const nameMaps = async (scope: any, runs: any[]) => {
  const designIds = [...new Set(runs.map((r) => r.design_id).filter(Boolean))] as string[]
  const { data: designs } = designIds.length
    ? await scope.resolve("query").graph({ entity: "design", fields: ["id", "name"], filters: { id: designIds } })
    : { data: [] }
  return {
    design: new Map(asArray<any>(designs).map((d) => [d.id, d.name])),
    partner: await partnerNames(scope, [...new Set(runs.map((r) => r.partner_id).filter(Boolean))] as string[]),
  }
}

// ------------------------------------------------------------ REGISTRATION

export const PENDING_WORK_BUCKETS: Bucket[] = [
  { key: "notes", label: "Notes & follow-ups", side: "us", href: null, load: workNotes },
  { key: "partners-to-pay", label: "Partners to pay", side: "us", href: "/payments", load: partnersToPay },
  { key: "runs-without-price", label: "Runs closed with no price", side: "us", href: null, load: runsWithoutPrice },
  { key: "products-awaiting", label: "Products awaiting creation", side: "us", href: "/queues/products-awaiting", load: (c) => fromQueue(c, resolveProductsAwaiting) },
  { key: "runs-awaiting-dispatch", label: "Runs awaiting dispatch", side: "us", href: "/queues/runs-awaiting-dispatch", load: (c) => fromQueue(c, resolveRunsAwaitingDispatch) },
  { key: "runs-rejected", label: "Rejected production runs", side: "us", href: "/queues/runs-rejected", load: (c) => fromQueue(c, resolveRunsRejected) },
  { key: "material-asks", label: "Producers asking for fabric", side: "us", href: "/jyt-materials?tab=asks", load: materialAsks },
  { key: "goods-to-count", label: "Goods waiting to be counted", side: "us", href: null, load: goodsToCount },
  { key: "parcels-to-confirm", label: "Parcels to mark delivered", side: "us", href: "/orders", load: resolveParcelsToConfirm },
  { key: "runs-awaiting-count", label: "Runs finished, count missing", side: "partner", href: "/production-runs", load: runsAwaitingCount },
  { key: "runs-with-partner", label: "Runs with a partner", side: "partner", href: "/production-runs", load: runsWithPartner },
  { key: "design-orders-unpaid", label: "Design orders not paid", side: "customer", href: "/design-orders", load: designOrdersAwaitingBuyer },
  { key: "quotes-waiting", label: "Quotes & briefs with buyers", side: "customer", href: "/quotes", load: quotesAwaitingBuyer },
  { key: "balances-due", label: "Balances to collect", side: "customer", href: null, load: balancesDue },
]

const SIDE_LABEL = { us: "on us", partner: "on a partner", customer: "on a customer" } as const

/** PURE: the board from each bucket's outcome. Exported for the unit spec. */
export const buildPendingWorkGraph = (
  outcomes: Array<{ bucket: Pick<Bucket, "key" | "label" | "side" | "href">; result?: BucketResult; error?: string }>
): Graph => {
  const builder = new GraphBuilder("queue")
  let waiting = 0
  let failed = 0
  // Notes pinned to a box show on that box too, so the note is seen where the work is.
  const notesOnBox: Record<string, number> = Object.assign({}, ...outcomes.map((o) => o.result?.byBox ?? {}))
  const notesSuffix = (key: string) => {
    const n = notesOnBox[key] ?? 0
    return n ? ` · ${n} note${n === 1 ? "" : "s"}` : ""
  }
  for (const { bucket, result, error } of outcomes) {
    const node: GraphNode = error
      ? {
          key: bucket.key,
          type: "pending_bucket",
          label: bucket.label,
          // The count is unknown, so the sublabel must say so — it is what the
          // canvas draws in place of the number.
          sublabel: `could not be read: ${error.slice(0, 80)}`,
          state: "absent",
          count: 0,
          status: "error",
          href: bucket.href,
          props: [{ key: "waiting", value: SIDE_LABEL[bucket.side] }],
          action: null,
        }
      : {
          key: bucket.key,
          type: "pending_bucket",
          label: bucket.label,
          // 🔑 sublabel HIDES the count on the canvas — so it carries the count.
          sublabel: `${result!.count}${result!.summary ? ` · ${result!.summary}` : ""}${notesSuffix(bucket.key)}`,
          state: result!.count > 0 ? "present" : "derived",
          count: result!.count,
          status: SIDE_LABEL[bucket.side],
          href: bucket.href,
          props: [
            { key: "waiting", value: SIDE_LABEL[bucket.side] },
            { key: "count", value: String(result!.count) },
          ],
          action: null,
        }
    if (error) failed++
    else waiting += result!.count
    builder.push(node, {
      label: SIDE_LABEL[bucket.side],
      state: node.state,
      reason: error ? "the reader for this box failed" : result!.count ? null : "nothing waiting",
    })
  }
  return builder.build({
    key: "queue",
    type: "queue",
    label: "Pending work",
    sublabel: `${waiting} waiting across ${outcomes.length - failed} boxes${failed ? `, ${failed} could not be read` : ""}`,
    state: "present",
    count: waiting,
    status: null,
    href: null,
    props: [
      { key: "waiting", value: String(waiting) },
      ...(failed ? [{ key: "unreadable boxes", value: String(failed) }] : []),
    ],
    action: null,
  })
}

const settle = async (bucket: Bucket, ctx: SpineContext) => {
  try {
    return { bucket, result: await bucket.load(ctx) }
  } catch (e: any) {
    return { bucket, error: String(e?.message ?? e) }
  }
}

export const resolvePendingWork = async (ctx: SpineContext): Promise<Graph> =>
  buildPendingWorkGraph(await Promise.all(PENDING_WORK_BUCKETS.map((b) => settle(b, ctx))))

/** The drawer for one box: that bucket's records, read fresh. */
export const pendingWorkItems = async (ctx: SpineContext, nodeKey: string): Promise<NodeItem[]> => {
  const bucket = PENDING_WORK_BUCKETS.find((b) => b.key === nodeKey)
  if (!bucket) return []
  return (await bucket.load(ctx)).items
}
