import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { resolvePartnerHomeLocationById } from "../api/partners/lib/partner-home-location"
import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { getInventoryOrderRoute, setInventoryOrderRoute } from "../workflows/inventory_orders/lib/repoint-route"
import { homeLocationCandidates } from "../workflows/production-runs/lib/partner-location"
import { sendPartnerText } from "../workflows/whatsapp/send-partner-text"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { syncRunMaterialReservationsSafely } from "./run-material-reservations"
import { OPEN_JOB_RUN_STATUSES, resolveMakerJobDestination } from "./supplier-to-maker"

/**
 * Buy now, choose the drop place later (founder, 2027-01-01).
 *
 * A producer's purchase is dropped at one of three places, a typed choice on
 * the order (`drop_choice`):
 *
 * - `own_warehouse`: one of the buyer's own warehouses
 * - `maker`: a maker on any stage of the design's plan (an accepted price
 *   or an open run), looked up here from the maker's own record
 * - `later`: paid for, place not chosen. The order has NO destination
 *   warehouse, so it is on nobody's "Incoming deliveries". The supplier is
 *   told to keep it ready and every ship action of theirs is refused.
 *
 * The place can change until the supplier's first ship action. That action
 * and a change both go through ONE conditional UPDATE on the order row, so
 * they cannot both win.
 *
 * The address is never taken from a request: only ids are, and each is
 * checked to be the buyer's own warehouse or a maker working the buyer's
 * design.
 */

export type DropChoice = "own_warehouse" | "maker" | "later"

/** The words a person reads. One place, so screens, tools and tests agree. */
export const DROP_WORDS = {
  already_sent:
    "The supplier has already sent this, so where it goes cannot be changed. Once it arrives you can send it on to a maker.",
  sending_now: "The supplier is sending this right now. Try again in a minute.",
  cancelled: "This purchase is cancelled.",
  not_your_maker: "That maker is not working on this design.",
  not_your_warehouse: "That warehouse is not yours.",
  needs_design: "Say which design this fabric is for, so you can choose one of its makers later.",
  no_design_for_maker: "This purchase is not for a design, so it can only go to your own warehouse.",
  hold_supplier:
    "You cannot ship this yet. The buyer has not chosen where it goes. We will tell you as soon as they do.",
  same_as_supplier: "That is the supplier's own warehouse. Choose another place.",
} as const

/** Statuses in which nothing has left the supplier. */
const BEFORE_SHIPPING = new Set(["Pending", "Processing"])

/** How long a ship action may run before a failed one stops blocking a change. */
export const SHIP_CLAIM_MS = 2 * 60 * 1000

export type DropOrderFacts = {
  status?: string | null
  cancelled_at?: Date | string | null
  drop_ship_started_at?: Date | string | null
}

/**
 * PURE: why the place of this purchase can no longer change, or null when
 * it can. `shipped` = any dispatch or courier booking exists for the order
 * (a partial one too: one order goes to one place).
 */
export function dropChangeRefusal(order: DropOrderFacts, shipped: boolean, now: Date = new Date()): string | null {
  if (order.cancelled_at || order.status === "Cancelled") return DROP_WORDS.cancelled
  if (shipped || !BEFORE_SHIPPING.has(String(order.status))) return DROP_WORDS.already_sent
  if (order.drop_ship_started_at && now.getTime() - new Date(order.drop_ship_started_at).getTime() < SHIP_CLAIM_MS) {
    return DROP_WORDS.sending_now
  }
  return null
}

/** PURE: may the supplier ship this order? Only a producer's purchase with no place chosen is held. */
export function supplierMayShip(order: { buyer_partner_id?: string | null; drop_choice?: string | null }): boolean {
  return !(order.buyer_partner_id && order.drop_choice === "later")
}

const DAY = 24 * 60 * 60 * 1000

/**
 * PURE: the reminder an undecided, paid purchase calls for now: one from
 * day 2 and a second from day 5 after the payment. Null before day 2, when it
 * is decided, cancelled or shipped, or when it was paid before reminders began.
 */
