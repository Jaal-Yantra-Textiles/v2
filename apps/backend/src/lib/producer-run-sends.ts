import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { partnerOwnLocationIds, producerOnRun, retrieveRunForProducer } from "./producer-run-access"

/**
 * Where a maker may send a producer's job, how many pieces, and cancelling a
 * hop that never got booked (#3109 gaps). Shared by the partner transfer and
 * stage-handover routes, so both refuse the same things.
 */

type RunLike = {
  id: string
  partner_id?: string | null
  sub_partner_id?: string | null
  parent_run_id?: string | null
  quantity?: number | string | null
  produced_quantity?: number | string | null
  metadata?: Record<string, any> | null
}

/** Statuses that still count as pieces having left (or leaving) the maker. */
export const LIVE_OR_DONE_TRANSFER = new Set(["draft", "in_transit", "delivered"])

/**
 * The producer who hired the maker on this run, or null for an ordinary JYT
 * run: recorded on the run (an accepted estimate), or the partner of its
 * parent run when that is someone else.
 */
export async function producerOfRun(container: any, run: RunLike): Promise<string | null> {
  const own = producerOnRun(run)
  if (own) return own
  if (!run.parent_run_id) return null
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const parent: any = await runs.retrieveProductionRun(run.parent_run_id).catch(() => null)
  return parent?.partner_id && parent.partner_id !== run.partner_id ? parent.partner_id : null
}

/**
 * PURE: the most pieces that may leave the maker in total. What was made once
 * a count exists, else what was ordered; neither known → no cap (Infinity).
 */
export function sendablePieces(run: RunLike): number {
  const made = Number(run.produced_quantity)
  if (run.produced_quantity !== null && run.produced_quantity !== undefined && run.produced_quantity !== "" && Number.isFinite(made) && made >= 0) {
    return made
  }
  const ordered = Number(run.quantity)
  // Neither a count nor an order size on the run: unknown is not zero — no cap.
  return Number.isFinite(ordered) && ordered > 0 ? ordered : Number.POSITIVE_INFINITY
}

/**
 * PURE: refuse a send that would put more pieces on the road than the maker
 * has. `alreadySent` counts every hop not cancelled.
 */
export function assertWithinSendable(run: RunLike, alreadySent: number, quantity: number) {
  const cap = sendablePieces(run)
  const left = Math.max(0, cap - alreadySent)
  if (quantity > left) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      left === 0
        ? `All ${cap} piece${cap === 1 ? "" : "s"} of this job have already been sent.`
        : `Only ${left} more piece${left === 1 ? "" : "s"} of this job can be sent (${cap} made, ${alreadySent} already sent).`
    )
  }
}

export async function piecesAlreadySent(container: any, runId: string): Promise<number> {
  const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const rows: any[] = await service.listGoodsTransfers({ production_run_id: runId }, { take: 500 })
  return rows
    .filter((t) => LIVE_OR_DONE_TRANSFER.has(String(t.status)))
    .reduce((sum, t) => sum + (Number(t.quantity) || 0), 0)
}

/**
 * A maker sending a PRODUCER's job onwards (not a handover to the next stage,
 * which has its own route): when JYT set no destination, the pieces may only
 * go to one of the producer's own warehouses (ordinary JYT runs keep their
 * destination rule). Every partner send, on any run, is capped: all live hops
 * together never exceed the pieces made.
 */
export async function assertMakerSendAllowed(
  container: any,
  args: { run: RunLike; destination: { kind: string; locationId?: string; source?: string }; quantity: number }
) {
  const producer = await producerOfRun(container, args.run)
  if (producer && args.destination.kind === "location" && args.destination.source === "request") {
    const allowed = await partnerOwnLocationIds(container, producer)
    if (!args.destination.locationId || !allowed.includes(args.destination.locationId)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "This job's pieces can only go to the producer's own warehouse (or the next stage, through the stage handover). Ask the producer to set where they go."
      )
    }
  }
  // Every partner send: the sum of all live hops never exceeds what was made
  // (#3109; adversarial round 2 sent 60 from a run that made 6, and 6 twice).
  assertWithinSendable(args.run, await piecesAlreadySent(container, args.run.id), args.quantity)
}

/** The run's maker (or sub-partner) — anyone else is null. */
async function runForMaker(container: any, runId: string, partnerId: string) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  return run && (run.partner_id === partnerId || run.sub_partner_id === partnerId) ? run : null
}

/**
 * Cancel a hop that was never booked. The run's maker or its producer; a
 * booked or delivered hop is refused; a cancelled one answers as done.
 * Conditional: only a row still in `draft` flips, so a booking that lands
 * between the read and the write is never cancelled.
 */
