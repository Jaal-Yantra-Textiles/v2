import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../../../modules/inventory_orders"
import { viewInspection } from "../../../../modules/inventory_orders/lib/inspection-fee"
import { samplePriceOnJob } from "../../../../modules/inventory_orders/lib/sample-price"

import {
  billCreditsTotal,
  billEffectiveTotal,
  billPaidSoFar,
  billSettledSoFar,
  billWaivedSoFar,
  billRefundDue,
  billRefundedTotal,
  billPaidByCredit,
  nextBillStep,
} from "../../../../modules/inventory_orders/lib/purchase-bill"
import { balanceHeldForQualityCheck, estimateJobState } from "../../../../modules/inventory_orders/lib/purchase-bill-job"
import { materialHoldForJob, toMaterialLineView } from "../../../../lib/jyt-materials"
import { cardPaymentFor } from "../../../../lib/payments/purchase-bill-stripe"
import { buyerPayable } from "../../../../modules/inventory_orders/lib/buyer-fee"
import { MATERIAL_HOLD_MESSAGE } from "../../../../modules/inventory_orders/lib/jyt-material"

/**
 * #2732 S1b — a producer's bill as their portal shows it: the purchases on it,
 * what has been paid, what is due now, and the open payment link.
 * Null when the bill does not exist or is not this buyer's.
 *
 * #2732 S1c-b: also credits (what our quality check took off), refunds (money
 * sent back) and `refund_due` (what we still owe the producer). The admin
 * reads the same shape with `buyerPartnerId = null` (any buyer).
 */
