import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { orderPayableCeiling } from "../../modules/inventory_orders/lib/order-charges"
import { balanceHeldForQualityCheck } from "../../modules/inventory_orders/lib/purchase-bill-job"
import {
  BillMode,
  DEFAULT_DEPOSIT_PCT,
  billTotalFromCeilings,
  nextBillStep,
} from "../../modules/inventory_orders/lib/purchase-bill"
import { createPurchaseBillPayuLink, settlePurchaseBillPayment } from "../../lib/payments/purchase-bill-payu"
import { deactivatePayuLink } from "../../lib/payments/payu-link-admin"
import { decideOpenLink, readPayuLinkState } from "../../lib/payments/payu-link-state"

/**
 * #2732 S1b — put a producer's purchases on ONE bill and ask for the money.
 *
 * One bill, one payment, every supplier order sent together once paid. A
 * purchase can be on one bill only; asking again for the same purchases
 * returns the same bill and, while it is still open, the same PayU link.
 */

type PurchaseOrderRow = {
  id: string
  status: string
  buyer_partner_id: string | null
  supplier_partner_id: string | null
  currency_code: string | null
  total_price: number | string
  bill_id?: string | null
  bill?: { id: string } | null
  charges?: any[]
}

/** PURE — exported for unit tests. The bill these purchases may go on, or a refusal. */
export function assertOrdersBillable(
  buyerPartnerId: string,
  requestedIds: string[],
  orders: PurchaseOrderRow[]
): { reuse_bill_id: string | null; currency_code: string } {
  const ids = Array.from(new Set(requestedIds))
  if (!ids.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose at least one purchase to pay for.")
  }
  const byId = new Map(orders.map((o) => [o.id, o]))
  for (const id of ids) {
    const o = byId.get(id)
    // Someone else's purchase reads exactly like a missing one.
    if (!o || o.buyer_partner_id !== buyerPartnerId) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Purchase ${id} not found.`)
    }
    if (o.status !== "Pending") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Purchase ${id} is ${o.status}; only purchases waiting for payment can be billed.`
      )
    }
    if (!o.supplier_partner_id) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Purchase ${id} has no supplier.`)
    }
  }
  const chosen = ids.map((id) => byId.get(id)!)
  const currencies = new Set(chosen.map((o) => String(o.currency_code || "inr").toLowerCase()))
  if (currencies.size !== 1) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Purchases in different currencies cannot share a bill.")
  }
  const currency = Array.from(currencies)[0]
  if (currency !== "inr") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Payment through JYT is in INR; this purchase is in ${currency.toUpperCase()}.`
    )
  }

  const billIds = new Set(chosen.map((o) => o.bill_id ?? o.bill?.id ?? null))
  if (billIds.size === 1 && !billIds.has(null)) {
    return { reuse_bill_id: Array.from(billIds)[0] as string, currency_code: currency }
  }
  if (billIds.size > 1 || !billIds.has(null)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Some of these purchases are already on another bill. Pay that bill instead."
    )
  }
  return { reuse_bill_id: null, currency_code: currency }
}

export type CreatePurchaseBillInput = {
  buyer_partner_id: string
  purchase_ids: string[]
  payment_mode: BillMode
  deposit_pct?: number
}

const loadOrders = async (container: any, ids: string[]): Promise<PurchaseOrderRow[]> => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "status",
      "buyer_partner_id",
      "supplier_partner_id",
      "currency_code",
      "total_price",
      "bill.id",
      "charges.type",
      "charges.amount",
    ],
    filters: { id: ids },
  })
  return (data ?? []) as PurchaseOrderRow[]
}

