import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { PARTNER_BILLING_MODULE } from "../modules/partner_billing"
import { partnerAccountIdOf } from "../modules/shipping-providers/partner-shipping-account"
import { resolveShippingProvider } from "../modules/shipping-providers/resolver"

/**
 * Charge a partner for a Delhivery parcel booked on OUR account when the
 * fulfilment was created (the shipping option's provider is Delhivery, so the
 * booking happens inside core's createFulfillment).
 *
 * The label path ("Generate label") already records freight from the carrier's
 * quote. This path never did: a partner on "JYT takes the payment" who shipped
 * by the store's Delhivery option paid only commission, and the freight was
 * ours (found on Neelkala order #5026, 2026-12-13).
 *
 * Delhivery's booking reply has no price, so the cost is its rate card for the
 * same lane and the weight we declared. Idempotent: the ledger upserts by
 * fulfillment id. Best-effort: a parcel already booked must not fail on this.
 */
export async function recordDelhiveryCostForFulfillment(
  container: MedusaContainer,
  input: { order_id: string; fulfillment_id: string },
  deps: { quote?: (q: { origin_pincode: string; destination_pincode: string; weight_grams: number }) => Promise<number | null> } = {}
): Promise<{ recorded: boolean; reason: string; amount?: number }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: fulfillments } = await query.graph({
    entity: "fulfillment",
    fields: ["id", "provider_id", "location_id", "data"],
    filters: { id: input.fulfillment_id },
  })
  const f = (fulfillments || [])[0]
  if (!f) return { recorded: false, reason: "no fulfillment" }
  if (!String(f.provider_id || "").startsWith("delhivery")) return { recorded: false, reason: "not delhivery" }
  // Booked on the partner's own account: Delhivery bills them, not JYT.
  if (partnerAccountIdOf(f.data)) return { recorded: false, reason: "partner's own account" }
  const awb = f.data?.waybill || f.data?.tracking_number
  if (!awb) return { recorded: false, reason: "no waybill" }

  const [{ data: locations }, { data: orders }] = await Promise.all([
    query.graph({ entity: "stock_location", fields: ["id", "address.postal_code"], filters: { id: f.location_id } }),
    query.graph({ entity: "order", fields: ["id", "currency_code", "shipping_address.postal_code"], filters: { id: input.order_id } }),
  ])
  const origin = String(locations?.[0]?.address?.postal_code || "").trim()
  const destination = String(orders?.[0]?.shipping_address?.postal_code || "").trim()
  if (!origin || !destination) return { recorded: false, reason: "no pincode" }

  const weight = Number(f.data?.weight_grams) > 0 ? Number(f.data.weight_grams) : 500
  const quote =
    deps.quote ??
    (async (q) => {
      const provider: any = await resolveShippingProvider(container, "delhivery")
      const [rate] = await provider.getRates(q)
      return rate && Number.isFinite(rate.amount) ? rate.amount : null
    })
  const amount = await quote({ origin_pincode: origin, destination_pincode: destination, weight_grams: weight })
  if (amount == null || !(amount > 0)) return { recorded: false, reason: "no quote" }

  const billing: any = container.resolve(PARTNER_BILLING_MODULE)
  const updated = await billing.recordShippingChargeForOrder(input.order_id, {
    fulfillment_id: f.id,
    amount,
    currency_code: "INR",
    carrier: "delhivery",
    awb: String(awb),
    weight_kg: weight / 1000,
  })
  // null = no partner fee row (our own sale): nothing to deduct from.
  return updated ? { recorded: true, reason: "recorded", amount } : { recorded: false, reason: "no partner fee" }
}
