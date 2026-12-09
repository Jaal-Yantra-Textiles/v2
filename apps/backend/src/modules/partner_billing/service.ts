import { MedusaService } from "@medusajs/framework/utils"
import PartnerBill from "./models/partner-bill"
import PartnerBillingOffer from "./models/partner-billing-offer"
import PartnerFee from "./models/partner-fee"
import {
  planShippingChargeUpsert,
  planShippingReversal,
  type ShippingChargeInput,
  type ShippingReversal,
  type ShippingReversalEvent,
} from "./shipping-ledger"

/**
 * partner_billing — accrues platform commission fees per partner per order (#336).
 *
 * MedusaService auto-generates createPartnerFees / listPartnerFees /
 * listAndCountPartnerFees / retrievePartnerFee / updatePartnerFees /
 * deletePartnerFees for the PartnerFee model.
 */
class PartnerBillingService extends MedusaService({
  PartnerFee,
  PartnerBill,
  PartnerBillingOffer,
}) {
  /**
   * The existing accrued fee for an order, if any. Used for idempotency by the
   * accrual subscriber (Slice 2) — `order.placed` can re-fire.
   */
  async findFeeForOrder(orderId: string) {
    const fees = await this.listPartnerFees({ order_id: orderId })
    return fees?.[0] || null
  }

  /**
   * Reverse the accrued commission for an order (Slice 3 — compensation on
   * `order.canceled`). Idempotent and best-effort:
   *   - no fee for the order (retail / never accrued) → returns null, no-op
   *   - fee already in a terminal/billed state (reversed | waived | invoiced)
   *     → returns null, leaves it untouched (don't silently undo a billed fee)
   *   - fee is `accrued` → flips it to `reversed`, stamps the reason/time in
   *     metadata, and returns the updated row.
   * Returning null when nothing changed lets the caller log only real reversals.
   */
  async reverseFeeForOrder(orderId: string, reason = "order.canceled") {
    const fee = await this.findFeeForOrder(orderId)
    if (!fee) {
      return null
    }
    if (fee.status !== "accrued") {
      return null
    }
    const [updated] = await this.updatePartnerFees([
      {
        id: fee.id,
        status: "reversed",
        metadata: {
          ...(fee.metadata || {}),
          reversed_at: new Date().toISOString(),
          reversed_reason: reason,
        },
      },
    ])
    return updated
  }

  /**
   * Record what ONE fulfillment's label cost on the platform's carrier account.
   *
   * Upserts the per-fulfillment ledger and re-derives the scalar columns, so an
   * order shipped in several boxes accumulates its freight instead of the last
   * label overwriting the previous one's cost. Re-labelling the same box
   * corrects that box rather than charging for it twice.
   *
   * Returns null when there is no fee row to hang the cost off — a retail order
   * with no partner, or an accrual that hasn't run. Inventing a row here is not
   * this method's business; accrual owns that lifecycle.
   */
  async recordShippingChargeForOrder(
    orderId: string,
    charge: Omit<ShippingChargeInput, "recorded_at"> & { recorded_at?: string }
  ) {
    const fee = await this.findFeeForOrder(orderId)
    const update = planShippingChargeUpsert(fee as any, {
      ...charge,
      recorded_at: charge.recorded_at || new Date().toISOString(),
    })
    if (!update) {
      return null
    }
    const [updated] = await this.updatePartnerFees([update])
    return updated
  }

  /**
   * Reverse the platform-shipping deduction on an order, when its waybill is
   * cancelled (#1285 follow-up).
   *
   * Distinct from `reverseFeeForOrder`, which retires the whole COMMISSION on
   * `order.canceled`. This retires only the freight line: the order is still
   * live and will be re-labelled, most likely on a different carrier.
   *
   * Scoped to the cancelled FULFILLMENT: an order shipped in two boxes that
   * loses one waybill keeps paying for the box still travelling.
   *
   * Idempotent — no matching charge returns null and leaves the row untouched,
   * so a retried cancel cannot stack reversals. Returns the reversal that was
   * recorded so the caller can surface the amount it just gave back.
   */
  async reverseShippingForOrder(
    orderId: string,
    event: Omit<ShippingReversalEvent, "reversed_at"> & { reversed_at?: string }
  ): Promise<ShippingReversal | null> {
    const fee = await this.findFeeForOrder(orderId)
    const planned = planShippingReversal(fee as any, {
      ...event,
      reversed_at: event.reversed_at || new Date().toISOString(),
    })
    if (!planned) {
      return null
    }
    await this.updatePartnerFees([planned.update])
    return planned.reversal
  }
}

export default PartnerBillingService
