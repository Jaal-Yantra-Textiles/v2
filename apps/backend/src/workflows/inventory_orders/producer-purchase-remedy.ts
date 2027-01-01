import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import { resolvePartnerHomeLocationById } from "../../api/partners/lib/partner-home-location"
import { alertAdmin, sendBillOrdersToSuppliers } from "../../lib/payments/purchase-bill-payu"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { buyerPayable, buyerShareOf } from "../../modules/inventory_orders/lib/buyer-fee"
import { orderPayableCeiling } from "../../modules/inventory_orders/lib/order-charges"
import {
  billRefundDue,
  nextBillStatus,
} from "../../modules/inventory_orders/lib/purchase-bill"
import { latestQualityCheck } from "../../modules/inventory_orders/lib/quality-check"
import { createInventoryOrderWorkflow } from "./create-inventory-orders"
import { notifyProducerOfMoneyBackStep, notifyProducerOfReplacementStep } from "./notify-producer-purchase"
import { assertPurchaseAllowed, type PartnerPurchaseLine } from "./create-partner-purchase"
import { buyableItemIds } from "../../lib/partner-trade"

/**
 * #2732 S1c-b — what happens to the producer's money when a purchase fails our
 * quality check with "replace".
 *
 * The goods go back to the weaver and we buy the same thing from ANOTHER
 * supplier, on the same bill, with the money already paid — no new payment.
 * After two replacements have failed too, we stop and the money comes back to
 * the producer. A partial credit comes back the same way.
 *
 * Money is never moved from here. "Comes back" means a CREDIT on the bill,
 * which lowers what the producer owes; what we then owe them (`refund_due`)
 * is sent by a person and recorded as a refund.
 */

/** Replacements after the first failure. The third failure in a row returns the money. */
export const MAX_REPLACEMENT_TRIES = 2

const round2 = (v: number) => Math.round(v * 100) / 100

const ORDER_FIELDS = [
  "id",
  "status",
  "buyer_partner_id",
  "supplier_partner_id",
  "currency_code",
  "total_price",
  "jyt_fee_bps",
  "replaces_order_id",
  "bill.id",
  "bill.status",
  "charges.type",
  "charges.amount",
  "quality_checks.result",
  "quality_checks.outcome",
  "quality_checks.credit_amount",
  "quality_checks.created_at",
]

const loadOrder = async (container: any, id: string) => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "inventory_orders", fields: ORDER_FIELDS, filters: { id } })
  return data?.[0] ?? null
}

/**
 * The purchase and every purchase it replaced, newest first. `chain.length - 1`
 * is its try number (0 = the producer's own purchase).
 */
export async function loadReplacementChain(container: any, orderId: string): Promise<any[]> {
  const chain: any[] = []
  let id: string | null = orderId
  while (id && chain.length <= MAX_REPLACEMENT_TRIES + 1) {
    const o = await loadOrder(container, id)
    if (!o) break
    chain.push(o)
    id = o.replaces_order_id ?? null
  }
  return chain
}

/** A live (not cancelled) purchase that replaces this one, if any. */
export async function liveReplacementOf(container: any, orderId: string): Promise<{ id: string } | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "status"],
    filters: { replaces_order_id: orderId },
  })
  return (data ?? []).find((o: any) => o.status !== "Cancelled") ?? null
}

const activeCreditsFor = async (svc: any, billId: string, orderId: string) =>
  (await svc.listPurchaseBillAdjustments({ bill_id: billId, inventory_order_id: orderId, kind: "credit", status: "active" })) as any[]

/** Recompute the bill's status after credits change, and flag money we now owe back. */
async function settleBillAfterCredit(container: any, billId: string, why: string) {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const bill = await svc.retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] })
  const status = nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? [])
  if (status !== bill.status) await svc.updatePurchaseBills({ id: billId, status })
  const due = billRefundDue(bill, bill.payments ?? [], bill.adjustments ?? [])
  if (due > 0) {
    await alertAdmin(
      container,
      "Money to return to a producer",
      `Bill ${billId}: ${why}. We now hold ${due} more than the producer owes. Send it back (PayU refund or bank transfer), then record it with POST /admin/purchase-bills/${billId}/refunds.`
    )
  }
  return { status, refund_due: due }
}

