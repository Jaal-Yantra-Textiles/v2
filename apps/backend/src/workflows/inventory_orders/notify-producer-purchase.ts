import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

import {
  notifyProducerOfPurchase,
  type ProducerPurchaseNotice,
} from "../../lib/notifications/producer-purchase-notices"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"

/**
 * #2732 — the notice for a quality check, from what the check step saved.
 * A third failure in a row books a `replacements_exhausted` credit: that is
 * money going back, not another replacement.
 *
 * PURE — exported for unit tests.
 */
export function noticeForQualityCheck(args: {
  check_id: string
  result: "passed" | "failed"
  outcome?: "replace" | "partial_credit" | null
  notes?: string | null
  credit_amount?: number | null
  credit?: { id: string; reason: string; amount: number } | null
}): ProducerPurchaseNotice {
  if (args.result === "passed") return { kind: "qc_passed", check_id: args.check_id }
  if (args.credit?.reason === "replacements_exhausted") {
    return { kind: "money_back", credit_id: args.credit.id, notes: args.notes ?? null, amount: Number(args.credit.amount) }
  }
  if (args.outcome === "partial_credit") {
    return {
      kind: "qc_failed_partial_credit",
      check_id: args.check_id,
      notes: args.notes ?? null,
      amount: Number(args.credit?.amount ?? args.credit_amount ?? 0),
    }
  }
  return { kind: "qc_failed_replace", check_id: args.check_id, notes: args.notes ?? null }
}

export type NotifyQualityCheckInput = {
  inventory_order_id: string
  check_id: string
  credit_id: string | null
  result: "passed" | "failed"
  outcome?: "replace" | "partial_credit" | null
  notes?: string | null
  credit_amount?: number | null
}

/** After a quality check is saved: tell the producer. Never fails the check. */
export const notifyProducerOfQualityCheckStep = createStep(
  "notify-producer-of-quality-check",
  async (input: NotifyQualityCheckInput, { container }) => {
    let credit: { id: string; reason: string; amount: number } | null = null
    if (input.credit_id) {
      try {
        const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
        const row = await svc.retrievePurchaseBillAdjustment(input.credit_id)
        credit = row ? { id: row.id, reason: row.reason, amount: Number(row.amount) } : null
      } catch {
        credit = null
      }
    }
    const notice = noticeForQualityCheck({ ...input, credit })
    const out = await notifyProducerOfPurchase(container, input.inventory_order_id, notice)
    return new StepResponse({ ...out, kind: notice.kind })
  }
)

/** After a replacement is bought: tell the producer who it comes from. */
export const notifyProducerOfReplacementStep = createStep(
  "notify-producer-of-replacement",
  async (
    input: { failed_order_id: string; replacement_id: string; supplier_partner_id: string | null; try_number: number },
    { container }
  ) => {
    let supplierName: string | null = null
    if (input.supplier_partner_id) {
      try {
        const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "partners",
          fields: ["name"],
          filters: { id: input.supplier_partner_id },
        })
        supplierName = data?.[0]?.name ?? null
      } catch {
        supplierName = null
      }
    }
    const out = await notifyProducerOfPurchase(container, input.failed_order_id, {
      kind: "replacement_ordered",
      replacement_id: input.replacement_id,
      supplier_name: supplierName,
      try_number: input.try_number,
    })
    return new StepResponse(out)
  }
)

/** After we give up replacing: tell the producer the money is coming back. */
export const notifyProducerOfMoneyBackStep = createStep(
  "notify-producer-of-money-back",
  async (input: { inventory_order_id: string; credit_id: string; amount: number; notes: string | null }, { container }) => {
    const out = await notifyProducerOfPurchase(container, input.inventory_order_id, {
      kind: "money_back",
      credit_id: input.credit_id,
      amount: input.amount,
      notes: input.notes,
    })
    return new StepResponse(out)
  }
)