export async function readPurchaseBill(container: any, buyerPartnerId: string | null, billId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  // The module service, not query.graph: the model is registered as
  // `PurchaseBill`, so query would look for `listInventoryPurchaseBills`.
  const [bill] = await svc.listPurchaseBills(
    buyerPartnerId ? { id: billId, buyer_partner_id: buyerPartnerId } : { id: billId },
    { relations: ["orders", "payments", "adjustments", "jobs", "jobs.checks", "materials"] }
  )
  if (!bill) return null

  const jobs = (bill.jobs ?? []).filter(Boolean)
  // #2990 — JYT's own materials on this bill. A `claiming` row never won its stock.
  const materials = (bill.materials ?? []).filter((m: any) => m && m.status !== "claiming")
  const supplierIds = Array.from(
    new Set(
      [
        ...(bill.orders ?? []).flatMap((o: any) => [o.supplier_partner_id, o.deliver_to_partner_id]),
        ...jobs.map((j: any) => j.maker_partner_id),
        ...materials.map((m: any) => m.maker_partner_id),
      ].filter(Boolean)
    )
  )
  const names = new Map<string, string>()
  if (supplierIds.length) {
    const { data: partners } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: supplierIds } })
    for (const p of partners ?? []) names.set(p.id, p.name)
  }

  const titles = new Map<string, string>()
  /** What each purchase puts on the bill: the supplier's price, courier and tax lines, and JYT's fee. */
  const buyerTotals = new Map<string, number>()
  const orderIds = (bill.orders ?? []).map((o: any) => o.id)
  if (orderIds.length) {
    const { data: rows } = await query.graph({
      entity: "inventory_orders",
      fields: ["id", "total_price", "jyt_fee_bps", "charges.type", "charges.amount", "orderlines.material_name", "orderlines.inventory_items.title"],
      filters: { id: orderIds },
    })
    for (const o of rows ?? []) {
      buyerTotals.set(o.id, buyerPayable(o, (o.charges ?? []).filter(Boolean)))
      const names = (o.orderlines ?? []).map((l: any) => l?.material_name ?? l?.inventory_items?.[0]?.title).filter(Boolean)
      if (names.length) titles.set(o.id, names.join(", "))
    }
  }

  const payments = (bill.payments ?? []).filter(Boolean)
  // #2990 — a paid job that has not gone out because of JYT fabric on its design.
  const materialHolds = new Map<string, string>()
  if (billSettledSoFar(payments as any) > 0) {
    for (const j of jobs.filter((x: any) => x.status === "awaiting_payment")) {
      const hold = await materialHoldForJob(container, j, { assign: false }).catch(() => null)
      if (hold) materialHolds.set(j.id, hold)
    }
  }
  const open = payments.find((p: any) => p.status === "pending") ?? null
  const adjustments = (bill.adjustments ?? []).filter(Boolean)
  const due = nextBillStep(bill as any, payments as any, adjustments as any)
  return {
    id: bill.id,
    status: bill.status,
    /** Founder 2026-12-28 — your transit-loss credit covers this bill: nothing to pay. */
    paid_by_credit: billPaidByCredit(bill as any, payments as any, adjustments as any),
    currency_code: bill.currency_code,
    total: Number(bill.total),
    /** Part of `total`: what couriers really cost, with no JYT fee. */
    courier_total: Number(bill.courier_rupees ?? 0),
    payment_mode: bill.payment_mode,
    deposit_pct: bill.deposit_pct ?? null,
    /** Fabric and making on one bill: what had to be in first (all of the fabric, and the making's deposit). */
    first_payment_amount: bill.first_payment_amount ?? null,
    paid: billPaidSoFar(payments as any),
    /** Steps JYT waived: recorded on the bill, no money came in. */
    waived: billWaivedSoFar(payments as any),
    credits: billCreditsTotal(adjustments as any),
    refunded: billRefundedTotal(adjustments as any),
    /** The total less credits — what the producer owes in all now. */
    owed_total: billEffectiveTotal(bill as any, adjustments as any),
    /** Money we still owe back to the producer. */
    refund_due: billRefundDue(bill as any, payments as any, adjustments as any),
    due_now: due,
    /**
     * #2753 QC — the balance is due but waits for the producer's quality
     * check of a maker's work; paying it is refused until then.
     */
    balance_on_hold: due?.kind === "balance" && balanceHeldForQualityCheck(jobs as any, bill as any),
    pay_link: open?.payu_link ?? null,
    /** A store that does not sell in rupees may pay by card in its own currency: which currency, or null. */
    card_currency: due ? (await cardPaymentFor(container, bill.buyer_partner_id).catch(() => null))?.currency ?? null : null,
    /** The open card page and the quote frozen on it, while it is still good. */
    card_page:
      open?.provider === "stripe" && open.stripe_url && open.quote_expires_at && new Date(open.quote_expires_at).getTime() > Date.now()
        ? {
            url: open.stripe_url,
            expires_at: new Date(open.quote_expires_at).toISOString(),
            amount_inr: Number(open.amount),
            charge_currency: open.charge_currency,
            charged_amount: Number(open.charged_amount),
            fx_rate: Number(open.fx_rate),
            fx_rate_date: open.fx_rate_date,
            fx_source: open.fx_source,
          }
        : null,
    pay_link_reason: open && !open.payu_link ? open.metadata?.link_reason ?? null : null,
    orders: (bill.orders ?? []).map((o: any) => ({
      id: o.id,
      status: o.status,
      total_price: Number(o.total_price ?? 0),
      buyer_total: buyerTotals.get(o.id) ?? Number(o.total_price ?? 0),
      /** What was ordered, for a bill that also holds a maker's work. */
      title: titles.get(o.id) ?? null,
      /** Sent straight to this maker, not to the producer's warehouse. */
      deliver_to: o.deliver_to_partner_id
        ? { id: o.deliver_to_partner_id, name: names.get(o.deliver_to_partner_id) ?? null }
        : null,
      replaces_order_id: o.replaces_order_id ?? null,
      supplier: o.supplier_partner_id ? { id: o.supplier_partner_id, name: names.get(o.supplier_partner_id) ?? null } : null,
    })),
    /** #2753 S2e — makers' jobs (accepted estimates) on this bill. */
    jobs: jobs.map((j: any) => ({
      id: j.id,
      status: j.status,
      /** Where the job stands — read this, not `status` (stays `sent` once the maker has it). */
      state: estimateJobState(j),
      amount: Number(j.amount),
      /** A sample's price in its parts; null on every other job. */
      sample_price: samplePriceOnJob(j),
      /** JYT's paid inspection, on this bill besides `amount`; null without one. */
      inspection: viewInspection(j),
      quantity: Number(j.quantity),
      design_id: j.design_id,
      design_inquiry_id: j.design_inquiry_id,
      production_run_id: j.production_run_id ?? null,
      quality_check_task_id: j.quality_check_task_id && j.quality_check_task_id !== "claiming" ? j.quality_check_task_id : null,
      quality_checked_at: j.quality_checked_at ?? null,
      maker: { id: j.maker_partner_id, name: names.get(j.maker_partner_id) ?? null },
      /** #2990 — paid, but waiting on JYT fabric: `material_unpaid` | `material_not_at_maker` | null. */
      material_hold: materialHolds.get(j.id) ?? null,
      material_hold_message: materialHolds.has(j.id)
        ? `Waiting: ${MATERIAL_HOLD_MESSAGE[materialHolds.get(j.id) as keyof typeof MATERIAL_HOLD_MESSAGE]}.`
        : null,
    })),
    /**
     * #2990 — JYT's own materials attached to a design: cost, fee and GST
     * apart. `terms: on_account` = taken without paying first; still owed.
     */
    materials: materials.map((m: any) => toMaterialLineView({ ...m, bill_id: bill.id }, { maker_name: names.get(m.maker_partner_id) ?? null })),
    payments: payments
      .filter((p: any) => p.status !== "cancelled")
      .map((p: any) => ({
        id: p.id,
        kind: p.kind,
        amount: Number(p.amount),
        status: p.status,
        paid_at: p.paid_at ?? null,
        waived_at: p.waived_at ?? null,
        waived_reason: p.waived_reason ?? null,
      })),
    adjustments: adjustments
      .filter((a: any) => a.status !== "cancelled")
      .map((a: any) => ({
        id: a.id,
        kind: a.kind,
        reason: a.reason,
        amount: Number(a.amount),
        inventory_order_id: a.inventory_order_id ?? null,
        purchase_bill_material_id: a.purchase_bill_material_id ?? null,
        method: a.method ?? null,
        reference: a.reference ?? null,
        notes: a.notes ?? null,
        created_at: a.created_at,
      })),
    created_at: bill.created_at,
  }
}
