/**
 * One price for the finished design (founder, 2026-12-29).
 *
 * The fabric a producer has chosen for a design, and moving the unpaid part of
 * it onto ONE bill with the maker's job, then back again if the acceptance is
 * withdrawn. JYT still pays the fabric partner and the maker separately; only
 * what the producer sees and pays is one thing.
 *
 * 🔴 Money rules kept here:
 * - A bill moves WHOLE, in one transaction that locks its payment rows, the
 *   same rows the PayU settle claims. If money landed first, nothing moves.
 * - The old bill is cancelled and points at the shared one
 *   (`merged_into_bill_id`), so a payment on its old link still finds the
 *   right bill (`liveBillFor`). It never stays behind as an empty payable bill.
 * - Prices are the ones already frozen: nothing is worked out again.
 */
import { ContainerRegistrationKeys, MedusaError, generateEntityId } from "@medusajs/framework/utils"

import { resolvePartnerHomeLocationById } from "../api/partners/lib/partner-home-location"
import designInventoryOrderLink from "../links/design-inventory-order"
import DesignInventoryLink from "../links/design-inventory-link"
import { DESIGN_MODULE } from "../modules/designs"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { billEffectiveTotal, billSettledSoFar } from "../modules/inventory_orders/lib/purchase-bill"
import { DesignFabric, FABRIC_ALREADY_PAID, FabricState, fabricRefusal } from "../modules/inventory_orders/lib/clubbed-bill"
import { orderPayableCeiling } from "../modules/inventory_orders/lib/order-charges"
import { getInventoryOrderRoute, setInventoryOrderRoute } from "../workflows/inventory_orders/lib/repoint-route"
import { resolveMakerWarehouse } from "./jyt-materials"
import { deactivatePayuLink } from "./payments/payu-link-admin"
import { decideOpenLink, readPayuLinkState } from "./payments/payu-link-state"
import { settlePurchaseBillPayment } from "./payments/purchase-bill-payu"

const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

export const FABRIC_JUST_PAID =
  "Your payment for this fabric has just come through, so it is not charged again. Take the estimate without it."
export const FABRIC_CHANGED = "This fabric was just changed. Reload and try again."
export const TAKE_THE_WHOLE_BILL = "These purchases are on one bill together. Take all of them or none."
export const FABRIC_FIRST_STAGE_ONLY =
  "Fabric goes on the first stage's bill. A later stage has its own bill for the work only."

const PURCHASE_FIELDS = [
  "id",
  "status",
  "buyer_partner_id",
  "supplier_partner_id",
  "deliver_to_partner_id",
  "for_production_run_id",
  "currency_code",
  "total_price",
  "created_at",
  "bill.id",
  "charges.type",
  "charges.amount",
  "orderlines.quantity",
  "orderlines.material_name",
  "orderlines.inventory_items.id",
  "orderlines.inventory_items.title",
]

const live = (rows: any[] | null | undefined) => (rows ?? []).filter((r) => r && !r.deleted_at)
const hasJob = (bill: any) => live(bill?.jobs).some((j) => j.status !== "cancelled")

const billState = (bill: any): FabricState => {
  if (!(billSettledSoFar(live(bill?.payments)) > 0)) return "unpaid"
  return bill.status === "paid" ? "paid" : "part_paid"
}

/** What an unpaid bill asks for in all: a purchase cancelled on it has come off. */
const billAsks = (bill: any, adjustments: any[]) => Math.round(billEffectiveTotal(bill, live(adjustments)))

const purchaseTitle = (o: any) =>
  live(o.orderlines)
    .map((l) => l.material_name ?? l.inventory_items?.[0]?.title ?? null)
    .filter(Boolean)
    .join(", ") || "Fabric"

/**
 * The fabric of one design that is not part of a job yet, as its producer sees
 * it: JYT's own (attached to the design) and what they buy from other
 * partners. Paid and on-account fabric is listed too, so the finished price is
 * whole; only `unpaid` can go on the shared bill.
 */