export function dropReminder(
  order: { id: string; drop_choice?: string | null; status?: string | null; cancelled_at?: any },
  paidAt: Date | string | null | undefined,
  now: Date,
  since: Date
): { key: string; kind: "choose_drop" } | null {
  if (order.drop_choice !== "later" || order.cancelled_at || order.status === "Cancelled") return null
  if (!paidAt) return null
  const paid = new Date(paidAt).getTime()
  if (!Number.isFinite(paid) || paid < since.getTime()) return null
  const waited = now.getTime() - paid
  if (waited < 2 * DAY) return null
  return { key: `producer-nudge:drop:${order.id}:${waited < 5 * DAY ? 1 : 2}`, kind: "choose_drop" }
}

/** How an order is named to the people on it. */
export const orderRef = (orderId: string) => String(orderId).slice(-6).toUpperCase()

const refuse = (message: string, type: string = MedusaError.Types.NOT_ALLOWED) => new MedusaError(type as any, message)

const query = (container: any) => container.resolve(ContainerRegistrationKeys.QUERY) as any
const pgOf = (container: any) => container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any

/** The buyer's own warehouses goods can be banked at (pickup-only addresses are not). */
export async function listOwnWarehouses(
  container: any,
  partnerId: string
): Promise<Array<{ id: string; name: string | null; city: string | null }>> {
  const { data } = await query(container).graph({
    entity: "partners",
    fields: ["stock_locations.id", "stock_locations.name", "stock_locations.address.city", "stock_locations.metadata"],
    filters: { id: partnerId },
  })
  return homeLocationCandidates<any>(data?.[0]?.stock_locations || [])
    .filter((l: any) => l?.id)
    .map((l: any) => ({ id: String(l.id), name: l.name ?? null, city: l.address?.city ?? null }))
}

export type DropMaker = {
  maker_partner_id: string
  maker_name: string | null
  /** The open run the fabric would be set aside for; null = the job has not started yet. */
  run_id: string | null
  state: "working" | "not_started"
}

/** The producer's jobs on this design that can still take fabric: accepted prices and open runs, every stage. */
async function producerJobsOnDesign(container: any, producerId: string, designId: string) {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const jobs: any[] = (
    await svc.listPurchaseBillJobs(
      { design_id: designId, status: ["awaiting_payment", "sent"] },
      { relations: ["bill"], take: null }
    )
  ).filter((j: any) => j.bill?.buyer_partner_id === producerId)

  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const runs: any[] = await runService.listProductionRuns({ design_id: designId }, { take: null })
  const byId = new Map(runs.map((r) => [r.id, r]))
  const jobRunIds = new Set(jobs.map((j) => j.production_run_id).filter(Boolean))
  const openRuns = runs.filter((r) => {
    if (!r.partner_id || r.partner_id === producerId || !OPEN_JOB_RUN_STATUSES.has(String(r.status))) return false
    return (
      jobRunIds.has(r.id) ||
      r.metadata?.producer_partner_id === producerId ||
      (!!r.parent_run_id && byId.get(r.parent_run_id)?.partner_id === producerId)
    )
  })
  return { jobs, openRuns, runById: byId }
}

/** The makers this design's fabric can be dropped at. */
export async function listDropMakers(container: any, producerId: string, designId: string): Promise<DropMaker[]> {
  const { jobs, openRuns, runById } = await producerJobsOnDesign(container, producerId, designId)
  const out: DropMaker[] = openRuns.map((r) => ({
    maker_partner_id: String(r.partner_id),
    maker_name: null,
    run_id: String(r.id),
    state: "working" as const,
  }))
  for (const j of jobs) {
    const run = j.production_run_id ? runById.get(j.production_run_id) : null
    if (run) continue // open: listed above; ended: takes no more fabric
    if (j.production_run_id) continue
    if (out.some((m) => m.maker_partner_id === j.maker_partner_id && m.run_id === null)) continue
    out.push({ maker_partner_id: String(j.maker_partner_id), maker_name: null, run_id: null, state: "not_started" })
  }
  const ids = Array.from(new Set(out.map((m) => m.maker_partner_id)))
  if (ids.length) {
    const { data } = await query(container).graph({ entity: "partners", fields: ["id", "name"], filters: { id: ids } })
    const names = new Map((data ?? []).map((p: any) => [p.id, p.name]))
    for (const m of out) m.maker_name = (names.get(m.maker_partner_id) as string) ?? null
  }
  return out
}

