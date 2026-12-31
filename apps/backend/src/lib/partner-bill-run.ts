import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { readPartnerPaymentSummary } from "../api/admin/payments/partners/[id]/summary/route"
import PartnerCreditLink from "../links/partner-credit-link"
import { FX_RATES_MODULE } from "../modules/fx_rates"
import { INTERNAL_PAYMENTS_MODULE } from "../modules/internal_payments"
import { PARTNER_BILLING_MODULE } from "../modules/partner_billing"
import { PARTNER_PLAN_MODULE } from "../modules/partner-plan"
import { readShippingCharges } from "../modules/partner_billing/shipping-ledger"
import { JYT_LINK_MODULE } from "../modules/jyt_link"
import { linkShipmentsForBill } from "./jyt-link-bill"
import { paymentCollectedBy } from "./dropship-supplier-pay"
import { withHeldDeposits } from "./buying-requests/order-deposit"
import { COLLECTED_BY_FIELDS } from "./payments/collected-by"
import { pickupCashHolders } from "./pickup-cash"
import { onPartnerBillPaid } from "./partner-bill-payment"
import {
  BILL_CURRENCY,
  computePartnerBill,
  previousMonth,
  type BillFeeRow,
  type BillOffer,
  type BillPlanRenewal,
  type BillShipment,
  type ComputedBill,
} from "./partner-bill"

/**
 * Generate the monthly partner bills (#2732) for the calendar month before
 * `runAt`. Gathers each paid-plan partner's inputs, lets the pure
 * `computePartnerBill` decide the numbers, and — unless `dryRun` — saves:
 *
 * - the `partner_bill` row (one per partner per month: a re-run skips);
 * - its fees → `invoiced` (metadata.bill_id), so they are never billed twice;
 * - its plan renewals' pending payments → metadata.bill_id;
 * - offers it used → `remaining` counted down / `used`;
 * - the part taken from what JYT owes → an `adjustment` partner_credit,
 *   which the next payout absorbs.
 *
 * Sends nothing. Emailing the bill and its PayU link is a separate step.
 */

export type PartnerBillRunRow = {
  partner_id: string
  partner_name: string | null
  action: "created" | "would_create" | "exists" | "nothing_to_bill" | "error"
  bill_id?: string
  bill?: ComputedBill
  error?: string
}

/** Never fails a bill run: a missing module (or table) just adds no parcels. */
/**
 * #3062 — included parcels the partner's maker orders already took in the
 * period. They are decided when the order is placed and cannot be taken back,
 * so they come first; the bill's own parcels get what is left of the 5.
 */
export function makerOrdersIncludedIn(rows: any[], period: { start: Date; end: Date }): number {
  return (rows || []).filter((o) => {
    const t = new Date(o?.created_at ?? 0).getTime()
    return !!o?.courier_included && o.status !== "canceled" && t >= period.start.getTime() && t < period.end.getTime()
  }).length
}

async function includedAlreadyFor(container: any, partnerId: string, period: { start: Date; end: Date }): Promise<number> {
  try {
    const link: any = container.resolve(JYT_LINK_MODULE)
    const rows: any[] = await link.listLinkMakerOrders({ partner_id: partnerId, courier_included: true }, { take: null })
    return makerOrdersIncludedIn(rows, period)
  } catch {
    return 0
  }
}

async function linkParcelsFor(container: any, partnerId: string, alreadyBilled: Set<string>): Promise<BillShipment[]> {
  try {
    const link: any = container.resolve(JYT_LINK_MODULE)
    const rows: any[] = await link.listLinkShipments({ partner_id: partnerId, status: "booked" }, { take: null })
    return linkShipmentsForBill(rows, alreadyBilled)
  } catch {
    return []
  }
}

const monthsOf = (interval: unknown) => (String(interval || "").toLowerCase() === "yearly" ? 12 : 1)