export async function cancelDraftRunTransfer(
  container: any,
  args: { runId: string; transferId: string; partnerId: string }
) {
  const run =
    (await runForMaker(container, args.runId, args.partnerId)) ??
    (await retrieveRunForProducer(container, args.runId, args.partnerId))
  const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const transfer: any = await service.retrieveGoodsTransfer(args.transferId).catch(() => null)
  if (!transfer || transfer.production_run_id !== run.id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Goods transfer ${args.transferId} not found`)
  }
  if (transfer.status === "cancelled") {
    return { goods_transfer: transfer, message: "Already cancelled" }
  }
  if (transfer.status === "draft" && transfer.shipment_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This India Post parcel is with JYT, so only JYT can cancel it. Ask JYT."
    )
  }
  if (transfer.status !== "draft") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Only a hop that was never booked can be cancelled here — this one is "${transfer.status}". A booked waybill is cancelled with the courier; ask JYT support.`
    )
  }
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const won = await pg.raw(
    `update goods_transfer set status = 'cancelled', updated_at = now() where id = ? and status = 'draft' and shipment_id is null returning id`,
    [args.transferId]
  )
  if (!(won?.rows ?? []).length) {
    const now: any = await service.retrieveGoodsTransfer(args.transferId)
    if (now.status === "cancelled") return { goods_transfer: now, message: "Already cancelled" }
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This hop is now "${now.status}" and can no longer be cancelled here.`)
  }
  try {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    await runs.createProductionRunActivities({
      production_run_id: run.id,
      activity_type: "lifecycle_event",
      kind: "goods_transfer_cancelled",
      actor_type: "partner",
      actor_id: args.partnerId,
      partner_id: args.partnerId,
      channel: null,
      message_id: null,
      template_name: null,
      recipient: null,
      summary: `Planned transfer of ${transfer.quantity} unit${Number(transfer.quantity) === 1 ? "" : "s"} cancelled before booking`,
      payload: { goods_transfer_id: args.transferId, quantity: transfer.quantity },
      occurred_at: new Date(),
    })
  } catch {
    // Timeline row only; the cancellation is persisted.
  }
  return { goods_transfer: await service.retrieveGoodsTransfer(args.transferId), message: "Cancelled" }
}

/** A maker counts as stalled after this long with no change on their run (founder 2026-12-28: 10 days). */
export const STALL_DAYS = 10
const STALL_OPEN = new Set(["sent_to_partner", "in_progress"])

/**
 * PURE: has this run stalled? Open (sent or started) and untouched for
 * `STALL_DAYS`. `updated_at` moves on every start/finish/progress write.
 */
export function isStalled(run: { status?: string | null; updated_at?: string | Date | null }, now = new Date()) {
  if (!STALL_OPEN.has(String(run.status))) return false
  const at = run.updated_at ? new Date(run.updated_at).getTime() : NaN
  if (!Number.isFinite(at)) return false
  return now.getTime() - at >= STALL_DAYS * 24 * 60 * 60 * 1000
}

/**
 * The producer asks JYT to replace a stalled maker (#3109 gap, conservative
 * version, kept beside the producer's own swap): staff act from the admin
 * feed with the same swap (`swap-estimate-maker`). Nothing about the run
 * changes here.
 * Refused before `STALL_DAYS` of silence; asked once per run.
 */
export async function requestMakerReplacement(
  container: any,
  args: { runId: string; partnerId: string; reason: string; now?: Date }
) {
  const run: any = await retrieveRunForProducer(container, args.runId, args.partnerId)
  if (!isStalled(run, args.now)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      STALL_OPEN.has(String(run.status))
        ? `The maker can be replaced once the job has had no progress for ${STALL_DAYS} days.`
        : `This job is ${String(run.status).replace(/_/g, " ")}; there is no maker to replace.`
    )
  }
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const prior: any[] = await runs
    .listProductionRunActivities({ production_run_id: run.id, kind: "maker_replacement_requested" }, { take: 1 })
    .catch(() => [])
  if (prior.length) {
    return { requested: true, already: true, production_run_id: run.id }
  }
  await runs.createProductionRunActivities({
    production_run_id: run.id,
    activity_type: "lifecycle_event",
    kind: "maker_replacement_requested",
    actor_type: "partner",
    actor_id: args.partnerId,
    partner_id: args.partnerId,
    channel: null,
    message_id: null,
    template_name: null,
    recipient: null,
    summary: `Producer asked to replace the maker: ${args.reason}`.slice(0, 500),
    payload: { maker_partner_id: run.partner_id, reason: args.reason },
    occurred_at: new Date(),
  })
  try {
    const notifications: any = container.resolve("notification")
    await notifications.createNotifications([
      {
        to: "",
        channel: "feed",
        template: "admin-ui",
        data: {
          title: "Producer asks to replace a stalled maker",
          description: `Run ${run.id} has had no progress for ${STALL_DAYS}+ days. Reason: ${args.reason}. Swap the maker (POST /admin/production-runs/:id/swap-maker — the first maker is paid for what they made, the new one takes the rest at the agreed rate); the producer can also swap it themselves.`,
        },
      },
    ])
  } catch {
    // Feed post only; the request is recorded on the run's timeline.
  }
  return { requested: true, already: false, production_run_id: run.id }
}
