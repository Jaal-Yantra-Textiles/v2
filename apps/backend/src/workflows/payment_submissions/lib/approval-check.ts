import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import SubmissionPaymentLink from "../../../links/submission-payment-link"
import { INTERNAL_PAYMENTS_MODULE } from "../../../modules/internal_payments"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../../modules/payment_submissions"
import { INVENTORY_ORDER_LIMIT_FIELDS, inventoryClaimLineOf } from "./inventory-claim-guard"
import { sumRecordedPayments } from "./payable-inventory-orders"
import {
  inventoryOrderClaimLimit,
  listPartnerClaims,
  type InventoryOrderClaim,
  type OrderForClaimLimit,
} from "./run-claims"

/**
 * What staff should see before approving a claim on inventory orders (founder,
 * 2026-12-29, #1712): what it claims, what may be billed now, and what is
 * already paid. It WARNS; it never blocks an approval and never changes a
 * figure. Every approval door reads this one check.
 */
export type ApprovalWarning = {
  code: "over_limit" | "already_paid" | "pays_more_than_claim" | "not_checked"
  message: string
}

export type OrderApprovalCheck = {
  inventory_order_id: string
  /** What this claim asks for on the order. */
  claimed: number
  /** What other live claims already hold on it. */
  claimed_elsewhere: number
  /** The most this claim may ask for now. Null when the order has no price. */
  allowed: number | null
  order_total: number | null
  /** Every payment recorded on the order, whatever it was for. */
  recorded_paid: number
  /** The part of `recorded_paid` not completed yet. */
  recorded_pending: number
  /** The part of `recorded_paid` staff linked to another live claim. */
  recorded_for_other_claims: number
  warnings: ApprovalWarning[]
}

export type ApprovalCheck = {
  orders: OrderApprovalCheck[]
  warnings: ApprovalWarning[]
  /** Over the limit and still to be approved: the screen asks once more. */
  needs_confirmation: boolean
}

type RecordedPayment = { id: string; amount: number | string | null; status?: string | null }

const EPS = 0.005
const round = (value: number): number => Math.round(value * 100) / 100

const moneyIn = (currency: string | null | undefined) => (value: number): string => {
  const code = String(currency || "inr").toUpperCase()
  const amount = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value)
  return code === "INR" ? `₹${amount}` : `${code} ${amount}`
}

/** PURE. Null when the claim bills no inventory order, or was rejected. */
export function buildApprovalCheck(input: {
  submission: {
    status?: string | null
    currency?: string | null
    total_amount?: number | string | null
    items?: any[] | null
  }
  /** The final figure the reviewer typed, when they typed one. */
  amount_override?: number | null
  orders: Map<string, OrderForClaimLimit & { internal_payments?: any }>
  /** Live claims other than this one. */
  claims: Map<string, InventoryOrderClaim>
  /** payment id → how much of it belongs to another live claim. */
  paidForOthers: Map<string, number>
  /** Payments staff linked to THIS claim: how it was paid, once approved. */
  paidForThis: Set<string>
}): ApprovalCheck | null {
  const { submission, claims, paidForOthers, paidForThis } = input
  const status = String(submission.status ?? "")
  const items = submission.items ?? []
  const lines = items.flatMap((item) => inventoryClaimLineOf(item) ?? [])
  if (!lines.length || status === "Rejected") return null

  const money = moneyIn(submission.currency)
  const reviewed = status === "Approved" || status === "Paid"

  const claimedByOrder = new Map<string, { amount: number; paid_ahead: boolean }>()
  for (const line of lines) {
    const seen = claimedByOrder.get(line.inventory_order_id)
    claimedByOrder.set(line.inventory_order_id, {
      amount: round((seen?.amount ?? 0) + line.amount),
      paid_ahead: !!seen?.paid_ahead || !!line.paid_ahead,
    })
  }

  // A typed amount replaces the claim only when it can belong to one order.
  // Across several, nobody said how to split it, so the lines stand.
  const override = Number(input.amount_override) > 0 ? round(Number(input.amount_override)) : null
  const oneOrder = claimedByOrder.size === 1 && lines.length === items.length
  if (override != null && oneOrder) {
    for (const claimed of claimedByOrder.values()) claimed.amount = override
  }

  const orders: OrderApprovalCheck[] = []
  for (const [orderId, claimed] of claimedByOrder) {
    const order = input.orders.get(orderId)
    const terms = order ? inventoryOrderClaimLimit(order, claimed.paid_ahead) : null
    const elsewhere = round(claims.get(orderId)?.claimed_total ?? 0)
    const allowed = terms ? round(Math.max(0, terms.limit - elsewhere)) : null

    const payments = ([order?.internal_payments ?? []].flat() as RecordedPayment[]).filter(Boolean)
    const recorded = sumRecordedPayments(payments)
    const pending = sumRecordedPayments(payments.filter((p) => String(p.status) !== "Completed"))
    const share = (p: RecordedPayment) =>
      Math.min(sumRecordedPayments([p]), paidForOthers.get(String(p.id)) ?? 0)
    const others = round(payments.reduce((sum, p) => sum + share(p), 0))
    // What could already have paid THIS claim. After approval, a payment linked
    // to it is simply how it was paid.
    const covering = round(
      payments
        .filter((p) => !(reviewed && paidForThis.has(String(p.id))))
        .reduce((sum, p) => sum + sumRecordedPayments([p]) - share(p), 0)
    )

    const warnings: ApprovalWarning[] = []
    if (terms && allowed != null && claimed.amount > allowed + EPS) {
      warnings.push({
        code: "over_limit",
        message:
          `This claim is ${money(claimed.amount)}, but at most ${money(allowed)} can be billed now` +
          ` (${money(round(claimed.amount - allowed))} over).` +
          (terms.limit < terms.ceiling
            ? ` The goods received or the agreed advance allow ${money(terms.limit)} of ${money(terms.ceiling)}.`
            : ` The whole order is worth ${money(terms.ceiling)}.`) +
          (elsewhere > 0 ? ` Other claims already hold ${money(elsewhere)}.` : ""),
      })
    }
    if (covering > EPS) {
      const all = covering >= claimed.amount - EPS
      warnings.push({
        code: "already_paid",
        message:
          `Payments of ${money(covering)} are already recorded on this order` +
          (all
            ? `, which cover this whole claim of ${money(claimed.amount)}.`
            : `, which cover part of this claim of ${money(claimed.amount)}.`) +
          (pending > 0 ? ` ${money(pending)} of the order's payments is not completed yet.` : "") +
          (reviewed ? "" : ` Check that it is not paid twice.`),
      })
    }

    orders.push({
      inventory_order_id: orderId,
      claimed: claimed.amount,
      claimed_elsewhere: elsewhere,
      allowed,
      order_total: terms?.ceiling ?? null,
      recorded_paid: recorded,
      recorded_pending: pending,
      recorded_for_other_claims: others,
      warnings,
    })
  }

  // Read away from the order's own card, so each names its order.
  const warnings = orders.flatMap((o) =>
    o.warnings.map((w) => ({ ...w, message: `${o.inventory_order_id}: ${w.message}` }))
  )
  const total = round(Number(submission.total_amount) || 0)
  if (override != null && !oneOrder && override > total + EPS) {
    warnings.push({
      code: "pays_more_than_claim",
      message: `The amount typed, ${money(override)}, is ${money(round(override - total))} more than the claim's lines add up to.`,
    })
  }

  return {
    orders,
    warnings,
    needs_confirmation: !reviewed && warnings.some((w) => w.code !== "already_paid"),
  }
}

