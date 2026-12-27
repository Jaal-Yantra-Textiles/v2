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
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { JYT_NETWORK_MODULE } from "../modules/jyt_network"
import { isLinkConfigured, JytLinkError, linkRequest } from "./jyt-link"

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
export async function syncProductionJobs(container: any, deps: ProductionSyncDeps = {}) {
  if (!isLinkConfigured()) return { skipped: true, changed: [] as any[] }
  const svc: any = container.resolve(JYT_NETWORK_MODULE)
  const fetchStatus = deps.fetchStatus ?? (() => linkRequest("/link/production/status"))
  const emit =
    deps.emit ??
    (async (events) => {
      if (!events.length) return
      const bus: any = container.resolve(Modules.EVENT_BUS)
      await bus.emit(events)
    })
  const now = deps.now ?? (() => new Date())

  const status = await fetchStatus()
  const changed: Array<{ reference_id: string; from: string | null; to: string }> = []
  const events: Array<{ name: string; data: Record<string, any> }> = []
  for (const job of status?.jobs ?? []) {
    if (!job?.reference_id) continue
    let row = await mirrorRow(container, job.reference_id)
    if (!row) row = await svc.createNetworkProductionJobs({ reference_id: job.reference_id })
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
    if (from !== job.state) {
      patch.state = job.state
      patch.state_changed_at = now()
      changed.push({ reference_id: job.reference_id, from, to: job.state })
      for (const name of productionEventsFor(from, job.state)) {
        events.push({
          name,
          data: {
            reference_id: job.reference_id,
            from,
            to: job.state,
            order_id: row.order_id ?? null,
            design_id: patch.design_id,
            job_id: patch.job_id,
            maker_run_id: patch.maker_run_id,
          },
        })
      }
    }
    await svc.updateNetworkProductionJobs({ id: row.id, ...patch })
  }
  await emit(events)
  return { skipped: false, changed, events: events.map((e) => e.name) }
}
