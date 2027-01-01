import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { resolvePartnerHomeLocationById } from "../api/partners/lib/partner-home-location"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { resolveInventoryOrderDestination } from "../workflows/inventory_orders/lib/order-destination"
import { sendPartnerText } from "../workflows/whatsapp/send-partner-text"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { syncRunMaterialReservationsSafely } from "./run-material-reservations"

/**
 * #3062 slice 3 — a producer buys material from a supplier and has it
 * delivered STRAIGHT to a maker working one of the producer's jobs
 * (sila buys Woven's silk; Woven ships it to maker B; maker B makes the piece).
 *
 * Before this, the purchase could only go to the producer's own warehouse,
 * and a second hop (`material-handoffs`) carried it on to the maker.
 *
 * - The order's destination is the MAKER's warehouse, resolved here from the
 *   maker's partner record, never from the request body.
 * - Only a maker on an OPEN run of the producer's own design qualifies.
 * - The producer stays the buyer and owner: they pay the supplier on the usual
 *   purchase bill, and the order carries `deliver_to_partner_id` and
 *   `for_production_run_id` (typed columns).
 * - The maker counts it in on their ordinary "Incoming deliveries" screen
 *   (its destination is their warehouse). Once counted, the material is set
 *   aside for that run exactly like material the producer lent by hand: the
 *   run's material reconciler sees it as a loan to the run.
 */

/** Runs a maker can still use material on. */
export const OPEN_JOB_RUN_STATUSES = new Set(["approved", "sent_to_partner", "in_progress"])

export type MakerJobRunRow = {
  id: string
  design_id?: string | null
  partner_id?: string | null
  status?: string | null
  parent_run_id?: string | null
  metadata?: Record<string, any> | null
  created_at?: string | Date | null
}

/**
 * PURE — the maker's open run on the producer's design that a delivery is
 * for. `parentPartnerById` maps a parent run id to its partner (a run under
 * the producer's own parent run is the producer's job too).
 *
 * Throws a plain-words error when there is no such run, or when there are
 * several and the caller did not say which.
 */
export function pickMakerJobRun(args: {
  runs: MakerJobRunRow[]
  parentPartnerById: Record<string, string | null | undefined>
  producerId: string
  makerId: string
  designId: string
  runId?: string | null
}): MakerJobRunRow {
  const isProducersJob = (r: MakerJobRunRow) =>
    r.metadata?.producer_partner_id === args.producerId ||
    (!!r.parent_run_id && args.parentPartnerById[r.parent_run_id] === args.producerId)

  const mine = args.runs.filter(
    (r) =>
      r.design_id === args.designId &&
      r.partner_id === args.makerId &&
      r.partner_id !== args.producerId &&
      isProducersJob(r)
  )
  const open = mine.filter((r) => OPEN_JOB_RUN_STATUSES.has(String(r.status)))
  if (args.runId) {
    const hit = open.find((r) => r.id === args.runId)
    if (hit) return hit
    if (mine.some((r) => r.id === args.runId)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "That job is finished or cancelled, so it can take no more material."
      )
    }
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "That maker has no job of yours on this design.")
  }
  if (!open.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      mine.length
        ? "That maker's job on this design is finished or cancelled, so it can take no more material."
        : "That maker has no open job of yours on this design. Material can only be sent to a maker who is working your job (pay the job first if it is waiting)."
    )
  }
  if (open.length > 1) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `That maker has ${open.length} open jobs of yours on this design. Say which one with deliver_to.run_id (${open
        .map((r) => r.id)
        .join(", ")}).`
    )
  }
  return open[0]
}

export type MakerDestination = {
  run_id: string
  maker_partner_id: string
  maker_name: string | null
  location_id: string
}

/** The maker's warehouse and the run a supplier delivery is for. Throws in plain words. */
export async function resolveMakerJobDestination(
  container: any,
  input: { producerId: string; designId: string; makerId: string; runId?: string | null }
): Promise<MakerDestination> {
  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const runs = (await runService.listProductionRuns(
    { design_id: input.designId, partner_id: input.makerId },
    { take: null }
  )) as MakerJobRunRow[]

  const parentIds = Array.from(new Set(runs.map((r) => r.parent_run_id).filter(Boolean))) as string[]
  const parentPartnerById: Record<string, string | null> = {}
  if (parentIds.length) {
    const parents = (await runService.listProductionRuns(
      { id: parentIds },
      { select: ["id", "partner_id"], take: null }
    )) as Array<{ id: string; partner_id: string | null }>
    for (const p of parents) parentPartnerById[p.id] = p.partner_id
  }

  const run = pickMakerJobRun({
    runs,
    parentPartnerById,
    producerId: input.producerId,
    makerId: input.makerId,
    designId: input.designId,
    runId: input.runId ?? null,
  })

  // The same rule the maker's own "Incoming deliveries" screen uses, so the
  // delivery is on their screen and theirs to count in.
  const { location_id } = await resolvePartnerHomeLocationById(container, input.makerId)
  if (!location_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The maker has no single warehouse address on file, so we cannot tell the supplier where to ship. Ask JYT support to set it."
    )
  }

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: input.makerId } })
  return {
    run_id: run.id,
    maker_partner_id: input.makerId,
    maker_name: data?.[0]?.name ?? null,
    location_id,
  }
}