export async function readDesignFabric(
  container: any,
  input: { producer_partner_id: string; design_id: string }
): Promise<DesignFabric[]> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const out: DesignFabric[] = []

  const [lines, sentJobs]: [any[], any[]] = await Promise.all([
    svc.listPurchaseBillMaterials(
      { design_id: input.design_id, producer_partner_id: input.producer_partner_id, status: ["awaiting_payment", "active"] },
      { take: null, relations: ["bill", "bill.payments", "bill.jobs"], order: { created_at: "ASC" } }
    ),
    svc.listPurchaseBillJobs({ design_id: input.design_id, status: "sent" }, { take: null }),
  ])
  const makersAtWork = new Set(sentJobs.map((j) => j.maker_partner_id))
  for (const l of lines) {
    // On a job's bill, or with a maker already working this design: that job's fabric.
    if (hasJob(l.bill) || (l.status === "active" && l.maker_partner_id && makersAtWork.has(l.maker_partner_id))) continue
    const state: FabricState =
      l.status === "active" ? (l.terms === "on_account" ? "on_account" : "paid") : billState(l.bill)
    out.push({
      key: `jyt:${l.id}`,
      kind: "jyt_material",
      state,
      title: l.title ?? "Fabric",
      seller: { id: null, name: "JYT" },
      amount: Math.round(Number(l.amount)),
      bill_id: l.bill_id ?? l.bill?.id ?? null,
      material_ids: [l.id],
      purchase_ids: [],
      maker: l.maker_partner_id ? { id: l.maker_partner_id, name: null } : null,
      for_this_design: true,
      expires_at: l.expires_at ?? null,
    })
  }

  const { data: orders } = await query.graph({
    entity: "inventory_orders",
    fields: PURCHASE_FIELDS,
    filters: { buyer_partner_id: input.producer_partner_id, status: { $ne: "Cancelled" } },
    pagination: { take: 200, order: { created_at: "DESC" } },
  })
  // Already going to a maker for a job: that job's fabric.
  const candidates = ((orders ?? []) as any[]).filter(
    (o) =>
      o.supplier_partner_id &&
      !o.deliver_to_partner_id &&
      !o.for_production_run_id &&
      String(o.currency_code || "inr").toLowerCase() === "inr"
  )
  if (candidates.length) {
    const ids = candidates.map((o) => o.id)
    const [{ data: links }, { data: onDesign }] = await Promise.all([
      query.graph({
        entity: designInventoryOrderLink.entryPoint,
        fields: ["design_id", "inventory_orders_id"],
        filters: { inventory_orders_id: ids },
      }),
      query.graph({
        entity: DesignInventoryLink.entryPoint,
        fields: ["inventory_item_id"],
        filters: { design_id: input.design_id },
      }),
    ])
    const designsOf = new Map<string, Set<string>>()
    for (const l of (links ?? []) as any[]) {
      const set = designsOf.get(l.inventory_orders_id) ?? new Set<string>()
      set.add(l.design_id)
      designsOf.set(l.inventory_orders_id, set)
    }
    const designItems = new Set(((onDesign ?? []) as any[]).map((l) => l.inventory_item_id))
    const linked = (o: any) => !!designsOf.get(o.id)?.has(input.design_id)
    const elsewhere = (o: any) => !!designsOf.get(o.id)?.size && !linked(o)
    const usesDesignItem = (o: any) =>
      live(o.orderlines).some((l) => (l.inventory_items ?? []).some((i: any) => designItems.has(i?.id)))

    const billIds = Array.from(new Set(candidates.map((o) => o.bill?.id).filter(Boolean))) as string[]
    const bills: any[] = billIds.length
      ? await svc.listPurchaseBills({ id: billIds }, { relations: ["payments", "jobs", "orders", "materials", "adjustments"], take: null })
      : []
    const billById = new Map(bills.map((b) => [b.id, b]))
    const byId = new Map(candidates.map((o) => [o.id, o]))
    const done = new Set<string>()

    for (const o of candidates) {
      if (done.has(o.id) || elsewhere(o)) continue
      const bill = o.bill?.id ? billById.get(o.bill.id) : null
      // The whole bill moves, so the whole bill is one choice.
      const group = bill ? live(bill.orders).filter((x) => x.status !== "Cancelled") : [o]
      group.forEach((x: any) => done.add(x.id))
      const rows = group.map((x: any) => byId.get(x.id)).filter(Boolean) as any[]
      if (rows.length !== group.length || rows.some(elsewhere)) continue // part of it belongs to something else
      if (bill && (hasJob(bill) || live(bill.materials).length || bill.status === "cancelled")) continue
      const state: FabricState = bill ? billState(bill) : "unpaid"
      const isLinked = rows.some(linked)
      if (state === "unpaid" ? rows.some((r) => r.status !== "Pending") : !isLinked) continue
      const sellers = Array.from(new Set(rows.map((r) => r.supplier_partner_id)))
      out.push({
        key: bill ? `bill:${bill.id}` : `purchase:${o.id}`,
        kind: "purchase",
        state,
        title: rows.map(purchaseTitle).join(", "),
        seller: { id: sellers.length === 1 ? sellers[0] : null, name: null },
        amount: bill
          ? billAsks(bill, bill.adjustments)
          : Math.round(orderPayableCeiling(o, live(o.charges) as any)),
        bill_id: bill?.id ?? null,
        material_ids: [],
        purchase_ids: rows.map((r) => r.id),
        maker: null,
        for_this_design: isLinked || rows.some(usesDesignItem),
        expires_at: null,
      })
    }
  }

  const partnerIds = Array.from(new Set(out.flatMap((f) => [f.seller.id, f.maker?.id]).filter(Boolean))) as string[]
  if (partnerIds.length) {
    const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: partnerIds } })
    const names = new Map((data ?? []).map((p: any) => [p.id, p.name as string]))
    for (const f of out) {
      if (f.seller.id) f.seller.name = (names.get(f.seller.id) as string) ?? null
      if (f.maker) f.maker.name = (names.get(f.maker.id) as string) ?? null
    }
  }
  return out
}

