import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import {
  assessInventoryOrderClaims,
  inventoryOrdersAlreadyClaimedMessage,
  listPartnerClaims,
} from "./run-claims"

/**
 * The received-value cap (#1712) for a payout line that already exists.
 *
 * `create-payment-submission` runs the same assessment on new lines. Without
 * this, a line could be created inside the cap and then edited past it, or a
 * Draft written under one set of receipts submitted after they were corrected.
 */

/** Everything `orderBillableLimit` prices from. An unfetched field reads as absent, not as an error. */
export const INVENTORY_ORDER_LIMIT_FIELDS = [
  "id",
  "total_price",
  "payment_terms",
  "advance_percent",
  "is_sample",
  "buyer_partner_id",
  "quality_checks.result",
  "quality_checks.outcome",
  "quality_checks.credit_amount",
  "quality_checks.created_at",
  "orderlines.id",
  "orderlines.quantity",
  "orderlines.price",
  "orderlines.extra_cost",
  "orderlines.line_fulfillments.quantity_delta",
  "charges.type",
  "charges.amount",
]

/**
 * One lock per partner for writing claims on goods. Two requests at the same
 * moment would otherwise both read the same "already claimed" and both pass.
 */
export const inventoryClaimLockKey = (partnerId: string) =>
  `inventory-order-claims:${partnerId}`
export const INVENTORY_CLAIM_LOCK = { timeout: 30, ttl: 120 }

export type InventoryClaimLine = {
  inventory_order_id: string
  amount: number
  /** An admin already stated the money was paid ahead of the terms (#2817). */
  paid_ahead?: boolean
}

export async function assertInventoryLinesWithinLimit(
  container: any,
  submissionService: any,
  input: {
    partner_id: string
    /** Its own lines never count against it. */
    submission_id: string
    lines: InventoryClaimLine[]
  }
): Promise<void> {
  if (!input.lines.length) return

  const requestedByOrder = new Map<string, number>()
  const paidAhead = new Set<string>()
  for (const line of input.lines) {
    requestedByOrder.set(
      line.inventory_order_id,
      (requestedByOrder.get(line.inventory_order_id) ?? 0) + line.amount
    )
    if (line.paid_ahead) paidAhead.add(line.inventory_order_id)
  }

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "inventory_orders",
    fields: INVENTORY_ORDER_LIMIT_FIELDS,
    filters: { id: [...requestedByOrder.keys()] },
  })
  const { inventoryOrders: claims } = await listPartnerClaims(
    submissionService,
    input.partner_id,
    { excludeSubmissionId: input.submission_id }
  )

  const overclaimed = assessInventoryOrderClaims({
    requestedByOrder,
    orders: new Map(((orders || []) as any[]).map((o) => [String(o.id), o])),
    claims,
    paidAhead,
  })
  if (overclaimed.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      inventoryOrdersAlreadyClaimedMessage(overclaimed, claims)
    )
  }
}

/** A stored payout line in the shape the guard weighs. Null when it bills no goods. */
export const inventoryClaimLineOf = (
  item: any,
  amount: number = Number(item?.amount ?? 0)
): InventoryClaimLine | null =>
  item?.inventory_order_id
    ? {
        inventory_order_id: String(item.inventory_order_id),
        amount,
        paid_ahead: item.cost_breakdown?.paid_ahead === true,
      }
    : null
