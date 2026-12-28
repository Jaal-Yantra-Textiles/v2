/**
 * #3062 slice 4 — production over the link (INSTANCE side).
 *
 * The store's partner runs its production on JYT: the `/partners/production/*`
 * routes here forward to JYT's `/link/production/*` with a fresh signed link
 * token per call (`linkRequest`). Nothing about the making or the maker's pay
 * lives on the store. The store keeps a mirror (`network_production_job`) of
 * each job it started, so it can say where things stand without asking JYT,
 * tie a job to a buyer order, and tell that buyer.
 *
 * The 10-minute link job calls `syncProductionJobs`: it reads JYT's status for
 * every job, writes what changed and emits
 *   - `production.status_changed` for every change,
 *   - `production.quality_check_due` when the maker's work waits for the check,
 *   - `production.goods_shipped` when the maker sent the pieces,
 *   - `production.goods_received` when they arrived.
 */
import { randomUUID } from "node:crypto"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { JYT_NETWORK_MODULE } from "../modules/jyt_network"
import { isLinkConfigured, JytLinkError, linkRequest } from "./jyt-link"
import { tellBuyerInProduction } from "./jyt-production-buyer-email"

export const PRODUCTION_EVENTS = {
  STATUS_CHANGED: "production.status_changed",
  QUALITY_CHECK_DUE: "production.quality_check_due",
  GOODS_SHIPPED: "production.goods_shipped",
  GOODS_RECEIVED: "production.goods_received",
} as const

/**
 * Only where the link is set up (a dedicated store: JYT itself never holds a
 * link key) and only for the store's own partner.
 */
export function assertStoreProducer(actorId: string | null | undefined) {
  if (!isLinkConfigured()) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Production through JYT is not set up on this store")
  }
  if (!actorId || actorId !== process.env.JYT_LINK_PARTNER_ID) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found")
  }
}

/** Run a link call and answer with JYT's status and body, as if JYT had answered. */
export async function relayLink(res: any, call: () => Promise<any>, okStatus = 200) {
  try {
    res.status(okStatus).json(await call())
  } catch (e: any) {
    if (e instanceof JytLinkError) {
      const status = e.status >= 400 && e.status < 600 ? e.status : 502
      res.status(status).json(e.body ?? { type: "jyt_link_error", message: e.message })
      return
    }
    throw e
  }
}

/** PURE — which events a change of state fires, in order. */
export function productionEventsFor(from: string | null, to: string): string[] {
  if (from === to) return []
  const out: string[] = [PRODUCTION_EVENTS.STATUS_CHANGED]
  if (to === "awaiting_check") out.push(PRODUCTION_EVENTS.QUALITY_CHECK_DUE)
  if (to === "shipped") out.push(PRODUCTION_EVENTS.GOODS_SHIPPED)
  if (to === "received") {
    // A sync can jump from checked straight to received (both inside 10 minutes).
    if (from !== "shipped") out.push(PRODUCTION_EVENTS.GOODS_SHIPPED)
    out.push(PRODUCTION_EVENTS.GOODS_RECEIVED)
  }
  return out
}

async function mirrorRow(container: any, referenceId: string) {
  const svc: any = container.resolve(JYT_NETWORK_MODULE)
  const [row] = await svc.listNetworkProductionJobs({ reference_id: referenceId }, { take: 1 })
  return row ?? null
}

/** Write (or add to) the store's mirror of one job. */
export async function rememberProductionJob(
  container: any,
  input: { reference_id: string; design_id?: string | null; request_id?: string | null; order_id?: string | null }
) {
  const svc: any = container.resolve(JYT_NETWORK_MODULE)
  const row = await mirrorRow(container, input.reference_id)
  const patch: Record<string, any> = {}
  for (const k of ["design_id", "request_id", "order_id"] as const) {
    if (input[k] !== undefined && input[k] !== null) patch[k] = input[k]
  }
  if (row) {
    if (Object.keys(patch).length) await svc.updateNetworkProductionJobs({ id: row.id, ...patch })
    return mirrorRow(container, input.reference_id)
  }
  return svc.createNetworkProductionJobs({ reference_id: input.reference_id, ...patch })
}