export type DropDestination = {
  choice: DropChoice
  location_id: string | null
  maker_partner_id: string | null
  run_id: string | null
}

/**
 * Where a choice leads, from the server's own records. Throws in plain words
 * when the warehouse is not the buyer's or the maker is not on the design.
 */
export async function resolveDropDestination(
  container: any,
  input: {
    producerId: string
    designId?: string | null
    choice: DropChoice
    warehouse_id?: string | null
    maker_partner_id?: string | null
    run_id?: string | null
  }
): Promise<DropDestination> {
  if (input.choice === "later") {
    if (!input.designId) throw refuse(DROP_WORDS.needs_design, MedusaError.Types.INVALID_DATA)
    return { choice: "later", location_id: null, maker_partner_id: null, run_id: null }
  }
  if (input.choice === "own_warehouse") {
    const mine = await listOwnWarehouses(container, input.producerId)
    if (input.warehouse_id) {
      if (!mine.some((w) => w.id === input.warehouse_id)) throw refuse(DROP_WORDS.not_your_warehouse, MedusaError.Types.NOT_FOUND)
      return { choice: "own_warehouse", location_id: input.warehouse_id, maker_partner_id: null, run_id: null }
    }
    const home = await resolvePartnerHomeLocationById(container, input.producerId)
    if (!home.location_id) {
      throw refuse(
        mine.length > 1
          ? "You have more than one warehouse. Say which one this should go to."
          : "Set up your warehouse first, so we know where the materials should be delivered."
      )
    }
    return { choice: "own_warehouse", location_id: home.location_id, maker_partner_id: null, run_id: null }
  }
  // A maker.
  if (!input.designId) throw refuse(DROP_WORDS.no_design_for_maker, MedusaError.Types.INVALID_DATA)
  if (!input.maker_partner_id) throw refuse("Say which maker this should go to.", MedusaError.Types.INVALID_DATA)
  if (input.maker_partner_id === input.producerId) throw refuse(DROP_WORDS.not_your_maker, MedusaError.Types.NOT_FOUND)
  try {
    const d = await resolveMakerJobDestination(container, {
      producerId: input.producerId,
      designId: input.designId,
      makerId: input.maker_partner_id,
      runId: input.run_id ?? null,
    })
    return { choice: "maker", location_id: d.location_id, maker_partner_id: d.maker_partner_id, run_id: d.run_id }
  } catch (e: any) {
    // No open run: a maker whose accepted job has not started yet still counts.
    if (e?.type !== MedusaError.Types.NOT_FOUND || input.run_id) {
      if (e?.type === MedusaError.Types.NOT_FOUND) throw refuse(DROP_WORDS.not_your_maker, MedusaError.Types.NOT_FOUND)
      throw e
    }
  }
  const makers = await listDropMakers(container, input.producerId, input.designId)
  if (!makers.some((m) => m.maker_partner_id === input.maker_partner_id && m.run_id === null)) {
    throw refuse(DROP_WORDS.not_your_maker, MedusaError.Types.NOT_FOUND)
  }
  const { location_id } = await resolvePartnerHomeLocationById(container, input.maker_partner_id)
  if (!location_id) {
    throw refuse(
      "The maker has no single warehouse address on file, so we cannot tell the supplier where to ship. Ask JYT support to set it."
    )
  }
  return { choice: "maker", location_id, maker_partner_id: input.maker_partner_id, run_id: null }
}

/** Has anything of this order been dispatched or handed to a courier? */
export async function orderHasShipped(container: any, orderId: string): Promise<boolean> {
  const fulfilled: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const dispatches = await fulfilled.listInventoryDispatches({ inventory_order_id: orderId }, { take: 1 }).catch(() => [])
  if (dispatches.length) return true
  try {
    const { data } = await query(container).graph({
      entity: "inventory_orders",
      fields: ["id", "inventory_shipments.id", "inventory_shipments.status"],
      filters: { id: orderId },
    })
    const shipments = ((data?.[0]?.inventory_shipments ?? []) as any[]).filter(Boolean)
    return shipments.some((s) => String(s.status ?? "") !== "cancelled")
  } catch {
    return false
  }
}

