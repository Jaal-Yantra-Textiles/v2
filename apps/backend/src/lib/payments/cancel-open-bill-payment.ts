import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { deactivatePayuLink } from "./payu-link-admin"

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
  // Paid between the read and now: it stays paid (never cancelled under the money).
  if (!(await cancelPendingBillPayment(container, open.id, { cancelled_reason: why }))) return null
  let deactivated = false
  if (open.payu_invoice) {
    const out = await deactivatePayuLink(String(open.payu_invoice)).catch(() => ({ ok: false, error: "threw" }))
    deactivated = !!out?.ok
  }
  return { payment_id: open.id as string, link_deactivated: deactivated }
}

/**
 * Cancel ONE payment only while it is still pending: a single conditional
 * UPDATE, the same row the PayU settle claims (pending → paid), so exactly
 * one of them wins. A plain update used to cancel a payment that was paid a
 * moment earlier. Returns whether this call cancelled it.
 */
export async function cancelPendingBillPayment(
  container: any,
  paymentId: string,
  metadata: Record<string, unknown> = {}
): Promise<boolean> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const won = await pg.raw(
    `update inventory_purchase_bill_payment
        set status = 'cancelled',
            metadata = coalesce(metadata, '{}'::jsonb) || ?::jsonb,
            updated_at = now()
      where id = ? and status = 'pending' and deleted_at is null
      returning id`,
    [JSON.stringify({ ...metadata, cancelled_at: new Date().toISOString() }), paymentId]
  )
  return (won?.rows ?? []).length > 0
}
