import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createPayuLink } from "../../api/admin/lib/create-payu-link"
import { verifiedTxnIsFor, verifyPayuTransaction, type VerifyResult } from "../../api/store/payu/lib/verify-payment"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { billReleased, nextBillStatus } from "../../modules/inventory_orders/lib/purchase-bill"
import { startBillJobs } from "../../workflows/design-inquiries/start-estimate-job"
import { cancelOpenBillPayment } from "./cancel-open-bill-payment"
import { activateBillMaterials, billsWithWaitingJobs } from "../jyt-materials"
import { sendInventoryOrderToPartnerWorkflow } from "../../workflows/inventory_orders/send-to-partner"
import { verifyBalanceLinkViaOneApi } from "./payu-balance"
import { alertUnmatchedPayuPayment } from "./payu-payment-issues"

/**
 * #2732 S1b — a producer pays a purchase bill over PayU.
 *
 * The link carries `pbill:<payment id>` in `udf1` (a cart link carries the cart
 * id, a balance link `balance:<schedule id>`), and the shared link webhook
 * branches on the prefix.
 *
 * 🔴 The webhook is never trusted on its own. The transaction is re-verified
 * with PayU (classic verify_payment, then the link's own transactions by
 * invoice) for at least the amount asked, exactly as the balance rail does.
 * Only then is the payment recorded and the bill's orders sent to suppliers.
 */
export const PURCHASE_BILL_LINK_PREFIX = "pbill:"

export const purchaseBillLinkRef = (paymentId: string) => `${PURCHASE_BILL_LINK_PREFIX}${paymentId}`

/** The payment id a webhook's `udf1` points at, or null when it is not a purchase-bill link. */
export const billPaymentIdFromLinkRef = (udf1: unknown): string | null => {
  const s = String(udf1 ?? "")
  if (!s.startsWith(PURCHASE_BILL_LINK_PREFIX)) return null
  const id = s.slice(PURCHASE_BILL_LINK_PREFIX.length).trim()
  return id || null
}

/**
 * The bill money on this one belongs to now. Fabric that moved onto a shared
 * bill left its own bill `cancelled` with `merged_into_bill_id`; a payment
 * that still lands on the old link pays the shared bill, so it is neither lost
 * nor asked for twice. Null when there is no live bill to put it on.
 */
export async function liveBillFor(container: any, billId: string): Promise<{ id: string } | null> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  let bill = await svc.retrievePurchaseBill(billId).catch(() => null)
  for (let i = 0; i < 5 && bill?.status === "cancelled" && bill.merged_into_bill_id; i++) {
    bill = await svc.retrievePurchaseBill(bill.merged_into_bill_id).catch(() => null)
  }
  return bill && bill.status !== "cancelled" ? bill : null
}

/** Never throws: a missing link is a returned reason, and the payment row still exists. */
export async function createPurchaseBillPayuLink(
  container: any,
  input: { payment_id: string; bill_id: string; buyer_partner_id: string; amount: number; kind: string; what?: string }
): Promise<{ url: string | null; invoice_number: string | null; reason: string | null }> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  let customer: { name?: string; email?: string; mobileNumber?: string } | undefined
  try {
    const { data } = await query.graph({
      entity: "partners",
      fields: ["id", "name", "admins.email", "admins.phone"],
      filters: { id: input.buyer_partner_id },
    })
    const p = data?.[0]
    const admin = (p?.admins ?? [])[0]
    customer = { name: p?.name || undefined, email: admin?.email || undefined, mobileNumber: admin?.phone || undefined }
  } catch {
    /* a link without customer details is still a link */
  }
  const label = input.kind === "deposit" ? "Deposit" : input.kind === "balance" ? "Balance" : "Payment"
  const created = await createPayuLink(
    {
      amount: input.amount,
      description: `${label} for ${input.what ?? "materials"} (bill ${input.bill_id})`,
      customer,
      reference: purchaseBillLinkRef(input.payment_id),
    },
    logger
  )
  if (!created.payment_link) {
    logger?.warn?.(`[purchase-bill] PayU link not created for payment=${input.payment_id}: ${created.error ?? "no link"}`)
    return {
      url: null,
      invoice_number: null,
      reason: "We could not create the payment link just now. Please try again in a minute or contact JYT.",
    }
  }
  return { url: created.payment_link, invoice_number: created.invoice_number, reason: null }
}