const ORDER_COLUMNS = [
  "id",
  "status",
  "cancelled_at",
  "buyer_partner_id",
  "supplier_partner_id",
  "deliver_to_partner_id",
  "for_production_run_id",
  "drop_choice",
  "drop_decided_at",
  "drop_design_id",
  "drop_ship_started_at",
]

export type DropSnapshot = {
  drop_choice: string | null
  drop_decided_at: string | null
  deliver_to_partner_id: string | null
  for_production_run_id: string | null
  drop_ship_started_at: string | null
  to_location_id: string | null
}

/**
 * Point a purchase at its place: the claim and the columns in ONE conditional
 * UPDATE (a supplier's ship action takes the same row), then the route.
 * Returns what was there before, so a caller can put it back.
 */
export async function applyDrop(
  container: any,
  input: { orderId: string; producerId: string; dest: DropDestination }
): Promise<{ before: DropSnapshot; changed: boolean }> {
  const pg = pgOf(container)
  const route = await getInventoryOrderRoute(container, input.orderId)
  if (input.dest.location_id && route.fromId === input.dest.location_id) {
    throw refuse(DROP_WORDS.same_as_supplier, MedusaError.Types.INVALID_DATA)
  }
  const shipped = await orderHasShipped(container, input.orderId)

  const before = await pg.transaction(async (trx: any) => {
    const row = await trx("inventory_orders")
      .where({ id: input.orderId, buyer_partner_id: input.producerId })
      .whereNull("deleted_at")
      .forUpdate()
      .first(ORDER_COLUMNS)
    // Another partner's purchase reads exactly like one that does not exist.
    if (!row) throw refuse("Purchase not found.", MedusaError.Types.NOT_FOUND)
    const why = dropChangeRefusal(row, shipped)
    if (why) throw refuse(why)
    await trx("inventory_orders")
      .where({ id: input.orderId })
      .update({
        drop_choice: input.dest.choice,
        drop_decided_at: input.dest.choice === "later" ? null : new Date(),
        deliver_to_partner_id: input.dest.maker_partner_id,
        for_production_run_id: input.dest.run_id,
        drop_ship_started_at: null,
        updated_at: new Date(),
      })
    return row
  })

  const snapshot: DropSnapshot = {
    drop_choice: before.drop_choice ?? null,
    drop_decided_at: before.drop_decided_at ? new Date(before.drop_decided_at).toISOString() : null,
    deliver_to_partner_id: before.deliver_to_partner_id ?? null,
    for_production_run_id: before.for_production_run_id ?? null,
    drop_ship_started_at: before.drop_ship_started_at ? new Date(before.drop_ship_started_at).toISOString() : null,
    to_location_id: route.toId,
  }
  try {
    await setDestination(container, input.orderId, input.dest.location_id)
  } catch (e) {
    await restoreDrop(container, input.orderId, snapshot)
    throw e
  }
  const changed =
    snapshot.to_location_id !== input.dest.location_id ||
    snapshot.deliver_to_partner_id !== input.dest.maker_partner_id ||
    snapshot.for_production_run_id !== input.dest.run_id ||
    snapshot.drop_choice !== input.dest.choice
  return { before: snapshot, changed }
}

/** The order's destination end: a warehouse, or none at all (`later`). */
async function setDestination(container: any, orderId: string, toId: string | null) {
  const route = await getInventoryOrderRoute(container, orderId)
  if (route.toId === toId) return
  if (toId) {
    if (!route.fromId) throw refuse("This purchase has no supplier warehouse on it. Ask JYT support.")
    await setInventoryOrderRoute(container, orderId, route.fromId, toId)
    return
  }
  if (route.toId && route.toId !== route.fromId) {
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    await link.dismiss({
      [ORDER_INVENTORY_MODULE]: { inventory_orders_id: orderId },
      [Modules.STOCK_LOCATION]: { stock_location_id: route.toId },
    })
  }
}

