import { ContainerRegistrationKeys, MedusaError, generateEntityId } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { orderPayableCeiling } from "../modules/inventory_orders/lib/order-charges"
import {
  billReleased,
  billSettledSoFar,
  billTotalFromCeilings,
} from "../modules/inventory_orders/lib/purchase-bill"
import { startBillJobs } from "../workflows/design-inquiries/start-estimate-job"
import { FABRIC_JUST_PAID, settleOpenFabricLinks } from "./design-fabric"
import { deactivatePayuLink } from "./payments/payu-link-admin"
import { activatePaidBillMaterials, alertAdmin, sendBillOrdersToSuppliers } from "./payments/purchase-bill-payu"
import { applyTransitLossCreditsToBill, refreshBillCreditStatus } from "./transit-loss-choice"

/**
 * An admin cancels a producer's purchase that is not paid for yet (founder,
 * 2026-12-29). Cancelling used to change the order only: its bill, and any
 * payment link already sent, went on asking for goods nobody would send.
 *
 * Now the bill goes down with it. Alone on its bill: the bill closes. With
 * other things on it (more purchases, or a finished design's making and
 * fabric): the purchase comes off as a credit, so the next link asks for the
 * rest. A purchase that is already paid is not touched here: its money goes
 * back through the quality-check and refund road, as before.
 *
 * 🔴 Money and the cancel meet in ONE transaction that locks the bill's
 * payments, the same rows a PayU webhook claims (pending → paid). Paid first:
 * the cancel is refused and nothing changes. Cancelled first: the webhook
 * records the money on the bill as a late payment (refund due) or, on a closed
 * bill, tells a person.
 */
export const PURCHASE_JUST_PAID =
  "A payment for this purchase has just come in, so nothing was cancelled. Reload it before you decide: cancelling a paid purchase does not send the money back."
export const PURCHASE_JUST_CHANGED = "This purchase was just changed. Reload and try again."
export const CANCEL_DOWN_THE_BILL =
  "This purchase is on a bill that is waiting for payment. Use Cancel order, so that its bill goes down too."

const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
const live = (rows: any[] | null | undefined) => (rows ?? []).filter((r) => r && !r.deleted_at)
const isReleased = (bill: any) => billReleased(bill, live(bill.payments), live(bill.adjustments))

export type PurchaseBillCut = {
  order_id: string
  bill_id: string
  closed: boolean
  /** Taken off the bill, whole rupees. 0 when the bill was closed instead. */
  credited: number
  credit_id: string | null
}

/** Is this purchase on a bill still waiting for its money? The bill id, or null. */
export async function unpaidBillOf(container: any, orderId: string): Promise<string | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "status", "buyer_partner_id", "bill.id"],
    filters: { id: orderId },
  })
  const order = data?.[0]
  if (!order?.buyer_partner_id || !order.bill?.id || order.status === "Cancelled") return null
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const bill = await svc.retrievePurchaseBill(order.bill.id, { relations: ["payments", "adjustments"] })
  return bill.status === "cancelled" || isReleased(bill) ? null : (bill.id as string)
}

/** Another way to end a purchase (a status edit, a delete) would leave its bill asking for it. */
export async function assertNotOnUnpaidBill(container: any, orderId: string): Promise<void> {
  if (await unpaidBillOf(container, orderId)) throw refuse(CANCEL_DOWN_THE_BILL)
}

/**
 * Take the purchase off its unpaid bill. Null when there is nothing to do: no
 * bill, or the bill is paid. `cancelled_at` is stamped in the same
 * transaction, so a payment that releases the bill a moment later never sends
 * this purchase to its supplier.
 */