/**
 * Send an estimate request to JYT and remember it here. The store picks the
 * reference (or a fresh one); `order_id` stays on the store and is never sent.
 */
export async function sendProductionRequest(container: any, body: Record<string, any>) {
  const { order_id, ...rest } = body ?? {}
  const reference_id = String(rest.reference_id || `req_${randomUUID()}`)
  const out: any = await linkRequest("/link/production/estimate-requests", { body: { ...rest, reference_id } })
  await rememberProductionJob(container, {
    reference_id,
    design_id: out?.estimate_request?.design_id ?? rest.design_id ?? null,
    request_id: out?.estimate_request?.id ?? null,
    order_id: order_id ?? null,
  })
  return { ...out, reference_id }
}

/** Tie a job to a buyer order on this store (or untie it with null). */
export async function linkJobToOrder(container: any, referenceId: string, orderId: string | null) {
  const svc: any = container.resolve(JYT_NETWORK_MODULE)
  const row = await mirrorRow(container, referenceId)
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Production job not found")
  if (orderId) {
    const orders: any = container.resolve(Modules.ORDER)
    const order = await orders.retrieveOrder(orderId).catch(() => null)
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
  }
  await svc.updateNetworkProductionJobs({ id: row.id, order_id: orderId })
  // Tied after the maker started: the "in production" moment has passed, so
  // tell this buyer now (once per order; a buyer already told is not told again).
  if (orderId && MAKER_STEPS.includes(row.state)) {
    await tellBuyerInProduction(container, referenceId, orderId)
  }
  return mirrorRow(container, referenceId)
}

export async function listProductionMirror(container: any) {
  const svc: any = container.resolve(JYT_NETWORK_MODULE)
  return svc.listNetworkProductionJobs({}, { take: 200, order: { created_at: "DESC" } })
}

type StatusJob = {
  reference_id: string
  design_id?: string | null
  request_id?: string | null
  state: string
  job_id?: string | null
  bill_id?: string | null
  maker?: { id?: string; name?: string | null } | null
  maker_run?: { id?: string } | null
}

export type ProductionSyncDeps = {
  fetchStatus?: () => Promise<{ jobs: StatusJob[] }>
  emit?: (events: Array<{ name: string; data: Record<string, any> }>) => Promise<void>
  now?: () => Date
}

/**
 * Read JYT's status for every job and write what changed. Jobs JYT knows that
 * the store has no row for (started before the mirror existed, or a lost
 * answer) are added. A no-op where the link is not set up (JYT itself).
 */
/** The store's own states beyond JYT's: the job no longer comes back from JYT at all. */
export const GONE_ON_JYT = "gone_on_jyt"

/** After the maker has the job, the steps only move forward (rework may go back to a check). */
const MAKER_STEPS = ["with_maker", "awaiting_check", "rework", "checked", "shipped", "received"]

/**
 * PURE — should a sync move the mirror from `from` to `to`?
 *  - a step backwards once the maker has the job (shipped → with_maker) is a stale
 *    or out-of-order read: recorded, never applied, no events refired;
 *  - `rework` may go anywhere (the maker redoes, then it is checked again);
 *  - a move back to before payment is a new round (the store withdrew): applied;
 *  - `cancelled` and `gone_on_jyt` always apply.
 */
export function isProductionRegression(from: string | null, to: string): boolean {
  if (!from || from === to) return false
  if (to === "cancelled" || to === GONE_ON_JYT) return false
  if (from === "rework") return false
  const a = MAKER_STEPS.indexOf(from)
  const b = MAKER_STEPS.indexOf(to)
  return a >= 0 && b >= 0 && b < a
}

const STATUS_PAGE = 200
const TERMINAL = new Set(["cancelled", GONE_ON_JYT])
/**
 * Answers in a row that must miss a job before the store calls it gone. One
 * miss (a cold read, one design's view failing) is unknown, not gone; with the
 * 10-minute sync, 3 misses is half an hour of JYT not showing it.
 */