/** Put a purchase back exactly where `applyDrop` found it. */
export async function restoreDrop(container: any, orderId: string, before: DropSnapshot): Promise<void> {
  await pgOf(container)("inventory_orders")
    .where({ id: orderId })
    .update({
      drop_choice: before.drop_choice,
      drop_decided_at: before.drop_decided_at ? new Date(before.drop_decided_at) : null,
      deliver_to_partner_id: before.deliver_to_partner_id,
      for_production_run_id: before.for_production_run_id,
      drop_ship_started_at: before.drop_ship_started_at ? new Date(before.drop_ship_started_at) : null,
      updated_at: new Date(),
    })
  await setDestination(container, orderId, before.to_location_id)
}

/** Has the supplier been sent this order (the link exists only after payment)? */
async function sentToSupplier(container: any, orderId: string): Promise<boolean> {
  const { data } = await query(container).graph({ entity: "inventory_orders", fields: ["id", "partner.id"], filters: { id: orderId } })
  const p = data?.[0]?.partner
  return Array.isArray(p) ? p.length > 0 : !!p?.id
}

async function shipToWords(container: any, orderId: string, makerId: string | null, locationId: string | null) {
  const q = query(container)
  let name: string | null = null
  let city: string | null = null
  if (locationId) {
    const { data } = await q.graph({ entity: "stock_location", fields: ["id", "name", "address.city"], filters: { id: locationId } })
    name = data?.[0]?.name ?? null
    city = data?.[0]?.address?.city ?? null
  }
  if (makerId) {
    const { data } = await q.graph({ entity: "partners", fields: ["id", "name"], filters: { id: makerId } })
    name = data?.[0]?.name ?? name
  }
  return [name, city].filter(Boolean).join(", ") || "the address on the order"
}

const portal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")

async function tell(
  container: any,
  input: { partner_id: string; title: string; text: string; url: string; orderId: string; kind: string; key: string }
) {
  await createPartnerNotification(container, {
    partner_id: input.partner_id,
    title: input.title,
    description: input.text,
    url: input.url,
    resource_type: "inventory_order",
    resource_id: input.orderId,
    trigger_type: input.kind,
    idempotency_key: input.key,
  } as any).catch(() => null)
  await sendPartnerText(container, {
    partner_id: input.partner_id,
    context_type: input.kind,
    context_id: input.key,
    compose: ({ greet_name }: any) => `Namaste ${greet_name}, ${input.text} ${portal()}${input.url}`,
  } as any).catch(() => null)
}

/** At payment: the supplier keeps an undecided order ready and does not ship. Never throws. */
export async function notifySupplierHold(container: any, orderId: string, again = false): Promise<void> {
  try {
    const { data } = await query(container).graph({
      entity: "inventory_orders",
      fields: ["id", "supplier_partner_id", "drop_choice"],
      filters: { id: orderId },
    })
    const o = data?.[0]
    if (!o?.supplier_partner_id || o.drop_choice !== "later") return
    const n = orderRef(orderId)
    await tell(container, {
      partner_id: o.supplier_partner_id,
      title: again ? "Hold this order" : "Keep this order ready, do not ship yet",
      text: again
        ? `Hold order ${n}. The buyer is choosing a new place for it.`
        : `Keep order ${n} ready, but do not ship yet. The buyer is choosing where it goes.`,
      url: `/inventory-orders/${orderId}`,
      orderId,
      kind: again ? "purchase_drop_hold_again" : "purchase_drop_hold",
      key: `purchase_drop_hold:${orderId}:${again ? Date.now() : "first"}`,
    })
  } catch {
    /* best-effort */
  }
}

/**
 * After the buyer chose (or changed) the place of an order the supplier
 * already has: the supplier gets the place, and a maker hears fabric is
 * coming. Never throws.
 */
export async function notifyDropChosen(container: any, orderId: string, dest: DropDestination): Promise<void> {
  try {
    if (!(await sentToSupplier(container, orderId))) return
    if (dest.choice === "later") return notifySupplierHold(container, orderId, true)
    const { data } = await query(container).graph({
      entity: "inventory_orders",
      fields: ["id", "supplier_partner_id"],
      filters: { id: orderId },
    })
    const supplierId = data?.[0]?.supplier_partner_id
    const where = await shipToWords(container, orderId, dest.maker_partner_id, dest.location_id)
    if (supplierId) {
      await tell(container, {
        partner_id: supplierId,
        title: "This order can go now",
        text: `Order ${orderRef(orderId)} can go now. Ship to ${where}.`,
        url: `/inventory-orders/${orderId}`,
        orderId,
        kind: "purchase_drop_chosen",
        // A change back to an earlier place is news again: the key is the choice, not only the place.
        key: `purchase_drop_chosen:${orderId}:${dest.location_id}:${Date.now()}`,
      })
    }
    if (dest.maker_partner_id) {
      const { notifyMakerFabricComing } = require("./supplier-to-maker") as typeof import("./supplier-to-maker")
      await notifyMakerFabricComing(container, orderId)
    }
  } catch {
    /* best-effort */
  }
}