export async function takePurchaseOffBill(
  container: any,
  input: { order_id: string; reason: string | null; by: string | null }
): Promise<PurchaseBillCut | null> {
  const unpaid = await unpaidBillOf(container, input.order_id)
  if (!unpaid) return null
  // Paid on PayU's page without our hearing of it: record that first.
  await settleOpenFabricLinks(container, [unpaid]).catch((e: any) => {
    throw e?.message === FABRIC_JUST_PAID ? refuse(PURCHASE_JUST_PAID) : e
  })

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const why = `purchase ${input.order_id} cancelled`
  const { cut, invoices, over } = await pg.transaction(async (trx: any) => {
    const now = new Date()
    const table = (name: string) => trx(name).whereNull("deleted_at")
    const [before] = await table("inventory_orders").select("bill_id").where({ id: input.order_id })
    const billId: string | null = before?.bill_id ?? null
    const [bill] = billId ? await table("inventory_purchase_bill").select("*").where({ id: billId }).forUpdate() : []
    const payments: any[] = billId ? await table("inventory_purchase_bill_payment").select("*").where({ bill_id: billId }).forUpdate() : []
    const [order] = await table("inventory_orders").select("*").where({ id: input.order_id }).forUpdate()
    if (!bill || !order || order.bill_id !== billId || order.status === "Cancelled" || bill.status === "cancelled") {
      throw refuse(PURCHASE_JUST_CHANGED)
    }
    const adjustments: any[] = await table("inventory_purchase_bill_adjustment").select("*").where({ bill_id: billId })
    if (isReleased({ ...bill, payments, adjustments })) throw refuse(PURCHASE_JUST_PAID)

    const others: any[] = await table("inventory_orders")
      .select("id", "total_price")
      .where({ bill_id: billId })
      .whereNot({ id: order.id })
      .whereNot({ status: "Cancelled" })
    const materials: any[] = await table("inventory_purchase_bill_material").select("status", "freight_amount").where({ bill_id: billId })
    const jobs: any[] = await table("inventory_purchase_bill_job").select("id").where({ bill_id: billId }).whereNot({ status: "cancelled" })
    const empty =
      !others.length &&
      !jobs.length &&
      // Freight on withdrawn fabric stays billed: it really travelled.
      !materials.some((m) => ["awaiting_payment", "active", "claiming"].includes(m.status) || Number(m.freight_amount ?? 0) > 0)
    const closed = empty && !(billSettledSoFar(payments) > 0)

    let credited = 0
    let creditId: string | null = null
    if (closed) {
      await trx("inventory_purchase_bill").where({ id: billId }).update({ status: "cancelled", updated_at: now })
    } else {
      const ids = [order.id, ...others.map((o) => o.id)]
      const charges: any[] = await table("inventory_order_charge").select("inventory_orders_id", "type", "amount").whereIn("inventory_orders_id", ids)
      const ceiling = (o: any) => orderPayableCeiling(o, charges.filter((c) => c.inventory_orders_id === o.id) as any)
      const rest = others.map(ceiling)
      const already = adjustments
        .filter((a) => a.kind === "credit" && a.status !== "cancelled" && a.inventory_order_id === order.id)
        .reduce((s, a) => s + Number(a.amount), 0)
      // The bill was rounded once over all its purchases, so the difference is what this one put on it.
      const its = billTotalFromCeilings([ceiling(order), ...rest]) - billTotalFromCeilings(rest)
      credited = Math.max(0, Math.round(its - already))
      if (credited > 0) {
        creditId = generateEntityId(undefined, "pbadj")
        await trx("inventory_purchase_bill_adjustment").insert({
          id: creditId,
          bill_id: billId,
          kind: "credit",
          reason: "purchase_cancelled",
          amount: credited,
          raw_amount: { value: String(credited), precision: 20 },
          status: "active",
          inventory_order_id: order.id,
          notes: input.reason ?? "Cancelled before it was paid for",
          created_by: input.by,
          created_at: now,
          updated_at: now,
        })
      }
    }

    const open = payments.filter((p) => p.status === "pending")
    if (open.length) {
      await trx("inventory_purchase_bill_payment")
        .whereIn("id", open.map((p) => p.id))
        .update({
          status: "cancelled",
          metadata: trx.raw(`coalesce(metadata, '{}'::jsonb) || ?::jsonb`, [
            JSON.stringify({ cancelled_reason: why, cancelled_at: now.toISOString() }),
          ]),
          updated_at: now,
        })
    }
    await trx("inventory_orders").where({ id: order.id }).update({ cancelled_at: now, updated_at: now })

    // A transit-loss credit was booked up to the old total. What no longer fits goes back to the producer's credit.
    const credits = [...adjustments, { kind: "credit", status: "active", amount: credited }]
      .filter((a: any) => a.kind === "credit" && a.status !== "cancelled")
      .reduce((s, a: any) => s + Number(a.amount), 0)
    const transit = adjustments.filter((a) => a.reason === "transit_loss_credit" && a.status !== "cancelled")
    const tooMuch = !closed && transit.length > 0 && credits > Math.round(Number(bill.total))
    if (tooMuch) {
      await trx("inventory_purchase_bill_adjustment").whereIn("id", transit.map((a) => a.id)).update({ status: "cancelled", updated_at: now })
    }
    return {
      cut: { order_id: order.id, bill_id: bill.id, closed, credited, credit_id: creditId } as PurchaseBillCut,
      invoices: open.map((p) => p.payu_invoice).filter(Boolean) as string[],
      over: tooMuch,
    }
  })

  // From here on nothing may throw: the bill has changed and only the caller can put it back.
  try {
    if (over) await applyTransitLossCreditsToBill(container, cut.bill_id)
    if (!cut.closed) await refreshBillCreditStatus(container, cut.bill_id)
  } catch (e: any) {
    await alertAdmin(container, "Check a bill after a cancelled purchase", `Bill ${cut.bill_id}: ${why}, but its credit could not be worked out again: ${e?.message ?? e}.`)
  }
  for (const invoice of invoices) await deactivatePayuLink(String(invoice)).catch(() => null)
  return cut
}

/** The cancel failed further on: the purchase is on its bill again. The next "Pay" makes a new link. */
export async function putPurchaseBackOnBill(container: any, cut: PurchaseBillCut): Promise<void> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  await pg.transaction(async (trx: any) => {
    const now = new Date()
    await trx("inventory_purchase_bill").select("id").where({ id: cut.bill_id }).forUpdate()
    if (cut.closed) await trx("inventory_purchase_bill").where({ id: cut.bill_id }).update({ status: "awaiting_payment", updated_at: now })
    if (cut.credit_id) {
      await trx("inventory_purchase_bill_adjustment").where({ id: cut.credit_id }).update({ status: "cancelled", updated_at: now })
    }
    await trx("inventory_orders").where({ id: cut.order_id }).whereNot({ status: "Cancelled" }).update({ cancelled_at: null, updated_at: now })
  })
  await refreshBillCreditStatus(container, cut.bill_id)
  await releaseBill(container, cut.bill_id)
}

/**
 * What is left may already be paid for (part of a design's first payment had
 * come in): then the rest goes out now. Does nothing on an unpaid bill.
 */
export async function releaseBill(container: any, billId: string): Promise<void> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  try {
    const bill = await svc.retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] })
    if (bill.status === "cancelled" || !isReleased(bill)) return
    await sendBillOrdersToSuppliers(container, billId)
    await activatePaidBillMaterials(container, billId)
    await startBillJobs(container, billId)
  } catch (e: any) {
    await alertAdmin(
      container,
      "A paid bill did not go out",
      `Bill ${billId} became payable in full after a purchase was cancelled, but what is on it could not be sent: ${e?.message ?? e}. A repeat PayU webhook will retry.`
    )
  }
}