export const putPurchasesOnBillStep = createStep(
  "put-purchases-on-bill-step",
  async (input: CreatePurchaseBillInput, { container }) => {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const orders = await loadOrders(container, input.purchase_ids)
    const { reuse_bill_id, currency_code } = assertOrdersBillable(
      input.buyer_partner_id,
      input.purchase_ids,
      orders
    )
    if (reuse_bill_id) {
      // Same purchases, same bill: the bill's set must be exactly these.
      const bill = await svc.retrievePurchaseBill(reuse_bill_id, { relations: ["orders"] })
      const onBill = new Set((bill.orders ?? []).map((o: any) => o.id))
      const asked = new Set(input.purchase_ids)
      const same = onBill.size === asked.size && Array.from(asked).every((id) => onBill.has(id))
      if (!same) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "These purchases are on a bill with other purchases. Pay that bill instead."
        )
      }
      return new StepResponse({ bill_id: bill.id as string, created: false }, null)
    }

    const pct =
      input.payment_mode === "deposit"
        ? Math.min(99, Math.max(1, Math.round(input.deposit_pct ?? DEFAULT_DEPOSIT_PCT)))
        : null
    const total = billTotalFromCeilings(orders.map((o) => orderPayableCeiling(o as any, o.charges ?? [])))
    if (total <= 0) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "These purchases add up to nothing to pay.")
    }
    const bill = await svc.createPurchaseBills({
      buyer_partner_id: input.buyer_partner_id,
      currency_code,
      total,
      payment_mode: input.payment_mode,
      deposit_pct: pct,
    })
    await svc.updateInventoryOrders(input.purchase_ids.map((id) => ({ id, bill_id: bill.id })))
    return new StepResponse({ bill_id: bill.id as string, created: true }, { bill_id: bill.id, order_ids: input.purchase_ids })
  },
  async (comp, { container }) => {
    if (!comp) return
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    try {
      await svc.updateInventoryOrders(comp.order_ids.map((id: string) => ({ id, bill_id: null })))
      await svc.deletePurchaseBills(comp.bill_id)
    } catch {
      /* best-effort rollback */
    }
  }
)

/**
 * Open (or reuse) the payment for the bill's next step and mint its PayU link.
 * Shared by bill creation and by "pay the balance".
 */
/**
 * #2753 — switch off the bill's open (unpaid) payment link: the amount it asks
 * for is no longer right (a credit, a failed check) or nobody used it. The
 * payment row is cancelled and the PayU link deactivated, so the producer
 * cannot pay it; their next "Pay" mints a fresh link for what is due THEN.
 *
 * If PayU took money on it anyway, the webhook still records it — see
 * `settlePurchaseBillPayment` (money PayU confirms is never ignored).
 * Returns the cancelled payment id, or null when nothing was open.
 */
export async function cancelOpenBillPayment(
  container: any,
  billId: string,
  why: string,
  paymentId?: string
): Promise<{ payment_id: string; link_deactivated: boolean } | null> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const pending: any[] = await svc.listPurchaseBillPayments({ bill_id: billId, status: "pending" })
  const open = paymentId ? pending.find((p) => p.id === paymentId) : pending[0]
  if (!open) return null
  await svc.updatePurchaseBillPayments({
    id: open.id,
    status: "cancelled",
    metadata: { ...(open.metadata ?? {}), cancelled_reason: why, cancelled_at: new Date().toISOString() },
  })
  let deactivated = false
  if (open.payu_invoice) {
    const out = await deactivatePayuLink(String(open.payu_invoice)).catch(() => ({ ok: false, error: "threw" }))
    deactivated = !!out?.ok
  }
  return { payment_id: open.id as string, link_deactivated: deactivated }
}

export const BALANCE_HELD_FOR_QUALITY_CHECK =
  "The balance is due once you have checked the maker's work. Finish your 'Maker job quality check' task first."

