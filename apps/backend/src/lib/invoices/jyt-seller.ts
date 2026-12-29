import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { normalizeGstin } from "../../modules/partner/tax-id-lib"
import { resolveRetailPartnerId } from "../../modules/partner_billing/resolve-retail-partner"
import { TAX_INVOICE_MODULE } from "../../modules/tax_invoice"
import { resolveBrandStore } from "../../workflows/consumption-logs/lib/apply-to-inventory"
import { creditedDepositOfOrder } from "../buying-requests/deposit"
import { isStoreInstance } from "../instance-profile"
import { COLLECTED_BY_FIELDS, collectedSplit, countedPayments, isHandCashPart } from "../payments/collected-by"
import { CASH_HELD_BY_KEY, pickupCashHolders } from "../pickup-cash"

/**
 * May JYT bill an order that was placed on a PARTNER's store?
 *
 * Off unless every one of these holds, read fresh each time an invoice is
 * asked for:
 *  1. staff marked JYT as the seller of this order (`order_seller_mark`);
 *  2. the partner has no GST number of their own (then they are the seller and
 *     bill it themselves);
 *  3. the whole order is paid, and JYT collected all of it.
 *
 * 🔴 Nothing but the staff route writes the mark, and there is no setting that
 * turns this on for a partner or for every order.
 */

export type JytSellerState = {
  order_id: string
  /** Our own store's order: JYT is the seller anyway and no mark is needed. */
  own_store: boolean
  marked: boolean
  reason: string | null
  marked_by: string | null
  marked_at: string | null
  /** Why JYT cannot bill it yet, in plain words. Empty = it can, once marked. */
  blockers: string[]
}

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/

/** PURE: does the partner's tax number stop JYT from being the seller? Null = no. Never repeats the number. */
export function partnerTaxNumberBlocker(partner: { tax_id?: string | null; tax_id_type?: string | null }): string | null {
  const id = String(partner.tax_id ?? "").replace(/\s+/g, "").toUpperCase()
  if (!id) return null
  const type = String(partner.tax_id_type ?? "").trim().toUpperCase()
  if (normalizeGstin(id) || /^GST/.test(type)) {
    return "The partner has their own GST number, so the partner is the seller and bills this order."
  }
  // A PAN is an income tax number: having one is not being registered for GST.
  if (PAN.test(id)) return null
  return "The partner has a tax number on record and we cannot tell that it is not a GST number. Correct it on the partner first."
}

/** PURE: did JYT collect all the money for this order? Each reason why not. */
export function moneyBlockers(
  order: any,
  opts: { pickupCash?: "seller" | "unsure"; deposit?: { amount: number; by: "jyt" | "seller" | "both" } | null } = {}
): string[] {
  const out: string[] = []
  const parts = countedPayments(order)
  const captured = parts.filter(({ payment }) => payment.captured_at)
  const only = (list: typeof parts) => ({
    payment_collections: list.map(({ payment, collection }) => ({ ...collection, payments: [payment] })),
  })
  const split = collectedSplit(only(parts), { cashAtSellerPickup: opts.pickupCash === "seller" })
  if (split.by !== "jyt" || (opts.deposit && opts.deposit.by !== "jyt")) {
    out.push("The partner collected some or all of the money, not JYT.")
  }
  // Cash or a transfer written down by hand is JYT's only when JYT staff say so.
  const byStaff = (id: unknown) => /^(user|apk)_/.test(String(id ?? ""))
  const unclear = captured.filter(
    (part) =>
      isHandCashPart(part) &&
      part.collection?.metadata?.[CASH_HELD_BY_KEY] !== "jyt" &&
      !(
        (part.payment.captures || []).length &&
        part.payment.captures.every((c: any) => byStaff(c?.created_by))
      )
  )
  if (opts.pickupCash === "unsure" || (unclear.length && opts.pickupCash !== "seller")) {
    out.push("Some of the money was cash or recorded by hand, and nothing on record says JYT has it.")
  }
  const received = collectedSplit(only(captured))
  const total = Number(order.total ?? 0)
  const due = Math.round((total - received.jyt - received.seller) * 100) / 100
  if (captured.length ? due > 1 : total > 0.01) {
    out.push("The order is not fully paid yet.")
  } else if (!captured.length && !opts.deposit) {
    // Nothing to pay and nothing paid, for example an order covered by a credit.
    out.push("No payment to JYT is on record for this order.")
  }
  return out
}