/**
 * One create at a time per producer and job. A double tap waits for the first,
 * then finds the order it made (same supplier, same run, same lines, still
 * unpaid, made in the last two minutes) and returns that instead of a second.
 */
export const DUPLICATE_WINDOW_MS = 2 * 60 * 1000

export type PurchaseLineKey = { inventory_item_id: string; quantity: number; price: number }

/** PURE — the same lines, in any order. */
export function sameLines(a: PurchaseLineKey[], b: PurchaseLineKey[]): boolean {
  const key = (l: PurchaseLineKey) => `${l.inventory_item_id}|${Number(l.quantity)}|${Number(l.price)}`
  const ka = a.map(key).sort()
  const kb = b.map(key).sort()
  return ka.length === kb.length && ka.every((k, i) => k === kb[i])
}

export async function withSupplierToMakerCreateLock<T>(
  container: any,
  producerId: string,
  runId: string,
  fn: () => Promise<T>
): Promise<T> {
  const locking: any = container.resolve(Modules.LOCKING)
  return locking.execute(`supplier-to-maker:${producerId}:${runId}`, fn, { timeout: 15 })
}

export async function findRecentDuplicatePurchase(
  container: any,
  input: {
    producerId: string
    supplierId: string
    runId: string
    lines: PurchaseLineKey[]
    now?: number
  }
): Promise<string | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "status",
      "created_at",
      "supplier_partner_id",
      "orderlines.quantity",
      "orderlines.price",
      "orderlines.inventory_items.id",
    ],
    filters: {
      buyer_partner_id: input.producerId,
      for_production_run_id: input.runId,
      status: "Pending",
    },
  })
  const now = input.now ?? Date.now()
  for (const o of (data ?? []) as any[]) {
    if (o.supplier_partner_id !== input.supplierId) continue
    if (now - new Date(o.created_at).getTime() > DUPLICATE_WINDOW_MS) continue
    const lines = ((o.orderlines ?? []) as any[]).map((l) => ({
      inventory_item_id: String((l.inventory_items ?? [])[0]?.id ?? ""),
      quantity: Number(l.quantity),
      price: Number(l.price),
    }))
    if (sameLines(lines, input.lines)) return String(o.id)
  }
  return null
}

/** The admin feed, where a human looks. Never throws. */
async function alertAdminFeed(container: any, title: string, description: string) {
  try {
    const notifications: any = container.resolve(Modules.NOTIFICATION)
    await notifications.createNotifications([{ to: "", channel: "feed", template: "admin-ui", data: { title, description } }])
  } catch {
    /* best-effort */
  }
}

const portal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")

/** This maker's job on the bill a purchase was clubbed onto; a live one first. */
async function jobOnSameBill(container: any, billId: string | null | undefined, makerId: string) {
  if (!billId) return null
  const jobs: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs(
    { bill_id: billId, maker_partner_id: makerId },
    { take: null }
  )
  return jobs.find((j) => j.status !== "cancelled") ?? jobs[0] ?? null
}

/**
 * One price for the finished design: the purchases on a job's bill were bought
 * before the maker had a run. Now that the job is with them, tie each purchase
 * to that run, and set aside what the maker already counted in. Safe to
 * repeat; never throws (the job has gone out either way).
 */
