import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../../../modules/inventory_orders"

import {
  billPaidSoFar,
  nextBillStep,
} from "../../../../modules/inventory_orders/lib/purchase-bill"

/**
 * #2732 S1b — a producer's bill as their portal shows it: the purchases on it,
 * what has been paid, what is due now, and the open payment link.
 * Null when the bill does not exist or is not this buyer's.
 */
export async function readPurchaseBill(container: any, buyerPartnerId: string, billId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  // The module service, not query.graph: the model is registered as
  // `PurchaseBill`, so query would look for `listInventoryPurchaseBills`.
  const [bill] = await svc.listPurchaseBills(
    { id: billId, buyer_partner_id: buyerPartnerId },
    { relations: ["orders", "payments"] }
  )
  if (!bill) return null

  const supplierIds = Array.from(new Set((bill.orders ?? []).map((o: any) => o.supplier_partner_id).filter(Boolean)))
  const names = new Map<string, string>()
  if (supplierIds.length) {
    const { data: partners } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: supplierIds } })
    for (const p of partners ?? []) names.set(p.id, p.name)
  }

  const payments = (bill.payments ?? []).filter(Boolean)
  const open = payments.find((p: any) => p.status === "pending") ?? null
  const due = nextBillStep(bill as any, payments as any)
  return {
    id: bill.id,
    status: bill.status,
    currency_code: bill.currency_code,
    total: Number(bill.total),
    payment_mode: bill.payment_mode,
    deposit_pct: bill.deposit_pct ?? null,
    paid: billPaidSoFar(payments as any),
    due_now: due,
    pay_link: open?.payu_link ?? null,
    pay_link_reason: open && !open.payu_link ? open.metadata?.link_reason ?? null : null,
    orders: (bill.orders ?? []).map((o: any) => ({
      id: o.id,
      status: o.status,
      total_price: Number(o.total_price ?? 0),
      supplier: o.supplier_partner_id ? { id: o.supplier_partner_id, name: names.get(o.supplier_partner_id) ?? null } : null,
    })),
    payments: payments
      .filter((p: any) => p.status !== "cancelled")
      .map((p: any) => ({ id: p.id, kind: p.kind, amount: Number(p.amount), status: p.status, paid_at: p.paid_at ?? null })),
    created_at: bill.created_at,
  }
}