export type ClubPlan = {
  producer_partner_id: string
  design_id: string
  maker_partner_id: string
  /** Where another partner's fabric is sent: the maker's warehouse. Null when only JYT fabric is taken. */
  maker_location_id: string | null
  fabric: Array<Pick<DesignFabric, "key" | "kind" | "amount" | "bill_id" | "material_ids" | "purchase_ids">>
}

/** Read and refuse: which of the chosen fabric goes on this maker's bill. Nothing is changed. */
export async function planClubbedFabric(
  container: any,
  input: {
    producer_partner_id: string
    design_id: string
    maker_partner_id: string
    material_line_ids: string[]
    purchase_ids: string[]
  }
): Promise<ClubPlan> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const fabric = await readDesignFabric(container, input)
  const chosen = new Map<string, DesignFabric>()

  for (const id of new Set(input.material_line_ids)) {
    const hit = fabric.find((f) => f.material_ids.includes(id))
    if (hit) {
      chosen.set(hit.key, hit)
      continue
    }
    const [line] = await svc.listPurchaseBillMaterials({ id, producer_partner_id: input.producer_partner_id, design_id: input.design_id })
    // Another partner's line, or another design's, reads exactly like a missing one.
    if (!line || line.status === "claiming") throw new MedusaError(MedusaError.Types.NOT_FOUND, `Fabric ${id} is not on this design.`)
    throw refuse(line.status === "active" ? FABRIC_ALREADY_PAID : "This fabric is no longer waiting to be paid for on this design.")
  }
  const wanted = new Set(input.purchase_ids)
  for (const id of wanted) {
    const hit = fabric.find((f) => f.purchase_ids.includes(id))
    if (hit) {
      if (hit.purchase_ids.some((p) => !wanted.has(p))) throw refuse(TAKE_THE_WHOLE_BILL)
      chosen.set(hit.key, hit)
      continue
    }
    const [order] = await svc.listInventoryOrders({ id, buyer_partner_id: input.producer_partner_id })
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Purchase ${id} not found.`)
    if (order.status !== "Pending") throw refuse(order.status === "Cancelled" ? "This purchase was cancelled." : FABRIC_ALREADY_PAID)
    throw refuse("This purchase is for another design or another job, or is not in INR, so it cannot go on this bill.")
  }

  const picked = Array.from(chosen.values())
  for (const f of picked) {
    const why = fabricRefusal(f, input.maker_partner_id)
    if (why) throw refuse(why)
    // One supplier among several on the same bill can be the maker too.
    if (f.kind === "purchase" && !f.seller.id) {
      const rows: any[] = await svc.listInventoryOrders({ id: f.purchase_ids })
      const why2 = rows
        .map((r) => fabricRefusal({ ...f, seller: { id: r.supplier_partner_id, name: null } }, input.maker_partner_id))
        .find(Boolean)
      if (why2) throw refuse(why2)
    }
  }

  if (picked.some((f) => f.kind === "jyt_material")) await resolveMakerWarehouse(container, input.maker_partner_id)
  let makerLocation: string | null = null
  if (picked.some((f) => f.kind === "purchase")) {
    makerLocation = (await resolvePartnerHomeLocationById(container, input.maker_partner_id)).location_id
    if (!makerLocation) {
      throw refuse("The maker has no single warehouse address on file, so we cannot tell the supplier where to ship. Ask JYT support to set it.")
    }
  }
  return {
    producer_partner_id: input.producer_partner_id,
    design_id: input.design_id,
    maker_partner_id: input.maker_partner_id,
    maker_location_id: makerLocation,
    fabric: picked.map((f) => ({
      key: f.key,
      kind: f.kind,
      amount: f.amount,
      bill_id: f.bill_id,
      material_ids: f.material_ids,
      purchase_ids: f.purchase_ids,
    })),
  }
}

/**
 * Before fabric leaves its own bill, ask PayU about that bill's open link. Paid
 * without our knowing: record it and stop. An attempt still running: stop, or
 * the producer could pay twice.
 */
export async function settleOpenFabricLinks(container: any, billIds: string[]): Promise<void> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  for (const billId of billIds) {
    const open: any[] = await svc.listPurchaseBillPayments({ bill_id: billId, status: "pending" })
    for (const p of open) {
      if (!p.payu_invoice) continue
      const decision = decideOpenLink(await readPayuLinkState(String(p.payu_invoice)), new Date(), Number(p.amount))
      if (decision.action === "settle") {
        await settlePurchaseBillPayment(container, p.id, { txnid: decision.txnid ?? "" })
        throw refuse(FABRIC_JUST_PAID)
      }
      if (decision.action === "wait") {
        throw refuse("A payment for this fabric was started a few minutes ago and has not finished. Try again in about 15 minutes.")
      }
    }
  }
}

/** Every changed row must be one we meant to change; anything else rolls the whole move back. */
const expectRows = (rows: any[], ids: string[]) => {
  if (rows.length !== ids.length) throw refuse(FABRIC_CHANGED)
}

/**
 * Move the chosen fabric onto the shared bill. One transaction: old payment
 * rows locked and cancelled, old bills closed, fabric re-pointed. Then the old
 * links are switched off at PayU and the purchases sent to the maker's door.
 */
export async function moveFabricToBill(container: any, billId: string, plan: ClubPlan): Promise<void> {
  if (!plan.fabric.length) return
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const orderIds = plan.fabric.flatMap((f) => f.purchase_ids)
  const routes = new Map<string, string>()
  for (const id of orderIds) {
    const { fromId, toId } = await getInventoryOrderRoute(container, id)
    // Known before anything changes: a purchase we could not send there, or put back, is not moved.
    if (!fromId || !toId || !plan.maker_location_id || fromId === plan.maker_location_id) {
      throw refuse("This purchase cannot be sent to the maker's warehouse. Pay for it on its own.")
    }
    routes.set(id, toId)
  }

  const invoices: string[] = await pg.transaction(async (trx: any) => {
    const now = new Date()
    const off: string[] = []
    for (const f of plan.fabric) {
      if (f.bill_id) {
        const [bill] = await trx("inventory_purchase_bill").select("id", "status", "total").where({ id: f.bill_id }).whereNull("deleted_at").forUpdate()
        const credits: any[] = await trx("inventory_purchase_bill_adjustment").select("kind", "amount", "status").where({ bill_id: f.bill_id }).whereNull("deleted_at")
        if (!bill || bill.status !== "awaiting_payment" || billAsks(bill, credits) !== f.amount) throw refuse(FABRIC_CHANGED)
        const payments: any[] = await trx("inventory_purchase_bill_payment")
          .select("id", "status", "payu_invoice")
          .where({ bill_id: f.bill_id })
          .whereNull("deleted_at")
          .forUpdate()
        if (payments.some((p) => p.status === "paid" || p.status === "waived")) throw refuse(FABRIC_JUST_PAID)
        // JYT fabric opens its payment as the last thing it does: none yet = still being attached.
        if (f.kind === "jyt_material" && !payments.length) throw refuse(FABRIC_CHANGED)
        const open = payments.filter((p) => p.status === "pending")
        if (open.length) {
          await trx("inventory_purchase_bill_payment")
            .whereIn("id", open.map((p) => p.id))
            .update({
              status: "cancelled",
              metadata: trx.raw(`coalesce(metadata, '{}'::jsonb) || ?::jsonb`, [
                JSON.stringify({ cancelled_reason: "fabric moved to the design's bill", cancelled_at: now.toISOString() }),
              ]),
              updated_at: now,
            })
          off.push(...open.map((p) => p.payu_invoice).filter(Boolean))
        }
        await trx("inventory_purchase_bill").where({ id: f.bill_id }).update({ status: "cancelled", merged_into_bill_id: billId, updated_at: now })
      }
      if (f.material_ids.length) {
        const moved = await trx("inventory_purchase_bill_material")
          .whereIn("id", f.material_ids)
          .where({ bill_id: f.bill_id, status: "awaiting_payment" })
          .whereNull("deleted_at")
          .where((q: any) => q.whereNull("maker_partner_id").orWhere("maker_partner_id", plan.maker_partner_id))
          .update({ bill_id: billId, origin_bill_id: f.bill_id, updated_at: now })
          .returning("id")
        expectRows(moved, f.material_ids)
      }
      for (const id of f.purchase_ids) {
        const q = trx("inventory_orders")
          .where({ id, buyer_partner_id: plan.producer_partner_id, status: "Pending" })
          .whereNull("deliver_to_partner_id")
          .whereNull("deleted_at")
        const moved = await (f.bill_id ? q.where({ bill_id: f.bill_id }) : q.whereNull("bill_id"))
          .update({
            bill_id: billId,
            origin_bill_id: f.bill_id,
            origin_location_id: routes.get(id)!,
            deliver_to_partner_id: plan.maker_partner_id,
            updated_at: now,
          })
          .returning("id")
        expectRows(moved, [id])
      }
    }
    return off
  })

  for (const invoice of invoices) await deactivatePayuLink(String(invoice)).catch(() => null)
  try {
    for (const id of orderIds) {
      await repointOrder(container, id, plan.maker_location_id!)
      await linkPurchaseToDesign(container, plan.design_id, id)
    }
  } catch (e) {
    // This step has not returned, so nothing else would undo it.
    await returnFabricFromBill(container, billId)
    throw e
  }
}

async function repointOrder(container: any, orderId: string, toLocationId: string) {
  const { fromId } = await getInventoryOrderRoute(container, orderId)
  if (!fromId || fromId === toLocationId) throw refuse("This purchase cannot be sent to the maker's warehouse. Pay for it on its own.")
  await setInventoryOrderRoute(container, orderId, fromId, toLocationId)
}

/** Say this purchase is for this design. Emails nobody. */
export async function linkPurchaseToDesign(container: any, designId: string, orderId: string): Promise<void> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: designInventoryOrderLink.entryPoint,
    fields: ["design_id"],
    filters: { design_id: designId, inventory_orders_id: orderId },
  })
  if (data?.length) return
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  await link.create([
    {
      [DESIGN_MODULE]: { design_id: designId },
      [ORDER_INVENTORY_MODULE]: { inventory_orders_id: orderId },
      data: { notify_customer: false, note: "Bought by the producer for this design" },
    },
  ])
}

/** What went back, in the shape `moveFabricToBill` takes, so an interrupted withdrawal can put it on the shared bill again. */
function groupReturned(back: { lines: any[]; orders: any[]; totals: any[] }): ClubPlan["fabric"] {
  const total = new Map(back.totals.map((t) => [t.id, Math.round(Number(t.total))]))
  const out: ClubPlan["fabric"] = back.lines.map((l) => ({
    key: `jyt:${l.id}`,
    kind: "jyt_material" as const,
    amount: total.get(l.origin_bill_id) ?? 0,
    bill_id: l.origin_bill_id,
    material_ids: [l.id],
    purchase_ids: [],
  }))
  for (const o of back.orders) {
    const same = o.origin_bill_id ? out.find((g) => g.kind === "purchase" && g.bill_id === o.origin_bill_id) : null
    if (same) {
      same.purchase_ids.push(o.id)
      continue
    }
    out.push({
      key: o.origin_bill_id ? `bill:${o.origin_bill_id}` : `purchase:${o.id}`,
      kind: "purchase",
      amount: total.get(o.origin_bill_id) ?? 0,
      bill_id: o.origin_bill_id,
      material_ids: [],
      purchase_ids: [o.id],
    })
  }
  return out
}

/**
 * A purchase cancelled while its bill was part of the shared one came off
 * THAT bill. Its first bill, payable again, must not ask for it either.
 */
async function carryCancelledPurchases(trx: any, billId: string, origins: string[]): Promise<void> {
  if (!origins.length) return
  const gone: any[] = await trx("inventory_orders as o")
    .join("inventory_purchase_bill_adjustment as a", "a.inventory_order_id", "o.id")
    .select("a.*", "o.origin_bill_id")
    .where({ "o.bill_id": billId, "a.bill_id": billId, "a.kind": "credit", "a.status": "active" })
    .whereNotNull("o.cancelled_at")
    .whereIn("o.origin_bill_id", origins)
    .whereNull("o.deleted_at")
    .whereNull("a.deleted_at")
  for (const { origin_bill_id, ...credit } of gone) {
    // Put together and taken apart twice: the credit is already there.
    const [there] = await trx("inventory_purchase_bill_adjustment")
      .select("id")
      .where({ bill_id: origin_bill_id, inventory_order_id: credit.inventory_order_id, reason: credit.reason, status: "active" })
      .whereNull("deleted_at")
    if (there) continue
    await trx("inventory_purchase_bill_adjustment").insert({ ...credit, id: generateEntityId(undefined, "pbadj"), bill_id: origin_bill_id })
  }
}

/**
 * The acceptance is off (withdrawn before payment, or the accept failed half
 * way): unpaid fabric goes back to its own bill, payable on its own again, and
 * a purchase goes back to the producer's warehouse. Refused once money is on
 * the shared bill. Safe to repeat.
 */
export async function returnFabricFromBill(container: any, billId: string): Promise<ClubPlan["fabric"]> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const back = await pg.transaction(async (trx: any) => {
    const now = new Date()
    await trx("inventory_purchase_bill").select("id").where({ id: billId }).forUpdate()
    const lines: any[] = await trx("inventory_purchase_bill_material")
      .select("id", "origin_bill_id")
      .where({ bill_id: billId, status: "awaiting_payment" })
      .whereNotNull("origin_bill_id")
      .whereNull("deleted_at")
      .forUpdate()
    const orders: any[] = await trx("inventory_orders")
      .select("id", "origin_bill_id", "origin_location_id")
      .where({ bill_id: billId, status: "Pending" })
      .whereNotNull("origin_location_id")
      .whereNull("cancelled_at")
      .whereNull("deleted_at")
      .forUpdate()
    // The maker's work alone: nothing to hand back, so nothing to refuse here.
    if (!lines.length && !orders.length) return { lines, orders, totals: [] as any[] }
    const payments: any[] = await trx("inventory_purchase_bill_payment").select("status").where({ bill_id: billId }).whereNull("deleted_at").forUpdate()
    if (payments.some((p) => p.status === "paid" || p.status === "waived")) {
      throw refuse("Money has already come in on this bill, so it can no longer be taken apart.")
    }
    const origins: string[] = Array.from(new Set([...lines, ...orders].map((r) => r.origin_bill_id).filter(Boolean)))
    if (origins.length) {
      await trx("inventory_purchase_bill")
        .whereIn("id", origins)
        .where({ merged_into_bill_id: billId })
        .update({ status: "awaiting_payment", merged_into_bill_id: null, updated_at: now })
    }
    await carryCancelledPurchases(trx, billId, origins)
    for (const l of lines) {
      await trx("inventory_purchase_bill_material").where({ id: l.id }).update({ bill_id: l.origin_bill_id, origin_bill_id: null, updated_at: now })
    }
    for (const o of orders) {
      await trx("inventory_orders")
        .where({ id: o.id })
        .update({ bill_id: o.origin_bill_id, origin_bill_id: null, origin_location_id: null, deliver_to_partner_id: null, updated_at: now })
    }
    const totals: any[] = []
    for (const id of origins) {
      const [bill] = await trx("inventory_purchase_bill").select("id", "total").where({ id })
      const credits = await trx("inventory_purchase_bill_adjustment").select("kind", "amount", "status").where({ bill_id: id }).whereNull("deleted_at")
      totals.push({ id, total: billAsks(bill, credits) })
    }
    return { lines, orders, totals }
  })
  for (const o of back.orders) await repointOrder(container, o.id, o.origin_location_id)
  return groupReturned(back)
}