/**
 * The one door every ship action of a supplier passes: refuses an order whose
 * place is not chosen, and marks the first ship action in the SAME statement
 * a change of place reads, so the two cannot both win.
 *
 * A maker whose job has ended since the choice gets no fabric: the order goes
 * back to `later`, the buyer is asked again and the ship action is refused.
 * Orders we buy ourselves (no `buyer_partner_id`) pass untouched.
 */
export async function claimShipStart(container: any, orderId: string): Promise<void> {
  const pg = pgOf(container)
  const { rows } = await pg.raw(
    `update inventory_orders
        set drop_ship_started_at = now()
      where id = ? and deleted_at is null and buyer_partner_id is not null
        and coalesce(drop_choice, '') <> 'later'
      returning id, buyer_partner_id, drop_choice, drop_design_id, deliver_to_partner_id, for_production_run_id`,
    [orderId]
  )
  const o = rows?.[0]
  if (!o) {
    const held = await pg("inventory_orders").where({ id: orderId, drop_choice: "later" }).whereNotNull("buyer_partner_id").first("id")
    if (held) throw refuse(DROP_WORDS.hold_supplier)
    return
  }
  if (o.drop_choice !== "maker" || !o.deliver_to_partner_id) return
  if (await orderHasShipped(container, orderId)) return // part of it already left for that maker
  if (await makerStillOnJob(container, o)) return
  await fallBackToLater(container, o)
  throw refuse(DROP_WORDS.hold_supplier)
}

async function makerStillOnJob(container: any, o: any): Promise<boolean> {
  if (o.for_production_run_id) {
    const run = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveProductionRun(o.for_production_run_id).catch(() => null)
    return !!run && run.partner_id === o.deliver_to_partner_id && OPEN_JOB_RUN_STATUSES.has(String(run.status))
  }
  if (!o.drop_design_id) return true // an order from before the choice existed: as it always was
  const makers = await listDropMakers(container, o.buyer_partner_id, o.drop_design_id)
  return makers.some((m) => m.maker_partner_id === o.deliver_to_partner_id)
}

/** The chosen maker's job ended before the fabric left: hold it and ask the buyer again. */
async function fallBackToLater(container: any, o: any): Promise<void> {
  const q = query(container)
  const makerId = o.deliver_to_partner_id
  const moved = await pgOf(container)("inventory_orders")
    .where({ id: o.id, drop_choice: "maker", deliver_to_partner_id: makerId })
    .update({
      drop_choice: "later",
      drop_decided_at: null,
      deliver_to_partner_id: null,
      for_production_run_id: null,
      drop_ship_started_at: null,
      updated_at: new Date(),
    })
  if (!moved) return
  await setDestination(container, o.id, null)
  const { data: partners } = await q.graph({ entity: "partners", fields: ["id", "name"], filters: { id: makerId } })
  const { data: orders } = await q.graph({ entity: "inventory_orders", fields: ["id", "supplier_partner_id"], filters: { id: o.id } })
  const supplierId = orders?.[0]?.supplier_partner_id
  const { data: sup } = supplierId
    ? await q.graph({ entity: "partners", fields: ["id", "name"], filters: { id: supplierId } })
    : { data: [] }
  let design = "your design"
  if (o.drop_design_id) {
    const { data } = await q.graph({ entity: "design", fields: ["id", "name"], filters: { id: o.drop_design_id } })
    design = data?.[0]?.name || design
  }
  const maker = (partners ?? []).find((p: any) => p.id === makerId)?.name || "The maker"
  await tell(container, {
    partner_id: o.buyer_partner_id,
    title: "Choose again where your fabric goes",
    text: `${maker}'s job on "${design}" has ended, so ${sup?.[0]?.name || "the supplier"} is holding your fabric.`,
    url: `/orders/purchases/${o.id}`,
    orderId: o.id,
    kind: "purchase_drop_choose_again",
    key: `purchase_drop_choose_again:${o.id}:${makerId}`,
  })
  await notifySupplierHold(container, o.id, true)
}