/**
 * Money is in and something did not follow: say so where a human looks (the
 * admin feed), not only in a log line nobody reads. Never throws.
 */
export async function alertAdmin(container: any, title: string, description: string) {
  try {
    const notifications: any = container.resolve(Modules.NOTIFICATION)
    await notifications.createNotifications([
      { to: "", channel: "feed", template: "admin-ui", data: { title, description } },
    ])
  } catch (e: any) {
    container.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[purchase-bill] admin feed post failed: ${e?.message ?? e}`)
  }
}

export type SettleDeps = {
  /** `ref` is the udf1 the txn must have been paid against (PayU's answer must carry it). */
  verifyTransaction?: (txnid: string, minAmount?: number, ref?: string) => Promise<VerifyResult | null>
  verifyInvoice?: (
    invoice: string,
    minAmount?: number
  ) => Promise<{ paid: boolean; transaction_id?: string | null } | null>
}

export type SettleResult = {
  settled: boolean
  payment_id: string
  bill_id: string | null
  reason: string
  sent_order_ids: string[]
  /** #2753 S2e — makers' jobs on the bill that went out with this payment. */
  started_job_ids?: string[]
}

/**
 * Send every order on the bill that has not gone to its supplier yet. Each
 * order on its own: one failure must not hold back the others, and the money
 * is already real. A repeat run sends nothing twice — send-to-partner refuses
 * an order that is no longer Pending or already claimed.
 */
export async function sendBillOrdersToSuppliers(container: any, billId: string): Promise<string[]> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  // A clubbed bill sends nothing until its whole first payment is in.
  const owner = await (container.resolve(ORDER_INVENTORY_MODULE) as any)
    .retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] })
    .catch(() => null)
  if (owner && owner.first_payment_amount != null && !billReleased(owner, owner.payments ?? [], owner.adjustments ?? [])) return []
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "status", "cancelled_at", "supplier_partner_id", "partner_assignment_id", "metadata", "partner.id"],
    filters: { bill_id: billId },
  })
  const sent: string[] = []
  for (const o of data ?? []) {
    const linked = Array.isArray(o.partner) ? o.partner.length > 0 : !!o.partner
    // `cancelled_at` comes first, the status a moment later: never send one being cancelled.
    if (o.status !== "Pending" || o.cancelled_at || linked || o.partner_assignment_id || !o.supplier_partner_id) continue
    try {
      await sendInventoryOrderToPartnerWorkflow(container).run({
        input: {
          inventoryOrderId: o.id,
          partnerId: o.supplier_partner_id,
          notes: o.metadata?.buyer_notes ?? undefined,
        },
      })
      sent.push(o.id)
      // #3062 slice 3 — delivered straight to a maker: they hear it is coming.
      // Required when first needed: supplier-to-maker pulls in the run-material
      // readers, which must not load while this file is still loading.
      await (require("../supplier-to-maker") as typeof import("../supplier-to-maker")).notifyMakerFabricComing(container, o.id)
      // Bought with "decide later": the supplier keeps it ready and does not ship.
      await (require("../purchase-drop") as typeof import("../purchase-drop")).notifySupplierHold(container, o.id)
    } catch (e: any) {
      logger?.error?.(`[purchase-bill] bill=${billId} paid but order=${o.id} could not be sent: ${e?.message ?? e}`)
      await alertAdmin(
        container,
        "Paid purchase not sent to supplier",
        `Bill ${billId} is paid but order ${o.id} could not be sent to its supplier: ${e?.message ?? e}. Send it from the admin (send to partner), or a repeat PayU webhook will retry.`
      )
    }
  }
  return sent
}

/**
 * #2990 — money on a bill makes its JYT material lines the producer's. A maker
 * job on the same design that was waiting for that payment is looked at again
 * (it may still wait for the maker to count the fabric in).
 */
export async function activatePaidBillMaterials(container: any, billId: string): Promise<void> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const designs = await activateBillMaterials(container, billId)
    for (const designId of designs) {
      for (const otherBill of await billsWithWaitingJobs(container, designId)) {
        await startBillJobs(container, otherBill)
      }
    }
  } catch (e: any) {
    logger?.error?.(`[purchase-bill] bill=${billId} paid but its JYT material lines could not be released: ${e?.message ?? e}`)
  }
}

export async function settlePurchaseBillPayment(
  container: any,
  paymentId: string,
  payload: Record<string, any>,
  deps: SettleDeps = {}
): Promise<SettleResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const txnid = String(payload.txnid || "")

  const payment = await svc.retrievePurchaseBillPayment(paymentId).catch(() => null)
  if (!payment) {
    return { settled: false, payment_id: paymentId, bill_id: null, reason: "payment_not_found", sent_order_ids: [] }
  }
  let billId: string = payment.bill_id
  let movedFrom: string | null = null

  if (payment.status === "paid") {
    // PayU sends the webhook twice. Recording again would double the money;
    // re-trying the send is harmless and heals an order whose first send failed.
    const sent = await sendBillOrdersToSuppliers(container, billId)
    await activatePaidBillMaterials(container, billId)
    const started = await startBillJobs(container, billId)
    return { settled: true, payment_id: paymentId, bill_id: billId, reason: "already_paid", sent_order_ids: sent, started_job_ids: started }
  }
  const lateOnCancelled = payment.status === "cancelled"
  if (lateOnCancelled) {
    logger?.warn?.(`[purchase-bill] PayU webhook for CANCELLED payment=${paymentId} (txn ${txnid}) — verifying`)
    const owner = await liveBillFor(container, billId)
    if (owner && owner.id !== billId) {
      movedFrom = billId
      billId = owner.id
    }
    if (!owner) {
      // A withdrawn bill owes nothing; money on it is a refund for a person to send.
      await alertAdmin(
        container,
        "PayU payment on a cancelled bill",
        `A PayU webhook arrived for payment ${paymentId} (txn ${txnid}) on cancelled bill ${billId}. If PayU took the money, refund it and record the refund.`
      )
      return { settled: false, payment_id: paymentId, bill_id: billId, reason: "payment_cancelled", sent_order_ids: [] }
    }
    // #2753 — the link was switched off (replaced, credited, or cancelled by
    // an admin) but the producer paid it before PayU caught up. Money PayU
    // confirms is real: it is recorded below like any payment — never left
    // for a person to remember, or the bill would ask for it twice. Anything
    // beyond what is owed shows as refund_due.
  }

  const expected = Number(payment.amount)
  const ref = purchaseBillLinkRef(paymentId)
  const verify =
    deps.verifyTransaction ??
    (async (id: string, min?: number) => {
      const key = process.env.PAYU_MERCHANT_KEY
      const salt = process.env.PAYU_MERCHANT_SALT
      if (!key || !salt || !id) return null
      return verifyPayuTransaction({ key, salt, mode: process.env.PAYU_MODE, txnid: id, minAmount: min })
    })

  // The txnid that is recorded: only one PayU tied to THIS payment.
  let paidTxnid: string | null = null
  let paid = false
  let answer: VerifyResult | null = null
  try {
    const v = await verify(txnid, expected, ref)
    answer = v
    if (v?.paid && verifiedTxnIsFor(v, ref)) {
      paid = true
      paidTxnid = txnid || null
    } else if (v?.paid) {
      // 🔴 A real payment — but PayU says it was for something else (or did not say).
      logger?.warn?.(`[purchase-bill] txn ${txnid} is paid but not for payment=${paymentId}; not counting it`)
    }
  } catch (e: any) {
    logger?.warn?.(`[purchase-bill] PayU verify error for txn ${txnid}: ${e?.message ?? e}`)
  }
  if (!paid && payment.payu_invoice) {
    try {
      // The link's own invoice is ours, so a payment found there is this payment's.
      const byInvoice = await (deps.verifyInvoice ?? verifyBalanceLinkViaOneApi)(String(payment.payu_invoice), expected)
      paid = !!byInvoice?.paid
      if (paid) paidTxnid = byInvoice?.transaction_id ? String(byInvoice.transaction_id) : null
    } catch (e: any) {
      logger?.warn?.(`[purchase-bill] PayU OneAPI check error for invoice ${payment.payu_invoice}: ${e?.message ?? e}`)
    }
  }
  if (!paid) {
    await alertUnmatchedPayuPayment(container, { claimed: ref, txnid, verified: answer })
    return { settled: false, payment_id: paymentId, bill_id: billId, reason: "not_verified", sent_order_ids: [] }
  }

  // One PayU transaction pays one thing.
  if (paidTxnid) {
    const [other] = await svc.listPurchaseBillPayments({ payu_txnid: paidTxnid }, { take: 1 })
    if (other && other.id !== paymentId) {
      await alertAdmin(
        container,
        "PayU payment refused: transaction already used",
        `Txn ${paidTxnid} is already recorded on payment ${other.id}; a webhook tried to count it again on payment ${paymentId} (bill ${billId}). Nothing was recorded.`
      )
      return { settled: false, payment_id: paymentId, bill_id: billId, reason: "txn_already_used", sent_order_ids: [] }
    }
  }

  // Claimed with one conditional UPDATE so PayU's second webhook records it once.
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  let won: any
  try {
    won = await pg.raw(
      `update inventory_purchase_bill_payment set status = 'paid', bill_id = ?, payu_txnid = ?, paid_at = now(), updated_at = now()
        where id = ? and deleted_at is null and status ${lateOnCancelled ? "= 'cancelled'" : "not in ('paid', 'cancelled')"}
        returning id`,
      [billId, paidTxnid, paymentId]
    )
  } catch (e: any) {
    if (String(e?.code) === "23505") {
      // The unique index on payu_txnid caught a race the read above missed.
      await alertAdmin(
        container,
        "PayU payment refused: transaction already used",
        `Txn ${paidTxnid} is already recorded on another purchase-bill payment; it was not counted again on payment ${paymentId} (bill ${billId}).`
      )
      return { settled: false, payment_id: paymentId, bill_id: billId, reason: "txn_already_used", sent_order_ids: [] }
    }
    throw e
  }
  if (!(won?.rows ?? []).length) {
    // Switched off while PayU was answering (its fabric moved to another bill,
    // or the link was replaced): the money is real, so take the late path once.
    const now = await svc.retrievePurchaseBillPayment(paymentId).catch(() => null)
    if (!lateOnCancelled && now?.status === "cancelled") return settlePurchaseBillPayment(container, paymentId, payload, deps)
    return { settled: true, payment_id: paymentId, bill_id: billId, reason: "already_paid", sent_order_ids: [] }
  }
  if (lateOnCancelled) {
    await alertAdmin(
      container,
      "PayU payment on a switched-off link — recorded",
      `Payment ${paymentId} (txn ${paidTxnid ?? txnid}, ₹${expected}) on bill ${billId} arrived on a link that had been switched off. PayU confirmed it, so it is recorded on the bill${movedFrom ? ` (its fabric had moved there from bill ${movedFrom})` : ""}. Check the bill: anything paid beyond what is owed shows as refund due.`
    )
  }

  // The shared bill's open link still asks for money that has just come in.
  if (movedFrom) await cancelOpenBillPayment(container, billId, "money arrived on the fabric's earlier link").catch(() => null)

  const bill = await svc.retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] })
  await svc.updatePurchaseBills({ id: billId, status: nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? []) })
  logger?.info?.(`[purchase-bill] payment=${paymentId} bill=${billId} PAID over PayU — txn ${txnid}, ${expected}`)

  const sent = await sendBillOrdersToSuppliers(container, billId)
  // #2990 — JYT material on the bill is the producer's now.
  await activatePaidBillMaterials(container, billId)
  // #2753 S2e — a maker's job on the bill goes out on the first money too.
  const started = await startBillJobs(container, billId)
  return { settled: true, payment_id: paymentId, bill_id: billId, reason: "paid", sent_order_ids: sent, started_job_ids: started }
}