/** Reads what `buildApprovalCheck` needs. Null when there is nothing to check. */
export async function readApprovalCheck(
  container: any,
  submissionId: string,
  options?: { amount_override?: number | null }
): Promise<ApprovalCheck | null> {
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const [submission] = await service.listPaymentSubmissions(
    { id: [submissionId] },
    { relations: ["items"] }
  )
  const orderIds: string[] = [
    ...new Set<string>(
      (submission?.items ?? []).map((i: any) => i.inventory_order_id).filter(Boolean).map(String)
    ),
  ]
  if (!orderIds.length) return null

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      ...INVENTORY_ORDER_LIMIT_FIELDS,
      "internal_payments.id",
      "internal_payments.amount",
      "internal_payments.status",
    ],
    filters: { id: orderIds },
  })
  const orders = new Map<string, any>((data ?? []).map((o: any) => [String(o.id), o]))
  const { inventoryOrders: claims } = await listPartnerClaims(service, submission.partner_id, {
    excludeSubmissionId: submissionId,
  })

  const liveElsewhere = new Set(
    orderIds.flatMap((id) => (claims.get(id)?.claims ?? []).map((c) => String(c.submission_id)))
  )
  const paymentIds: string[] = [...orders.values()].flatMap((o) =>
    [o.internal_payments ?? []].flat().filter(Boolean).map((p: any) => String(p.id))
  )
  const paidForThis = new Set<string>()
  const paidForOthers = new Map<string, number>()
  if (paymentIds.length) {
    const [{ data: links }, allocations] = await Promise.all([
      query.graph({
        entity: SubmissionPaymentLink.entryPoint,
        fields: ["payment_submission_id", "internal_payments_id"],
        filters: { internal_payments_id: paymentIds },
      }),
      container
        .resolve(INTERNAL_PAYMENTS_MODULE)
        .listPaymentAllocations({ payment_id: paymentIds }) as Promise<any[]>,
    ])
    for (const link of links ?? []) {
      if (link.payment_submission_id === submissionId) paidForThis.add(String(link.internal_payments_id))
    }
    for (const link of links ?? []) {
      const paymentId = String(link.internal_payments_id)
      const owner = String(link.payment_submission_id)
      if (!liveElsewhere.has(owner)) continue
      const stated = allocations.find(
        (a) => String(a.payment_id) === paymentId && String(a.payment_submission_id) === owner
      )
      // With no stated share, a payment linked only elsewhere is all theirs; one
      // linked here as well is not assumed away.
      const share = stated ? Number(stated.amount) || 0 : paidForThis.has(paymentId) ? 0 : Infinity
      paidForOthers.set(paymentId, (paidForOthers.get(paymentId) ?? 0) + share)
    }
  }

  return buildApprovalCheck({
    submission,
    amount_override: options?.amount_override,
    orders,
    claims,
    paidForOthers,
    paidForThis,
  })
}