/**
 * A maker's job has started: fabric the producer pointed at that maker
 * before there was a run is tied to the run now, and what the maker already
 * counted in is set aside for it. Safe to repeat; never throws.
 */
export async function tieDropOrdersToRun(
  container: any,
  job: { design_id: string; maker_partner_id: string; production_run_id?: string | null; buyer_partner_id?: string | null }
): Promise<string[]> {
  if (!job.production_run_id) return []
  try {
    const q = pgOf(container)("inventory_orders")
      .where({ drop_choice: "maker", drop_design_id: job.design_id, deliver_to_partner_id: job.maker_partner_id })
      .whereNull("for_production_run_id")
      .whereNull("cancelled_at")
      .whereNull("deleted_at")
    const rows = await (job.buyer_partner_id ? q.where({ buyer_partner_id: job.buyer_partner_id }) : q)
      .update({ for_production_run_id: job.production_run_id, updated_at: new Date() })
      .returning("id")
    if (rows.length) await syncRunMaterialReservationsSafely(container, job.production_run_id, "purchase-drop-job-started")
    return rows.map((r: any) => r.id)
  } catch (e: any) {
    container.resolve(ContainerRegistrationKeys.LOGGER)?.error?.(`[purchase-drop] run=${job.production_run_id}: fabric could not be tied to the run: ${e?.message ?? e}`)
    return []
  }
}

/** At count-in: a maker-bound order with no run yet takes the maker's one open run on the design. Never throws. */
export async function tieDropOrderAtReceipt(container: any, orderId: string): Promise<void> {
  try {
    const o = await pgOf(container)("inventory_orders")
      .where({ id: orderId, drop_choice: "maker" })
      .whereNull("for_production_run_id")
      .whereNotNull("drop_design_id")
      .first("id", "buyer_partner_id", "drop_design_id", "deliver_to_partner_id")
    if (!o?.deliver_to_partner_id) return
    const open = (await listDropMakers(container, o.buyer_partner_id, o.drop_design_id)).filter(
      (m) => m.maker_partner_id === o.deliver_to_partner_id && m.run_id
    )
    if (open.length !== 1) return
    await tieDropOrdersToRun(container, {
      design_id: o.drop_design_id,
      maker_partner_id: o.deliver_to_partner_id,
      production_run_id: open[0].run_id,
      buyer_partner_id: o.buyer_partner_id,
    })
  } catch {
    /* best-effort */
  }
}

/** What a purchase screen shows about the place, and what can be picked. */
export async function readDropOptions(container: any, producerId: string, orderId: string) {
  const { data } = await query(container).graph({
    entity: "inventory_orders",
    fields: ORDER_COLUMNS,
    filters: { id: orderId, buyer_partner_id: producerId },
  })
  const o = data?.[0]
  if (!o) throw refuse("Purchase not found.", MedusaError.Types.NOT_FOUND)
  const [warehouses, makers, shipped, route] = await Promise.all([
    listOwnWarehouses(container, producerId),
    o.drop_design_id ? listDropMakers(container, producerId, o.drop_design_id) : Promise.resolve([]),
    orderHasShipped(container, orderId),
    getInventoryOrderRoute(container, orderId),
  ])
  const locked = dropChangeRefusal(o, shipped)
  return {
    drop: {
      choice: (o.drop_choice ?? (o.deliver_to_partner_id ? "maker" : "own_warehouse")) as DropChoice,
      decided: o.drop_choice !== "later",
      design_id: o.drop_design_id ?? null,
      maker_partner_id: o.deliver_to_partner_id ?? null,
      run_id: o.for_production_run_id ?? null,
      warehouse_id: o.deliver_to_partner_id ? null : route.toId,
      can_change: !locked,
      locked_reason: locked,
    },
    warehouses,
    makers,
  }
}
