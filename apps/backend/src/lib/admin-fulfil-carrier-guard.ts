import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { INDIA_POST_STORE_PROVIDER } from "./india-post/store-parcel"
import { PARTNER_BILLING_MODULE } from "../modules/partner_billing"

/**
 * The carrier a fulfilment provider books ON ITS OWN when core creates a
 * fulfilment with it, or null for a provider that books nothing (manual).
 *
 * `delhivery_delhivery` → "delhivery". Core's createFulfillment calls the
 * provider, and a carrier provider buys a waybill right there — before anyone
 * has pressed "Generate label".
 */
export function carrierBookedByProvider(providerId: string | null | undefined): string | null {
  const id = String(providerId || "").trim().toLowerCase()
  // India Post on a shopper's order waits for the team: nothing is booked.
  if (!id || id === INDIA_POST_STORE_PROVIDER) return null
  const carrier = id.split("_")[0]
  if (!carrier || carrier === "manual") return null
  return carrier
}

const label = (carrier: string) =>
  ({ delhivery: "Delhivery", dtdc: "DTDC", shiprocket: "Shiprocket", bluedart: "Blue Dart" } as Record<string, string>)[carrier] ||
  carrier

/**
 * Admin `POST /admin/orders/:id/fulfillments` on a PARTNER's order (one with a
 * partner fee row) with a shipping option whose provider is a carrier.
 *
 * Core books that carrier the moment the fulfilment exists, and the freight
 * comes off the partner's payout. On Neelkala order #5026 (2026-12-15) an admin made
 * the fulfilment to then book DTDC air, and the store's "Standard Shipping"
 * option had already booked Delhivery: two live waybills on one envelope and
 * ₹68.94 Delhivery freight charged to Neelkala.
 *
 * Refused unless the caller says it means it with
 * `additional_data.allow_carrier_booking: true`. Our own (non-partner) orders
 * are untouched, so the stock "Create fulfilment" form keeps working there.
 */
export function adminFulfilCarrierGuard() {
  return async (req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) => {
    try {
      const body = ((req as any).body || {}) as {
        shipping_option_id?: string
        additional_data?: Record<string, unknown> | null
      }
      if (body.additional_data?.allow_carrier_booking === true) return next()

      const orderId = req.params.id
      const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)

      // Core falls back to the order's own shipping method when no option is sent.
      let optionIds: string[] = []
      if (typeof body.shipping_option_id === "string" && body.shipping_option_id) {
        optionIds = [body.shipping_option_id]
      } else {
        const { data: orders } = await query.graph({
          entity: "order",
          fields: ["id", "shipping_methods.shipping_option_id"],
          filters: { id: orderId },
        })
        optionIds = (orders?.[0]?.shipping_methods ?? [])
          .map((m: any) => m?.shipping_option_id)
          .filter(Boolean)
      }
      if (!optionIds.length) return next()

      const { data: options } = await query.graph({
        entity: "shipping_option",
        fields: ["id", "name", "provider_id"],
        filters: { id: optionIds },
      })
      const booking = (options ?? [])
        .map((o: any) => ({ name: o?.name, carrier: carrierBookedByProvider(o?.provider_id) }))
        .find((o: any) => o.carrier)
      if (!booking) return next()

      const billing: any = req.scope.resolve(PARTNER_BILLING_MODULE)
      const fee = await billing.findFeeForOrder(orderId).catch(() => null)
      if (!fee) return next()

      const carrier = label(booking.carrier)
      return next(
        new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `The shipping option "${booking.name || "?"}" books ${carrier} by itself the moment this fulfilment is created, ` +
            `and the freight comes off the partner's payout. To use another courier, fulfil with a Self-ship option and then book the label. ` +
            `To book ${carrier} on purpose, send additional_data.allow_carrier_booking: true.`
        )
      )
    } catch (e) {
      return next(e)
    }
  }
}