const logActivity = async (svc: any, orderId: string, partnerId: string | null, actor: string | null, summary: string, payload: any) =>
  svc
    .createInventoryOrderActivities({
      inventory_order_id: orderId,
      activity_type: "lifecycle_event",
      kind: "quality_check",
      actor_type: "admin",
      actor_id: actor,
      partner_id: partnerId,
      summary,
      payload,
      occurred_at: new Date(),
    })
    .catch(() => null) // a timeline line must never cost the money decision

// ─── Money booked when a check is recorded ──────────────────────────────────

/**
 * PURE — the credit a check books on the bill, or null.
 *
 * - failed + partial_credit → the credit amount comes off the bill.
 * - failed + replace on the LAST allowed try → the whole purchase comes off
 *   (no more replacements; the money goes back).
 * - anything else → nothing (a pass, or a replace that will be re-bought).
 */
export function creditForCheck(
  check: { result: string; outcome?: string | null; credit_amount?: number | string | null },
  tryNumber: number,
  ceiling: number
): { reason: "partial_credit" | "replacements_exhausted"; amount: number } | null {
  if (check.result !== "failed") return null
  if (check.outcome === "partial_credit") {
    const amount = round2(Number(check.credit_amount) || 0)
    return amount > 0 ? { reason: "partial_credit", amount } : null
  }
  if (check.outcome === "replace" && tryNumber >= MAX_REPLACEMENT_TRIES) {
    return { reason: "replacements_exhausted", amount: round2(ceiling) }
  }
  return null
}

/**
 * PURE — refuse a new check once the last one has been acted on: a
 * replacement was bought, or the money was returned. Re-deciding then would
 * leave a second supplier, or refunded money, with nothing behind it.
 */