const invoices = (c: MedusaContainer): any => c.resolve(TAX_INVOICE_MODULE)

export async function readJytSeller(container: MedusaContainer, orderId: string): Promise<JytSellerState> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "total", "sales_channel_id", ...COLLECTED_BY_FIELDS],
    filters: { id: orderId },
  })
  const order = data?.[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${orderId} not found`)

  const [mark] = await invoices(container).listOrderSellerMarks({ order_id: orderId }, { take: 1 })
  const brand = await resolveBrandStore(container)
  const own = Boolean(brand.default_sales_channel_id) && order.sales_channel_id === brand.default_sales_channel_id
  const state: JytSellerState = {
    order_id: orderId,
    own_store: own,
    marked: Boolean(mark),
    reason: mark?.reason ?? null,
    marked_by: mark?.marked_by ?? null,
    marked_at: mark?.created_at ?? null,
    blockers: [],
  }
  if (own) return state

  if (isStoreInstance()) {
    state.blockers.push("JYT invoices are issued on JYT's own server, not on a partner's.")
    return state
  }
  const partnerId = await resolveRetailPartnerId(container, order.sales_channel_id)
  if (!partnerId) {
    state.blockers.push("We cannot tell whose store this order was placed on.")
    return state
  }
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "tax_id", "tax_id_type"],
    filters: { id: partnerId },
  })
  if (!partners?.[0]) {
    state.blockers.push("We cannot tell whose store this order was placed on.")
    return state
  }
  const tax = partnerTaxNumberBlocker(partners[0])
  if (tax) state.blockers.push(tax)

  const cash = await pickupCashHolders(container, [orderId])
  const deposit = await creditedDepositOfOrder(container, orderId)
  state.blockers.push(
    ...moneyBlockers(order, {
      pickupCash: cash.get(orderId),
      deposit: deposit && { amount: Number(deposit.amount), by: await depositCollectedBy(container, deposit) },
    })
  )
  return state
}

/** The deposit of a buying request is its own payment, not one of the order's. */
async function depositCollectedBy(container: MedusaContainer, deposit: any) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const prefix = "payment_collections."
  const { data } = await query.graph({
    entity: "payment_collection",
    fields: COLLECTED_BY_FIELDS.map((f) => f.slice(prefix.length)),
    filters: { id: deposit.payment_collection_id },
  })
  return collectedSplit({ payment_collections: data ?? [] }).by
}

/** 🔴 JYT staff only. */
export async function markJytSeller(
  container: MedusaContainer,
  input: { order_id: string; jyt_is_seller: boolean; reason?: string | null; actor: string | null }
): Promise<JytSellerState> {
  const state = await readJytSeller(container, input.order_id)
  if (state.own_store) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This order is from our own store: JYT is already the seller."
    )
  }
  if (input.jyt_is_seller) {
    if (!state.marked) {
      await invoices(container).createOrderSellerMarks([
        { order_id: input.order_id, seller: "jyt", reason: input.reason!.trim(), marked_by: input.actor },
      ])
    }
  } else if (state.marked) {
    const [issued] = await invoices(container).listTaxInvoices(
      { order_id: input.order_id, status: "issued" },
      { take: 1 }
    )
    if (issued) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `JYT already issued ${issued.invoice_number} for this order, so JYT stays its seller. Correcting that needs a credit note.`
      )
    }
    const rows = await invoices(container).listOrderSellerMarks({ order_id: input.order_id })
    await invoices(container).softDeleteOrderSellerMarks(rows.map((r: any) => r.id))
  }
  return readJytSeller(container, input.order_id)
}

/** Throws, in plain words, unless JYT may bill this order. Returns whether it is our own store's. */
export async function assertJytMayBill(
  container: MedusaContainer,
  order: { id: string; display_id?: number | string | null }
): Promise<{ own_store: boolean }> {
  const state = await readJytSeller(container, order.id)
  if (state.own_store) return { own_store: true }
  const placed = `Order ${order.display_id ?? order.id} was placed on a partner's store.`
  if (!state.marked) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${placed} The partner is the seller, so JYT does not issue its tax invoice. Only if JYT is the seller of this order can staff mark it so on the order.`
    )
  }
  if (state.blockers.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${placed} JYT is marked as its seller, but cannot bill it: ${state.blockers.join(" ")}`
    )
  }
  return { own_store: false }
}