export const GONE_AFTER_MISSES = 3

export async function syncProductionJobs(container: any, deps: ProductionSyncDeps = {}) {
  if (!isLinkConfigured()) return { skipped: true, changed: [] as any[] }
  const locking: any = container.resolve(Modules.LOCKING)
  // One sync at a time: two at once (the job and a "sync now" tap) must not both see the change.
  return locking.execute("jyt-production-sync", () => syncProductionJobsLocked(container, deps), { timeout: 120 })
}

async function syncProductionJobsLocked(container: any, deps: ProductionSyncDeps) {
  const svc: any = container.resolve(JYT_NETWORK_MODULE)
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const fetchStatus = deps.fetchStatus ?? (() => linkRequest(`/link/production/status?limit=${STATUS_PAGE}`))
  const emit =
    deps.emit ??
    (async (events) => {
      if (!events.length) return
      const bus: any = container.resolve(Modules.EVENT_BUS)
      await bus.emit(events)
    })
  const now = deps.now ?? (() => new Date())

  const status = await fetchStatus()
  const jobs: any[] = status?.jobs ?? []
  const changed: Array<{ reference_id: string; from: string | null; to: string }> = []
  const ignored: Array<{ reference_id: string; from: string | null; to: string }> = []

  /**
   * Move one row's state only if it is still what we read: a second writer
   * loses, and owes nothing. The events the move owes go into the row's outbox
   * in the SAME update, so they cannot be lost between the move and the emit.
   * `eventsFrom` is the step the events are judged from (a job back from gone
   * is judged from where it was, so it never re-announces a step).
   */
  const moveState = async (
    row: any,
    from: string | null,
    to: string,
    extra: Record<string, any>,
    opts: { eventsFrom?: string | null; set?: Record<string, any> } = {}
  ) => {
    const eventsFrom = opts.eventsFrom === undefined ? from : opts.eventsFrom
    const owed = productionEventsFor(eventsFrom, to).map((name) => ({
      name,
      data: { reference_id: row.reference_id, from: eventsFrom, to, ...extra },
    }))
    const set = opts.set ?? {}
    const cols = Object.keys(set)
    const won = await pg.raw(
      `update network_production_job
          set state = ?, state_changed_at = ?, updated_at = now(),
              pending_events = case when ?::jsonb = '[]'::jsonb then pending_events
                                    else coalesce(pending_events, '[]'::jsonb) || ?::jsonb end
              ${cols.map((c) => `, "${c}" = ?`).join("")}
        where id = ? and state is not distinct from ? and deleted_at is null returning id`,
      [to, now(), JSON.stringify(owed), JSON.stringify(owed), ...cols.map((c) => set[c]), row.id, from]
    )
    if (!(won?.rows ?? []).length) return false
    changed.push({ reference_id: row.reference_id, from, to })
    return true
  }

  /** JYT's answer did not show this job. Gone only after GONE_AFTER_MISSES in a row. */
  const missed = async (row: any) => {
    if (TERMINAL.has(row.state)) return
    const misses = Number(row.missing_count ?? 0) + 1
    if (misses < GONE_AFTER_MISSES) {
      await svc.updateNetworkProductionJobs({ id: row.id, missing_count: misses })
      return
    }
    await moveState(
      row,
      row.state ?? null,
      GONE_ON_JYT,
      { design_id: row.design_id ?? null, job_id: row.job_id ?? null, maker_run_id: row.maker_run_id ?? null },
      { set: { missing_count: misses, state_before_gone: row.state ?? null } }
    )
  }

  const seen = new Set<string>()
  for (const job of jobs) {
    if (!job?.reference_id) continue
    seen.add(job.reference_id)
    let row = await mirrorRow(container, job.reference_id)
    if (!row) {
      row = await svc.createNetworkProductionJobs({ reference_id: job.reference_id }).catch(async (e: any) => {
        const again = await mirrorRow(container, job.reference_id)
        if (again) return again
        throw e
      })
    }
    const from: string | null = row.state ?? null
    const patch: Record<string, any> = {
      design_id: job.design_id ?? row.design_id ?? null,
      request_id: job.request_id ?? row.request_id ?? null,
      job_id: job.job_id ?? null,
      bill_id: job.bill_id ?? null,
      maker_run_id: job.maker_run?.id ?? null,
      maker_name: job.maker?.name ?? null,
      synced_at: now(),
      last_error: null,
    }

    // JYT answered the reference but could not show its request: a miss, not (yet) gone.
    if (job.request === null && job.request_id) {
      await svc.updateNetworkProductionJobs({ id: row.id, synced_at: now() })
      await missed(row)
      continue
    }

    const to: string = job.state
    patch.missing_count = 0
    const extra = { design_id: patch.design_id, job_id: patch.job_id, maker_run_id: patch.maker_run_id }

    // Back from gone: judged from where it was before, so steps already announced stay announced.
    if (from === GONE_ON_JYT) {
      const was: string | null = row.state_before_gone ?? null
      await svc.updateNetworkProductionJobs({ id: row.id, ...patch })
      if (was && isProductionRegression(was, to)) {
        ignored.push({ reference_id: job.reference_id, from: was, to })
        await moveState(row, from, was, extra, { eventsFrom: was, set: { state_before_gone: null } })
      } else {
        await moveState(row, from, to, extra, { eventsFrom: was, set: { state_before_gone: null } })
      }
      continue
    }

    if (from !== to && isProductionRegression(from, to)) {
      ignored.push({ reference_id: job.reference_id, from, to })
      patch.metadata = { ...(row.metadata ?? {}), ignored_regression: { from, to, at: now().toISOString() } }
    }
    await svc.updateNetworkProductionJobs({ id: row.id, ...patch })
    if (from !== to && !isProductionRegression(from, to)) {
      await moveState(row, from, to, extra)
    }
  }

  // A job a complete list does not show is a miss. Only judged on a complete
  // list: with a full page, an old job may simply be past the end.
  if (Array.isArray(status?.jobs) && jobs.length < STATUS_PAGE) {
    const mirror: any[] = await svc.listNetworkProductionJobs({}, { take: 5000 })
    for (const row of mirror) {
      if (seen.has(row.reference_id) || TERMINAL.has(row.state) || !row.request_id) continue
      await missed(row)
    }
  }

  // Deliver every owed event: this sync's, and any an earlier emit failed to
  // deliver. The outbox is cleared only after the bus took them, so each step's
  // events go out once. The order a row is tied to NOW goes with them.
  const owing = await pg.raw(
    `select id, order_id, pending_events from network_production_job
      where pending_events is not null and deleted_at is null order by state_changed_at nulls first, id`
  )
  const rows: any[] = owing?.rows ?? []
  const events: Array<{ name: string; data: Record<string, any> }> = []
  for (const r of rows) {
    const list = Array.isArray(r.pending_events) ? r.pending_events : []
    for (const e of list) events.push({ name: e.name, data: { ...(e.data ?? {}), order_id: r.order_id ?? null } })
  }
  let emit_error: string | null = null
  if (events.length) {
    try {
      await emit(events)
      await pg("network_production_job")
        .whereIn(
          "id",
          rows.map((r) => r.id)
        )
        .update({ pending_events: null, updated_at: pg.fn.now() })
    } catch (e: any) {
      emit_error = String(e?.message || e)
      const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
      logger.warn(`[jyt-production] ${events.length} event(s) not delivered, kept for the next sync: ${emit_error}`)
      await pg("network_production_job")
        .whereIn(
          "id",
          rows.map((r) => r.id)
        )
        .update({ last_error: `events not delivered: ${emit_error}`.slice(0, 500) })
    }
  }
  return {
    skipped: false,
    changed,
    ignored,
    events: emit_error ? [] : events.map((e) => e.name),
    ...(emit_error ? { emit_error, events_kept: events.length } : {}),
  }
}