export function assertCheckNotActedOn(args: {
  replacement_id: string | null
  returned: boolean
  credited_and_refunded: boolean
}): void {
  if (args.replacement_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This purchase was already replaced by ${args.replacement_id}. Check the replacement instead.`
    )
  }
  if (args.returned) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The money for this purchase was already returned to the producer.")
  }
  if (args.credited_and_refunded) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This purchase has a credit and money has already been refunded on its bill. Correct it by hand rather than re-checking."
    )
  }
}

/**
 * Credits that a quality CHECK booked — the only ones a later check re-decides.
 * A "replacement_cheaper" credit is the saving on a replacement, not a check
 * decision: refunding it must not lock the replacement's own check (found
 * 2026-12-03 — the refunded saving left the replacement uncheckable, so its
 * supplier could never be paid).
 */
export const CHECK_CREDIT_REASONS = ["partial_credit", "replacements_exhausted"] as const
export const isCheckCredit = (reason: string | null | undefined) =>
  (CHECK_CREDIT_REASONS as readonly string[]).includes(String(reason ?? ""))

/** Called by the quality-check step BEFORE the new check is written. */
export async function assertOrderCheckable(container: any, order: any): Promise<void> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const billId = order?.bill?.id ?? null
  const replacement = await liveReplacementOf(container, order.id)
  let returned = false
  let creditedAndRefunded = false
  if (billId) {
    const credits = await activeCreditsFor(svc, billId, order.id)
    returned = credits.some((c) => c.reason === "returned_to_producer")
    if (credits.some((c) => isCheckCredit(c.reason))) {
      const refunds = await svc.listPurchaseBillAdjustments({ bill_id: billId, kind: "refund", status: "active" })
      creditedAndRefunded = refunds.length > 0
    }
  }
  assertCheckNotActedOn({ replacement_id: replacement?.id ?? null, returned, credited_and_refunded: creditedAndRefunded })
}

/**
 * Book (or re-book) the credit for the latest check. A changed decision
 * cancels the purchase's earlier check credit first, so a purchase never
 * carries two. Returns what to undo on compensation.
 */
export async function bookCreditForCheck(
  container: any,
  args: { order: any; check: any; decided_by: string | null }
): Promise<{ cancelled: string[]; created: string | null; bill_id: string | null }> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const billId: string | null = args.order?.bill?.id ?? null
  if (!billId) return { cancelled: [], created: null, bill_id: null }

  const chain = await loadReplacementChain(container, args.order.id)
  // What comes off the BUYER's bill: the whole purchase as they paid for it, or
  // the credited part of the goods with its share of JYT's fee.
  const raw = creditForCheck(args.check, Math.max(0, chain.length - 1), buyerPayable(args.order, args.order.charges ?? []))
  const credit = raw?.reason === "partial_credit" ? { ...raw, amount: buyerShareOf(args.order, raw.amount) } : raw

  const earlier = (await activeCreditsFor(svc, billId, args.order.id)).filter((c) => isCheckCredit(c.reason))
  for (const c of earlier) await svc.updatePurchaseBillAdjustments({ id: c.id, status: "cancelled" })

  let created: string | null = null
  if (credit) {
    const row = await svc.createPurchaseBillAdjustments({
      bill_id: billId,
      kind: "credit",
      reason: credit.reason,
      amount: credit.amount,
      inventory_order_id: args.order.id,
      notes:
        credit.reason === "partial_credit"
          ? "Partial credit from our quality check"
          : `Failed our quality check after ${MAX_REPLACEMENT_TRIES} replacements — the money goes back to the producer`,
      created_by: args.decided_by,
    })
    created = row.id
    await settleBillAfterCredit(
      container,
      billId,
      credit.reason === "partial_credit"
        ? `a partial credit of ${credit.amount} on ${args.order.id}`
        : `${args.order.id} failed after ${MAX_REPLACEMENT_TRIES} replacements`
    )
    if (credit.reason === "replacements_exhausted") {
      await alertAdmin(
        container,
        "Producer purchase failed after two replacements",
        `${args.order.id} failed our quality check again. We stop replacing it: ${credit.amount} comes off bill ${billId} and goes back to the producer.`
      )
    }
  } else if (earlier.length) {
    await settleBillAfterCredit(container, billId, `the check on ${args.order.id} changed`)
  }
  return { cancelled: earlier.map((c) => c.id), created, bill_id: billId }
}

export async function undoCreditForCheck(container: any, comp: { cancelled: string[]; created: string | null; bill_id: string | null }) {
  if (!comp?.bill_id) return
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  if (comp.created) await svc.updatePurchaseBillAdjustments({ id: comp.created, status: "cancelled" }).catch(() => null)
  for (const id of comp.cancelled) await svc.updatePurchaseBillAdjustments({ id, status: "active" }).catch(() => null)
  const bill = await svc.retrievePurchaseBill(comp.bill_id, { relations: ["payments", "adjustments"] }).catch(() => null)
  if (bill) await svc.updatePurchaseBills({ id: bill.id, status: nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? []) }).catch(() => null)
}

// ─── Replace a failed purchase ───────────────────────────────────────────────

export type ReplaceProducerPurchaseInput = {
  inventory_order_id: string
  supplier_partner_id: string
  order_lines: PartnerPurchaseLine[]
  expected_delivery_date?: Date
  notes?: string
  decided_by?: string | null
}

/** PURE — exported for unit tests. Throws the first reason a replacement is refused. */
export function assertReplaceable(args: {
  order: any | null
  replacement_id: string | null
  returned: boolean
  try_number: number
  chain_supplier_ids: string[]
  new_supplier_id: string
  budget: number
  new_total: number
}): void {
  const o = args.order
  if (!o) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Purchase not found.")
  if (!o.buyer_partner_id) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only a producer partner's purchase can be replaced this way.")
  }
  if (!o.bill?.id) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This purchase was not paid through JYT, so there is no money to re-use.")
  }
  const latest: any = latestQualityCheck(o.quality_checks)
  if (!latest || latest.result !== "failed" || latest.outcome !== "replace") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      'Only a purchase whose latest quality check failed with "replace" can be replaced.'
    )
  }
  if (args.replacement_id) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This purchase is already replaced by ${args.replacement_id}.`)
  }
  if (args.returned) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The money for this purchase was already returned to the producer.")
  }
  if (args.try_number >= MAX_REPLACEMENT_TRIES) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${MAX_REPLACEMENT_TRIES} replacements have already failed. The money goes back to the producer instead.`
    )
  }
  if (args.chain_supplier_ids.includes(args.new_supplier_id)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "This supplier already supplied goods that failed for this purchase. Choose another supplier."
    )
  }
  if (!(args.new_total > 0)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The replacement adds up to nothing.")
  }
  if (args.new_total > args.budget + 0.005) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `The replacement costs ${round2(args.new_total)}, more than the ${round2(args.budget)} the producer paid for this purchase. Find a cheaper supplier, or return the money.`
    )
  }
}

/**
 * PURE — a replacement is bought with the money the producer already paid, and
 * goes to its supplier at once. On a bill that is not paid in full there is no
 * such money: refuse (found 2026-12-03 — one was sent on a bill with 0 paid).
 * Giving the money back stays allowed: on an unpaid bill it only lowers what
 * the producer owes.
 */
export function assertBillPaidForReplacement(billStatus: string | null | undefined): void {
  if (billStatus !== "paid") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The producer has not paid this bill in full, so there is no money to buy a replacement with. Give the money back instead, or wait for the payment."
    )
  }
}

type ValidatedReplacement = {
  failed_order_id: string
  bill_id: string
  buyer_partner_id: string
  supplier_partner_id: string
  /** The failed purchase's fee share: the replacement is billed the same way. */
  jyt_fee_bps: number | null
  currency_code: string
  to_location_id: string
  from_location_id: string
  budget: number
  new_total: number
  try_number: number
}

export const validateReplacementStep = createStep(
  "validate-producer-purchase-replacement-step",
  async (input: ReplaceProducerPurchaseInput, { container }): Promise<StepResponse<ValidatedReplacement>> => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const chain = await loadReplacementChain(container, input.inventory_order_id)
    const order = chain[0] ?? null
    const replacement = order ? await liveReplacementOf(container, order.id) : null
    const returned = order?.bill?.id
      ? (await activeCreditsFor(svc, order.bill.id, order.id)).some((c) => c.reason === "returned_to_producer")
      : false
    const lines = input.order_lines ?? []
    const newTotal = round2(lines.reduce((s, l) => s + Number(l.quantity) * Number(l.price), 0))
    assertReplaceable({
      order,
      replacement_id: replacement?.id ?? null,
      returned,
      try_number: Math.max(0, chain.length - 1),
      chain_supplier_ids: chain.map((o) => o.supplier_partner_id).filter(Boolean),
      new_supplier_id: input.supplier_partner_id,
      budget: order ? orderPayableCeiling(order, order.charges ?? []) : 0,
      new_total: newTotal,
    })
    assertBillPaidForReplacement(order.bill?.status)

    // The same stock and warehouse rules as the producer's own purchase. The
    // producer's plan is NOT re-checked: this is money they already paid.
    const [supplierRes, supplierLoc, buyerLoc] = await Promise.all([
      query.graph({ entity: "partners", fields: ["id", "status"], filters: { id: input.supplier_partner_id } }),
      resolvePartnerHomeLocationById(container as any, input.supplier_partner_id),
      resolvePartnerHomeLocationById(container as any, order.buyer_partner_id),
    ])
    const itemIds = Array.from(new Set(lines.map((l) => l.inventory_item_id)))
    let stocked = new Set<string>()
    if (supplierLoc.location_id && itemIds.length) {
      const { data: levels } = await query.graph({
        entity: "inventory_level",
        fields: ["inventory_item_id"],
        filters: { inventory_item_id: itemIds, location_id: supplierLoc.location_id },
      })
      // #2935 — and only what the supplier lets other partners buy (raw
      // materials, own stock, products they opened): never a finished product
      // they did not open, even when its id is posted directly.
      const atSupplier = Array.from(new Set((levels ?? []).map((l: any) => l.inventory_item_id))) as string[]
      const buyable = await buyableItemIds(container, input.supplier_partner_id, atSupplier)
      stocked = new Set(atSupplier.filter((id) => buyable.has(id)))
    }
    const where = assertPurchaseAllowed({
      is_producer: true,
      buyer_partner_id: order.buyer_partner_id,
      buyer_location_id: buyerLoc.location_id,
      supplier: supplierRes?.data?.[0] ?? null,
      supplier_location_id: supplierLoc.location_id,
      lines,
      stocked_item_ids: stocked,
    })

    return new StepResponse({
      failed_order_id: order.id,
      bill_id: order.bill.id,
      buyer_partner_id: order.buyer_partner_id,
      supplier_partner_id: input.supplier_partner_id,
      jyt_fee_bps: order.jyt_fee_bps ?? null,
      currency_code: String(order.currency_code || "inr").toLowerCase(),
      to_location_id: where.to_location_id,
      from_location_id: where.from_location_id,
      budget: round2(orderPayableCeiling(order, order.charges ?? [])),
      new_total: newTotal,
      try_number: chain.length, // the replacement's own try number
    })
  }
)

/**
 * Put the new purchase on the failed one's bill, point it back at the failed
 * one, and credit the producer the difference when the new supplier is
 * cheaper. Undone on failure.
 */
export const attachReplacementStep = createStep(
  "attach-producer-purchase-replacement-step",
  async (input: { v: ValidatedReplacement; new_order_id: string; decided_by: string | null }, { container }) => {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const { v } = input
    await svc.updateInventoryOrders({ id: input.new_order_id, bill_id: v.bill_id, replaces_order_id: v.failed_order_id })

    // The saving is in the suppliers' prices; the buyer gets it back with its share of JYT's fee.
    const saving = buyerShareOf({ jyt_fee_bps: v.jyt_fee_bps }, round2(v.budget - v.new_total))
    let creditId: string | null = null
    if (saving > 0) {
      const row = await svc.createPurchaseBillAdjustments({
        bill_id: v.bill_id,
        kind: "credit",
        reason: "replacement_cheaper",
        amount: saving,
        inventory_order_id: input.new_order_id,
        notes: `Replacement for ${v.failed_order_id} costs ${v.new_total}, ${saving} less than the purchase it replaces`,
        created_by: input.decided_by,
      })
      creditId = row.id
      await settleBillAfterCredit(container, v.bill_id, `the replacement for ${v.failed_order_id} was ${saving} cheaper`)
    }

    const summary = `Replacement ${input.new_order_id} ordered from another supplier (try ${v.try_number} of ${MAX_REPLACEMENT_TRIES}), paid from the same bill`
    await logActivity(svc, v.failed_order_id, null, input.decided_by, summary, { replacement_id: input.new_order_id })
    await logActivity(
      svc,
      input.new_order_id,
      v.supplier_partner_id,
      input.decided_by,
      `Replaces ${v.failed_order_id}, which failed our quality check`,
      { replaces_order_id: v.failed_order_id }
    )
    return new StepResponse({ credit_id: creditId }, { new_order_id: input.new_order_id, credit_id: creditId, bill_id: v.bill_id })
  },
  async (comp, { container }) => {
    if (!comp) return
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    if (comp.credit_id) await svc.updatePurchaseBillAdjustments({ id: comp.credit_id, status: "cancelled" }).catch(() => null)
    await svc
      .updateInventoryOrders({ id: comp.new_order_id, bill_id: null, replaces_order_id: null, status: "Cancelled" })
      .catch(() => null)
  }
)

/** The bill is already paid, so the replacement goes to its supplier now. Last: a sent message cannot be recalled. */
export const sendReplacementStep = createStep(
  "send-producer-purchase-replacement-step",
  async (input: { bill_id: string; new_order_id: string }, { container }) => {
    const sent = await sendBillOrdersToSuppliers(container, input.bill_id)
    return new StepResponse({ sent: sent.includes(input.new_order_id) })
  }
)

export const replaceProducerPurchaseWorkflow = createWorkflow(
  "replace-producer-purchase-workflow",
  function (input: ReplaceProducerPurchaseInput) {
    const v = validateReplacementStep(input)

    const orderInput = transform({ input, v }, ({ input, v }) => {
      const lines = input.order_lines.map((l) => ({
        inventory_item_id: l.inventory_item_id,
        quantity: Number(l.quantity),
        price: Number(l.price),
      }))
      return {
        quantity: lines.reduce((s, l) => s + l.quantity, 0),
        total_price: lines.reduce((s, l) => s + l.quantity * l.price, 0),
        currency_code: v.currency_code,
        status: "Pending" as const,
        expected_delivery_date: input.expected_delivery_date,
        order_date: new Date(),
        shipping_address: {},
        stock_location_id: v.to_location_id,
        from_stock_location_id: v.from_location_id,
        order_lines: lines,
        is_sample: false,
        payment_terms: "on_receipt" as const,
        buyer_partner_id: v.buyer_partner_id,
        supplier_partner_id: v.supplier_partner_id,
        jyt_fee_bps: v.jyt_fee_bps,
        metadata: input.notes ? { buyer_notes: input.notes } : undefined,
      }
    })
    const created = createInventoryOrderWorkflow.runAsStep({ input: orderInput as any })
    const newOrderId = transform({ created }, ({ created }) => (created as any)?.order?.id as string)

    const attachInput = transform({ v, newOrderId, input }, ({ v, newOrderId, input }) => ({
      v,
      new_order_id: newOrderId,
      decided_by: input.decided_by ?? null,
    }))
    const attached = attachReplacementStep(attachInput)
    const sendInput = transform({ v, newOrderId }, ({ v, newOrderId }) => ({ bill_id: v.bill_id, new_order_id: newOrderId }))
    const sent = sendReplacementStep(sendInput)
    // #2732 — the producer hears that a replacement is on order (app + WhatsApp).
    const replacementNotice = transform({ v, newOrderId }, ({ v, newOrderId }) => ({
      failed_order_id: v.failed_order_id,
      replacement_id: newOrderId,
      supplier_partner_id: v.supplier_partner_id ?? null,
      try_number: v.try_number,
    }))
    notifyProducerOfReplacementStep(replacementNotice)

    const result = transform({ v, newOrderId, attached, sent }, ({ v, newOrderId, attached, sent }) => ({
      replacement_id: newOrderId,
      replaces_order_id: v.failed_order_id,
      try_number: v.try_number,
      bill_id: v.bill_id,
      credit_id: attached.credit_id,
      sent_to_supplier: sent.sent,
    }))
    return new WorkflowResponse(result)
  }
)

// ─── Give up and return the money ────────────────────────────────────────────

export type ReturnPurchaseMoneyInput = { inventory_order_id: string; notes: string; decided_by?: string | null }

export const returnPurchaseMoneyStep = createStep(
  "return-producer-purchase-money-step",
  async (input: ReturnPurchaseMoneyInput, { container }) => {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const order = await loadOrder(container, input.inventory_order_id)
    const replacement = order ? await liveReplacementOf(container, order.id) : null
    const credits = order?.bill?.id ? await activeCreditsFor(svc, order.bill.id, order.id) : []
    // The same preconditions as a replacement, without the supplier/price ones.
    assertReplaceable({
      order,
      replacement_id: replacement?.id ?? null,
      returned: credits.some((c) => ["returned_to_producer", "replacements_exhausted"].includes(c.reason)),
      try_number: 0,
      chain_supplier_ids: [],
      new_supplier_id: "",
      budget: 1,
      new_total: 1,
    })
    if (!input.notes?.trim()) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say why the money is going back — the producer reads it.")
    }
    const amount = round2(buyerPayable(order, order.charges ?? []))
    const row = await svc.createPurchaseBillAdjustments({
      bill_id: order.bill.id,
      kind: "credit",
      reason: "returned_to_producer",
      amount,
      inventory_order_id: order.id,
      notes: input.notes.trim(),
      created_by: input.decided_by ?? null,
    })
    const settled = await settleBillAfterCredit(container, order.bill.id, `${order.id} will not be replaced`)
    await logActivity(svc, order.id, null, input.decided_by ?? null, `Not replaced — ${amount} goes back to the producer`, {
      credit_id: row.id,
    })
    return new StepResponse(
      { credit_id: row.id as string, bill_id: order.bill.id as string, amount, refund_due: settled.refund_due },
      { id: row.id as string, bill_id: order.bill.id as string }
    )
  },
  async (comp, { container }) => {
    if (!comp) return
    await undoCreditForCheck(container, { cancelled: [], created: comp.id, bill_id: comp.bill_id })
  }
)

export const returnPurchaseMoneyWorkflow = createWorkflow(
  "return-producer-purchase-money-workflow",
  function (input: ReturnPurchaseMoneyInput) {
    const returned = returnPurchaseMoneyStep(input)
    // #2732 — the producer hears the money is coming back (app + WhatsApp).
    const moneyNotice = transform({ input, returned }, ({ input, returned }) => ({
      inventory_order_id: input.inventory_order_id,
      credit_id: returned.credit_id,
      amount: returned.amount,
      notes: input.notes ?? null,
    }))
    notifyProducerOfMoneyBackStep(moneyNotice)
    return new WorkflowResponse(returned)
  }
)

// ─── Record money actually sent back ─────────────────────────────────────────

export const REFUND_METHODS = ["payu_refund", "bank_transfer", "upi", "other"] as const

export type RecordBillRefundInput = {
  bill_id: string
  amount: number
  method: (typeof REFUND_METHODS)[number]
  reference?: string | null
  notes?: string | null
  created_by?: string | null
}

/** PURE — exported for unit tests. */
export function assertRefundAllowed(refundDue: number, amount: number): void {
  if (!(amount > 0)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "A refund needs an amount above 0.")
  if (amount > refundDue + 0.005) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      refundDue > 0
        ? `Only ${refundDue} is due back to the producer on this bill.`
        : "Nothing is due back to the producer on this bill."
    )
  }
}

export const recordBillRefundStep = createStep(
  "record-purchase-bill-refund-step",
  async (input: RecordBillRefundInput, { container }) => {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const bill = await svc.retrievePurchaseBill(input.bill_id, { relations: ["payments", "adjustments"] }).catch(() => null)
    if (!bill) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bill not found.")
    const amount = round2(Number(input.amount))
    assertRefundAllowed(billRefundDue(bill, bill.payments ?? [], bill.adjustments ?? []), amount)
    const row = await svc.createPurchaseBillAdjustments({
      bill_id: bill.id,
      kind: "refund",
      reason: "refund",
      amount,
      method: input.method,
      reference: input.reference?.trim() || null,
      notes: input.notes?.trim() || null,
      created_by: input.created_by ?? null,
    })
    return new StepResponse({ refund_id: row.id as string }, row.id as string)
  },
  async (id, { container }) => {
    if (!id) return
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    await svc.updatePurchaseBillAdjustments({ id, status: "cancelled" }).catch(() => null)
  }
)

export const recordBillRefundWorkflow = createWorkflow(
  "record-purchase-bill-refund-workflow",
  function (input: RecordBillRefundInput) {
    // A double tap used to record the refund twice (each read the same refund due).
    const key = transform({ input }, ({ input }) => `purchase-bill:${input.bill_id}`)
    acquireLockStep({ key, timeout: 30, ttl: 60 })
    const out = recordBillRefundStep(input)
    releaseLockStep({ key })
    return new WorkflowResponse(out)
  }
)