export async function runPartnerBills(
  container: any,
  opts: { runAt?: Date; dryRun: boolean; partnerIds?: string[] }
): Promise<{ period: { start: string; end: string }; rows: PartnerBillRunRow[] }> {
  const runAt = opts.runAt ?? new Date()
  const period = previousMonth(runAt)
  const plans: any = container.resolve(PARTNER_PLAN_MODULE)
  const billing: any = container.resolve(PARTNER_BILLING_MODULE)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  // Partners on a PAID plan (own payment account, producer). Starter partners
  // pay their 15% inside each payout and never get a bill.
  const subs: any[] = await plans.listPartnerSubscriptions(
    { status: ["active", "past_due"], ...(opts.partnerIds?.length ? { partner_id: opts.partnerIds } : {}) },
    { relations: ["plan"], take: null }
  )
  const paidSubs = subs.filter((s) => Number(s?.plan?.price) > 0)
  const partnerIds = [...new Set(paidSubs.map((s) => String(s.partner_id)))]

  const rates: Record<string, number> = {}
  const rateFor = async (cur: string) => {
    const c = cur.toLowerCase()
    if (c === BILL_CURRENCY || c in rates) return
    try {
      const fx: any = container.resolve(FX_RATES_MODULE)
      const r = Number(await fx.getRate(c, BILL_CURRENCY))
      if (r > 0) rates[c] = r
    } catch {
      /* left out: computePartnerBill skips the line and says why */
    }
  }

  const rows: PartnerBillRunRow[] = []
  for (const partnerId of partnerIds) {
    let partnerName: string | null = null
    try {
      const { data: partners } = await query.graph({
        entity: "partner",
        fields: ["id", "name"],
        filters: { id: partnerId },
      })
      partnerName = partners?.[0]?.name ?? null

      const [existing] = await billing.listPartnerBills(
        { partner_id: partnerId, period_start: period.start },
        { take: 1 }
      )
      if (existing) {
        rows.push({ partner_id: partnerId, partner_name: partnerName, action: "exists", bill_id: existing.id })
        continue
      }

      // ── renewals: pending plan payments on this partner's subscriptions ──
      const mySubs = subs.filter((s) => String(s.partner_id) === partnerId)
      const pending: any[] = mySubs.length
        ? await plans.listSubscriptionPayments(
            { status: "pending", subscription_id: mySubs.map((s) => s.id) },
            { take: null }
          )
        : []
      const renewals: BillPlanRenewal[] = pending
        .filter((p) => !(p?.metadata as any)?.bill_id)
        .map((p) => {
          const sub = mySubs.find((s) => s.id === p.subscription_id)
          return {
            payment_id: p.id,
            subscription_id: String(p.subscription_id),
            plan_name: sub?.plan?.name || "Plan",
            months: monthsOf(sub?.plan?.interval),
            amount: Number(p.amount),
            currency_code: String(p.currency_code || "inr"),
            period_start: new Date(p.period_start || p.created_at).toISOString(),
          }
        })

      // ── fees: accrued, with who collected each order's money ──
      const feeRows: any[] = await billing.listPartnerFees(
        { partner_id: partnerId, status: "accrued" },
        { take: null }
      )
      // ── parcels: every JYT-booked label on this partner's orders, minus
      //    those an earlier bill already covered ──
      const allFeeRows: any[] = await billing.listPartnerFees({ partner_id: partnerId }, { take: null })
      const priorBills: any[] = await billing.listPartnerBills({ partner_id: partnerId }, { take: null })
      const alreadyBilled = new Set<string>()
      for (const b of priorBills) {
        for (const l of Array.isArray(b?.lines) ? b.lines : []) {
          if (l?.type === "shipping" && l.fulfillment_id) alreadyBilled.add(String(l.fulfillment_id))
        }
      }
      const parcels = allFeeRows.flatMap((f) =>
        readShippingCharges(f)
          .filter((c) => c.fulfillment_id && !alreadyBilled.has(String(c.fulfillment_id)))
          .map((c) => ({ fee: f, charge: c }))
      )

      const orderIds = [
        ...new Set([...feeRows, ...parcels.map((p) => p.fee)].map((f) => String(f.order_id))),
      ]
      const orders: any[] = orderIds.length
        ? (
            await query.graph({
              entity: "order",
              fields: ["id", "display_id", ...COLLECTED_BY_FIELDS],
              filters: { id: orderIds },
            })
          ).data || []
        : []
      await withHeldDeposits(container, orders)
      const byOrder = new Map(orders.map((o: any) => [String(o.id), o]))
      const pickupCash = await pickupCashHolders(container, orderIds)
      const fees: BillFeeRow[] = feeRows.map((f) => {
        const o = byOrder.get(String(f.order_id))
        return {
          id: f.id,
          order_id: String(f.order_id),
          display_id: o?.display_id ?? null,
          currency_code: String(f.currency_code || "inr"),
          fee_amount: Number(f.fee_amount),
          commission_amount: f.commission_amount != null ? Number(f.commission_amount) : null,
          payment_gateway_amount: f.payment_gateway_amount != null ? Number(f.payment_gateway_amount) : null,
          status: String(f.status),
          accrued_at: f.accrued_at ? new Date(f.accrued_at).toISOString() : null,
          // An order we cannot read is treated as JYT-collected: never bill
          // a fee we cannot prove the partner kept the money for.
          collected_by: o ? paymentCollectedBy(o, undefined, pickupCash.get(String(o.id)) === "seller") : "jyt",
        }
      })
      const shipments: BillShipment[] = parcels.map(({ fee, charge }) => {
        const o = byOrder.get(String(fee.order_id))
        return {
          fulfillment_id: String(charge.fulfillment_id),
          order_id: String(fee.order_id),
          display_id: o?.display_id ?? null,
          amount: charge.amount,
          currency_code: String(charge.currency_code || fee.currency_code || "inr"),
          carrier: charge.carrier,
          awb: charge.awb,
          recorded_at: charge.recorded_at,
          weight_kg: charge.weight_kg ?? null,
          // Unreadable order → JYT-collected → never billed (as for fees).
          collected_by: o ? paymentCollectedBy(o, undefined, pickupCash.get(String(o.id)) === "seller") : "jyt",
        }
      })
      // #343: parcels JYT booked for the partner's dedicated instance.
      shipments.push(...(await linkParcelsFor(container, partnerId, alreadyBilled)))
      for (const c of new Set([
        ...fees.map((f) => f.currency_code),
        ...renewals.map((r) => r.currency_code),
        ...shipments.map((p) => p.currency_code),
      ])) {
        await rateFor(c)
      }

      const offerRows: any[] = await billing.listPartnerBillingOffers(
        { partner_id: partnerId, status: "active" },
        { take: null, order: { created_at: "ASC" } }
      )
      const offers: BillOffer[] = offerRows.map((o) => ({
        id: o.id,
        kind: o.kind,
        value: Number(o.value),
        remaining: o.remaining == null ? null : Number(o.remaining),
        status: o.status,
        expires_at: o.expires_at ? new Date(o.expires_at).toISOString() : null,
        reason: o.reason,
      }))

      // ── what JYT owes, less credits already holding money back ──
      const summary: any = await readPartnerPaymentSummary(container, partnerId)
      const owedNow = Number(summary?.totals?.owed_now) || 0
      const { data: creditLinks } = await query.graph({
        entity: PartnerCreditLink.entryPoint,
        fields: ["partner_credit.*"],
        filters: { partner_id: partnerId },
      })
      const openCredits = (creditLinks || [])
        .map((r: any) => r?.partner_credit)
        .filter((c: any) => c && c.status === "Open" && String(c.currency_code || "inr").toLowerCase() === BILL_CURRENCY)
        .reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0)

      const bill = computePartnerBill({
        period,
        renewals,
        fees,
        shipments,
        included_already: await includedAlreadyFor(container, partnerId, period),
        offers,
        owed_now: owedNow,
        open_credits: openCredits,
        rates,
        now: runAt,
      })

      if (bill.empty) {
        rows.push({ partner_id: partnerId, partner_name: partnerName, action: "nothing_to_bill", bill })
        continue
      }
      if (opts.dryRun) {
        rows.push({ partner_id: partnerId, partner_name: partnerName, action: "would_create", bill })
        continue
      }

      const billId = await saveBill(container, { partnerId, period, bill, subscriptionId: mySubs[0]?.id ?? null })
      rows.push({ partner_id: partnerId, partner_name: partnerName, action: "created", bill_id: billId, bill })
    } catch (e: any) {
      rows.push({ partner_id: partnerId, partner_name: partnerName, action: "error", error: e?.message || String(e) })
    }
  }

  return { period: { start: period.start.toISOString(), end: period.end.toISOString() }, rows }
}

