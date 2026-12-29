import { FetchError } from "@medusajs/js-sdk"
import { useQuery, UseQueryOptions } from "@tanstack/react-query"

import { sdk } from "../../lib/client"

// #623 (follow-up to #336): read the platform commission accrued for a single
// order the partner fulfils, from the partner mirror route
// `GET /partners/orders/:id/partner-fee` (ownership-scoped server-side).

/** Platform-shipping deduction, when the partner shipped on OUR carrier account. */
export type PartnerOrderShippingCharge = {
  amount: number
  currency_code: string
  carrier: string | null
  /** Carrier quoted in a currency other than the order's — show it separately. */
  is_foreign_currency: boolean
}

/**
 * One box's freight, attributed to the fulfillment that booked it. An order
 * shipped in several boxes buys several waybills, possibly on several carriers.
 */
export type PartnerOrderShippingChargeLine = {
  fulfillment_id: string | null
  amount: number
  currency_code: string
  carrier: string | null
  awb: string | null
  is_foreign_currency: boolean
}

/**
 * A platform-shipping charge that was deducted and has since been given back,
 * because its waybill was cancelled (#1285 follow-up). Deducts nothing — it is
 * already out of `net_payout`, and is shown so the payout never appears to
 * change value on its own between two views.
 */
export type PartnerOrderShippingReversal = {
  amount: number
  currency_code: string
  carrier: string | null
  awb: string | null
  reversed_at: string | null
  reason: string | null
}

export type PartnerOrderFeeDisplay = {
  order_id: string
  status: string
  fee_basis: "percentage" | "flat"
  rate_label: string
  fee_amount: number
  order_total: number
  currency_code: string
  is_collectible: boolean
  /** Rollup of the live freight. Null when the partner shipped on their own. */
  shipping: PartnerOrderShippingCharge | null
  /** One live charge per fulfillment; several when the order shipped in boxes. */
  shipping_charges: PartnerOrderShippingChargeLine[]
  /** Freight from cancelled waybills, given back. Usually empty. */
  shipping_reversals: PartnerOrderShippingReversal[]
  /** order_total − commission − platform shipping. */
  net_payout: number | null
}

/** What JYT pays for the order, from the payout's own calculation. INR. */
export type OrderPayout = {
  currency_code: string
  state: "awaiting_delivery" | "return_window" | "payable" | "seller_collected" | "check_payment" | "cancelled"
  goods: number
  maker_pay: number
  refunded: number
  fee: number
  shipping: number
  store_credit: number
  amount: number
  paid: number
  to_recover: number
  paid_earlier: boolean
  releasable_at: string | null
}

export type PartnerOrderFeeResponse = {
  order_id: string
  fee: unknown | null
  display: PartnerOrderFeeDisplay | null
  /** Null when the order is not a sale JYT pays out; absent on older servers. */
  payout?: OrderPayout | null
  /** Why `payout` is null. Absent on older servers. */
  no_payout?: "not_store_sale" | "unavailable" | null
}

export const PARTNER_ORDER_FEE_KEY = "partner-order-fee"

export const usePartnerOrderFee = (
  orderId: string,
  options?: Omit<
    UseQueryOptions<
      PartnerOrderFeeResponse,
      FetchError,
      PartnerOrderFeeResponse,
      (string | undefined)[]
    >,
    "queryFn" | "queryKey"
  >
) => {
  return useQuery({
    queryFn: () =>
      sdk.client.fetch<PartnerOrderFeeResponse>(
        `/partners/orders/${orderId}/partner-fee`,
        { method: "GET" }
      ),
    queryKey: [PARTNER_ORDER_FEE_KEY, orderId],
    ...options,
  })
}