export const openPurchaseBillPaymentStep = createStep(
  "open-purchase-bill-payment-step",
  async (input: { bill_id: string; buyer_partner_id: string }, { container }) => {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const bill = await svc.retrievePurchaseBill(input.bill_id, { relations: ["payments", "adjustments", "jobs"] }).catch(() => null)
    if (!bill || bill.buyer_partner_id !== input.buyer_partner_id) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bill not found.")
    }
    const payments = (bill.payments ?? []).filter((p: any) => !p.deleted_at)
    const step = nextBillStep(bill, payments, bill.adjustments ?? [])
    if (!step) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bill is already paid.")
    }
    // #2753 QC — a maker's job: the balance waits until the producer has checked the work.
    if (step.kind === "balance" && balanceHeldForQualityCheck(bill.jobs ?? [])) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, BALANCE_HELD_FOR_QUALITY_CHECK)
    }

    const open = payments.find((p: any) => p.status === "pending")
    if (open && open.kind === step.kind && Number(open.amount) === step.amount && open.payu_link) {
      // Ask PayU before handing the same link back: an abandoned attempt
      // leaves a one-payment link dead while PayU still calls it active.
      const decision = decideOpenLink(
        open.payu_invoice ? await readPayuLinkState(String(open.payu_invoice)) : null,
        new Date(),
        step.amount
      )
      if (decision.action === "reuse") {
        return new StepResponse({ payment_id: open.id as string, reused: true })
      }
      if (decision.action === "settle") {
        // Paid, but the webhook never landed. Record it (settle re-verifies with PayU).
        await settlePurchaseBillPayment(container, open.id, { txnid: decision.txnid ?? "" })
        return new StepResponse({ payment_id: open.id as string, reused: true })
      }
      if (decision.action === "wait") {
        const at = decision.until.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `A payment on this bill was started a few minutes ago and has not finished. If it went through, it will show here shortly. If it did not, try again after ${at}.`
        )
      }
      // "replace": falls through — the old payment is cancelled and its link switched off below.
    }
    if (open) {
      await svc.updatePurchaseBillPayments({ id: open.id, status: "cancelled" })
      // Switch the old link off at PayU too, so the producer cannot pay a
      // link we no longer expect. Best-effort: a payment on it still reaches
      // the webhook, which flags it to the admin feed.
      if (open.payu_invoice) {
        await deactivatePayuLink(String(open.payu_invoice)).catch(() => null)
      }
    }
    const payment = await svc.createPurchaseBillPayments({
      bill_id: bill.id,
      kind: step.kind,
      amount: step.amount,
    })
    const link = await createPurchaseBillPayuLink(container, {
      payment_id: payment.id,
      bill_id: bill.id,
      buyer_partner_id: bill.buyer_partner_id,
      amount: step.amount,
      kind: step.kind,
      // #2753 S2e — a bill for a maker's job, not materials.
      what: bill.metadata?.source === "estimate_job" ? "a maker's job" : undefined,
    })
    if (link.url) {
      await svc.updatePurchaseBillPayments({
        id: payment.id,
        payu_link: link.url,
        payu_invoice: link.invoice_number,
      })
    } else {
      await svc.updatePurchaseBillPayments({ id: payment.id, metadata: { link_reason: link.reason } })
    }
    return new StepResponse({ payment_id: payment.id as string, reused: false })
  }
)

export const createPurchaseBillWorkflow = createWorkflow(
  "create-purchase-bill-workflow",
  function (input: CreatePurchaseBillInput) {
    const placed = putPurchasesOnBillStep(input)
    const payment = openPurchaseBillPaymentStep({
      bill_id: placed.bill_id,
      buyer_partner_id: input.buyer_partner_id,
    })
    return new WorkflowResponse({ bill_id: placed.bill_id, payment_id: payment.payment_id })
  }
)

export const payPurchaseBillWorkflow = createWorkflow(
  "pay-purchase-bill-workflow",
  function (input: { bill_id: string; buyer_partner_id: string }) {
    const payment = openPurchaseBillPaymentStep(input)
    return new WorkflowResponse({ bill_id: input.bill_id, payment_id: payment.payment_id })
  }
)