async function saveBill(
  container: any,
  input: { partnerId: string; period: { start: Date; end: Date }; bill: ComputedBill; subscriptionId: string | null }
): Promise<string> {
  const { partnerId, period, bill } = input
  const billing: any = container.resolve(PARTNER_BILLING_MODULE)
  const plans: any = container.resolve(PARTNER_PLAN_MODULE)

  const created = await billing.createPartnerBills({
    partner_id: partnerId,
    period_start: period.start,
    period_end: period.end,
    currency_code: bill.currency_code,
    status: bill.amount_due > 0 ? "open" : "paid",
    plan_amount: bill.plan_amount,
    fees_amount: bill.fees_amount,
    discount_amount: bill.discount_amount,
    deducted_amount: bill.deducted_amount,
    amount_due: bill.amount_due,
    lines: bill.lines,
    subscription_id: input.subscriptionId,
    paid_at: bill.amount_due > 0 ? null : new Date(),
    metadata: {
      offer_uses: bill.offer_uses,
      skipped: bill.skipped,
      shipping_amount: bill.shipping_amount,
      shipment_fulfillment_ids: bill.shipment_fulfillment_ids,
    },
  })
  const billId = String(created.id)

  // Fees → invoiced, keeping their metadata.
  if (bill.fee_ids.length) {
    const fees: any[] = await billing.listPartnerFees({ id: bill.fee_ids }, { take: null })
    await billing.updatePartnerFees(
      fees.map((f) => ({ id: f.id, status: "invoiced", metadata: { ...(f.metadata || {}), bill_id: billId } }))
    )
  }

  // Plan renewals → claimed by this bill (they become completed when it is paid).
  if (bill.plan_payment_ids.length) {
    const pays: any[] = await plans.listSubscriptionPayments({ id: bill.plan_payment_ids }, { take: null })
    await plans.updateSubscriptionPayments(
      pays.map((p) => ({ id: p.id, metadata: { ...(p.metadata || {}), bill_id: billId } }))
    )
  }

  // Offers counted down.
  for (const use of bill.offer_uses) {
    await billing.updatePartnerBillingOffers({
      id: use.offer_id,
      ...(use.remaining_after != null ? { remaining: use.remaining_after } : {}),
      ...(use.used_up ? { status: "used" } : {}),
    })
  }

  // The part held back from what JYT owes: a credit the next payout absorbs.
  if (bill.deducted_amount > 0) {
    const payments: any = container.resolve(INTERNAL_PAYMENTS_MODULE)
    const credit = await payments.createPartnerCredits({
      amount: bill.deducted_amount,
      currency_code: bill.currency_code,
      source_type: "adjustment",
      reason: `Monthly bill ${billId} (${period.start.toISOString().slice(0, 7)}): taken from what JYT owes`,
      metadata: { partner_bill_id: billId },
    })
    const c = Array.isArray(credit) ? credit[0] : credit
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create({
      partner: { partner_id: partnerId },
      [INTERNAL_PAYMENTS_MODULE]: { partner_credit_id: c.id },
    })
    await billing.updatePartnerBills({ id: billId, credit_id: c.id })
  }

  // Nothing left to pay by link: the bill is settled now, so its renewals are too.
  if (!(bill.amount_due > 0)) await onPartnerBillPaid(container, billId)

  return billId
}