export async function tieBillOrdersToJobs(container: any, billId: string): Promise<string[]> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const tied: string[] = []
  try {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const jobs: any[] = (await svc.listPurchaseBillJobs({ bill_id: billId, status: "sent" }, { take: null })).filter(
      (j: any) => j.production_run_id
    )
    if (!jobs.length) return tied
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    for (const job of jobs) {
      const { rows } = await pg.raw(
        `update inventory_orders set for_production_run_id = ?, updated_at = now()
          where bill_id = ? and deliver_to_partner_id = ? and origin_location_id is not null
            and for_production_run_id is null and cancelled_at is null and deleted_at is null
          returning id`,
        [job.production_run_id, billId, job.maker_partner_id]
      )
      if (!rows.length) continue
      tied.push(...rows.map((r: any) => r.id))
      await syncRunMaterialReservationsSafely(container, job.production_run_id, "supplier-to-maker-job-started")
    }
  } catch (e: any) {
    logger?.error?.(`[supplier-to-maker] bill=${billId}: purchases could not be tied to the maker's run: ${e?.message ?? e}`)
  }
  return tied
}

async function orderFacts(container: any, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "status",
      "buyer_partner_id",
      "supplier_partner_id",
      "deliver_to_partner_id",
      "for_production_run_id",
      "drop_design_id",
      "bill.id",
      "orderlines.id",
      "orderlines.quantity",
      "orderlines.line_fulfillments.quantity_delta",
    ],
    filters: { id: orderId },
  })
  const o = data?.[0]
  if (!o?.deliver_to_partner_id) return null
  // Bought on one bill with the maker's job: paid, but the job has not gone out yet.
  let job = o.for_production_run_id ? null : await jobOnSameBill(container, o.bill?.id, o.deliver_to_partner_id)
  // Pointed at a maker whose accepted job (on any bill) has not started yet.
  if (!o.for_production_run_id && !job && o.drop_design_id) {
    const jobs: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs(
      { design_id: o.drop_design_id, maker_partner_id: o.deliver_to_partner_id, status: ["awaiting_payment", "sent"] },
      { take: 1 }
    )
    job = jobs[0] ?? null
  }
  if (!o.for_production_run_id && !job) return null
  const ids = [o.supplier_partner_id, o.deliver_to_partner_id].filter(Boolean)
  const { data: partners } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: ids } })
  const name = (id: string) => (partners ?? []).find((p: any) => p.id === id)?.name ?? null
  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = o.for_production_run_id
    ? await runService.retrieveProductionRun(o.for_production_run_id).catch(() => null)
    : null
  let designName: string | null = null
  const designId = run?.design_id ?? job?.design_id
  if (designId) {
    const { data: designs } = await query.graph({ entity: "design", fields: ["id", "name"], filters: { id: designId } })
    designName = designs?.[0]?.name ?? null
  }
  const received = ((o.orderlines ?? []) as any[]).reduce(
    (s, l) => s + ((l.line_fulfillments ?? []) as any[]).reduce((t, f) => t + (Number(f?.quantity_delta) || 0), 0),
    0
  )
  const ordered = ((o.orderlines ?? []) as any[]).reduce((s, l) => s + (Number(l.quantity) || 0), 0)
  return {
    order: o,
    run,
    /** The job on the same bill is paid for but has not gone to the maker yet. */
    job_waiting: job?.status === "awaiting_payment",
    supplier_name: name(o.supplier_partner_id) || "the supplier",
    maker_name: name(o.deliver_to_partner_id) || "the maker",
    design_name: designName || "your job",
    received: Math.round(received * 1000) / 1000,
    ordered: Math.round(ordered * 1000) / 1000,
  }
}

/**
 * The paid order has gone to the supplier: the maker hears the material is on
 * its way to them. Once per order (notification idempotency key, WhatsApp
 * once per context). Never throws.
 */
export async function notifyMakerFabricComing(container: any, orderId: string): Promise<void> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const f = await orderFacts(container, orderId)
    if (!f) return
    const url = `/orders/incoming/${orderId}/receive`
    const text = `Fabric is coming to you from ${f.supplier_name} for "${f.design_name}". Count it in when it arrives.`
    await createPartnerNotification(container, {
      partner_id: f.order.deliver_to_partner_id,
      title: "Fabric is coming to you",
      description: text,
      url,
      resource_type: "inventory_order",
      resource_id: orderId,
      trigger_type: "supplier_to_maker_coming",
      idempotency_key: `supplier_to_maker_coming:${orderId}`,
    } as any).catch(() => null)
    await sendPartnerText(container, {
      partner_id: f.order.deliver_to_partner_id,
      context_type: "supplier_to_maker_coming",
      context_id: orderId,
      compose: ({ greet_name }) => `Namaste ${greet_name}, ${text} ${portal()}${url}`,
    }).catch(() => null)
  } catch (e: any) {
    logger?.warn?.(`[supplier-to-maker] ${orderId}: maker could not be told the fabric is coming: ${e?.message ?? e}`)
  }
}

/**
 * The maker counted a supplier delivery in. Set the material aside for the
 * run, and tell the producer, once per count (keyed by what has been counted
 * so far). A run that is no longer open gets no hold: the producer and JYT
 * are told the fabric is at the maker with no job to use it. Never throws.
 */
export async function afterSupplierToMakerReceipt(container: any, orderId: string): Promise<{ held: boolean } | null> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    // Pointed at this maker before their job had a run: it takes the run now.
    await (require("./purchase-drop") as typeof import("./purchase-drop")).tieDropOrderAtReceipt(container, orderId)
    const f = await orderFacts(container, orderId)
    if (!f) return null
    const runOpen = !!f.run && OPEN_JOB_RUN_STATUSES.has(String(f.run.status))
    if (f.run) {
      await syncRunMaterialReservationsSafely(container, f.run.id, "supplier-to-maker-received")
    }
    const url = `/orders/purchases/${orderId}`
    const counted = `${f.received} of ${f.ordered}`
    const useful = runOpen || f.job_waiting
    const description = f.job_waiting
      ? `${f.maker_name} counted in ${counted} from ${f.supplier_name} for "${f.design_name}". It is kept for their job, which starts once the rest of the fabric is there.`
      : runOpen
      ? `${f.maker_name} counted in ${counted} from ${f.supplier_name} for "${f.design_name}". It is set aside for their job.`
      : `${f.maker_name} counted in ${counted} from ${f.supplier_name} for "${f.design_name}", but that job is ${String(
          f.run?.status ?? "gone"
        ).replace(/_/g, " ")}. The fabric is at the maker with no job to use it: point it at another job or ask JYT to bring it back.`
    await createPartnerNotification(container, {
      partner_id: f.order.buyer_partner_id,
      title: useful ? "Your fabric reached the maker" : "Fabric reached a maker whose job has ended",
      description,
      url,
      resource_type: "inventory_order",
      resource_id: orderId,
      trigger_type: "supplier_to_maker_received",
      idempotency_key: `supplier_to_maker_received:${orderId}:${f.received}`,
    } as any).catch(() => null)
    if (!useful) {
      await alertAdminFeed(
        container,
        "Supplier fabric at a maker with no open job",
        `Order ${orderId}: ${f.maker_name} counted in ${counted} for run ${f.order.for_production_run_id}, which is ${String(
          f.run?.status ?? "missing"
        )}. The producer's fabric is at the maker with nothing holding it; move it or re-point it.`
      )
    }
    return { held: runOpen }
  } catch (e: any) {
    logger?.warn?.(`[supplier-to-maker] ${orderId}: after-receipt step failed: ${e?.message ?? e}`)
    return null
  }
}

/**
 * What a supplier is told about where a delivered-to-maker order goes: the
 * maker's name and city (the courier label still carries the warehouse's own
 * address). Null for any other order. Never throws.
 */
export async function supplierShipTo(
  container: any,
  order: { id: string; deliver_to_partner_id?: string | null }
): Promise<{ name: string | null; city: string | null; is_maker: true } | null> {
  if (!order?.deliver_to_partner_id) return null
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "name"],
      filters: { id: order.deliver_to_partner_id },
    })
    const locationId = await resolveInventoryOrderDestination(container, order.id)
    let city: string | null = null
    if (locationId) {
      const { data: locs } = await query.graph({
        entity: "stock_location",
        fields: ["id", "address.city"],
        filters: { id: locationId },
      })
      city = locs?.[0]?.address?.city ?? null
    }
    return { name: partners?.[0]?.name ?? null, city, is_maker: true }
  } catch {
    return { name: null, city: null, is_maker: true }
  }
}

/**
 * The supplier has sent the cloth to the maker: the producer hears it is on
 * its way. Once per order. Never throws.
 */
export async function notifyProducerSupplierSent(container: any, orderId: string): Promise<void> {
  try {
    const f = await orderFacts(container, orderId)
    if (!f) return
    await createPartnerNotification(container, {
      partner_id: f.order.buyer_partner_id,
      title: "Your fabric is on its way to the maker",
      description: `${f.supplier_name} has sent your fabric for "${f.design_name}" to ${f.maker_name}. We will tell you when they count it in.`,
      url: `/orders/purchases/${orderId}`,
      resource_type: "inventory_order",
      resource_id: orderId,
      trigger_type: "supplier_to_maker_sent",
      idempotency_key: `supplier_to_maker_sent:${orderId}`,
    } as any).catch(() => null)
  } catch {
    /* best-effort */
  }
}
