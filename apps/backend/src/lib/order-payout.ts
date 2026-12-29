import { listStoreSaleSettlements, storeSaleClaimsByOrder, type StoreSaleSettlement } from "./seller-store-settlement"
import type { DescribedFee } from "../modules/partner_billing/describe-fee"

/**
 * What a seller is paid for ONE order, for the order screens.
 *
 * There is no arithmetic of its own here: every figure is the row
 * `listStoreSaleSettlements` gives the payout, so the order can never promise
 * a different amount than the payout pays (a refund used to leave the old one
 * standing). Money is INR, which is what a payout is paid in.
 */
export type OrderPayout = {
  currency_code: "inr"
  state: StoreSaleSettlement["status"] | "cancelled"
  /** Goods after discounts, before tax. */
  goods: number
  maker_pay: number
  refunded: number
  fee: number
  shipping: number
  store_credit: number
  /** What the partner receives from JYT for this order in all. */
  amount: number
  /** Already on a payout. */
  paid: number
  /** Paid out beyond `amount` (a refund after the payout): comes off a later one. */
  to_recover: number
  /** Settled by a payout made before store sales had their own lines. */
  paid_earlier: boolean
  releasable_at: string | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** PURE — the settlement row as the order screen shows it. */
export function payoutOf(row: Omit<StoreSaleSettlement, "store_name">): OrderPayout {
  // Paid into the seller's own account: JYT pays them nothing for it.
  const own = row.status === "seller_collected"
  const amount = own ? 0 : row.amount
  return {
    currency_code: "inr",
    state: row.status,
    goods: row.goods,
    maker_pay: row.maker_pay,
    refunded: row.refunded,
    fee: row.fee,
    shipping: row.shipping,
    store_credit: row.partner_credit,
    amount,
    paid: row.claimed,
    to_recover: own ? 0 : round2(Math.max(0, row.claimed - amount)),
    paid_earlier: row.status === "payable" && row.claimed === 0 && row.payable === 0 && amount > 0,
    releasable_at: row.releasable_at,
  }
}

const CANCELLED: OrderPayout = {
  currency_code: "inr",
  state: "cancelled",
  goods: 0,
  maker_pay: 0,
  refunded: 0,
  fee: 0,
  shipping: 0,
  store_credit: 0,
  amount: 0,
  paid: 0,
  to_recover: 0,
  paid_earlier: false,
  releasable_at: null,
}

/**
 * The payout for an order and the fee display with `net_payout` set from it
 * (in the order's currency, for clients that only read that field).
 * `payout` is null when the order is not a sale on the partner's own store
 * (its sales channel is not theirs alone, see `sellerChannels`), or could not
 * be worked out. Then no total is claimed at all, and `no_payout` says which.
 */
export async function withOrderPayout(
  container: any,
  args: { orderId: string; partnerId: string | null | undefined; display: DescribedFee | null }
): Promise<{
  payout: OrderPayout | null
  no_payout: "not_store_sale" | "unavailable" | null
  display: (Omit<DescribedFee, "net_payout"> & { net_payout: number | null }) | null
}> {
  const { display } = args
  if (!display || !args.partnerId) return { payout: null, no_payout: null, display }
  try {
    const query: any = container.resolve("query")
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "status", "canceled_at"],
      filters: { id: args.orderId },
    })
    const order = data?.[0]
    if (order?.status === "canceled" || order?.canceled_at) {
      // Cancelled after it was paid out: all of it is to come back.
      const paid = (await storeSaleClaimsByOrder(container, args.partnerId)).get(args.orderId) ?? 0
      return {
        payout: { ...CANCELLED, paid, to_recover: paid },
        no_payout: null,
        display: { ...display, net_payout: 0 },
      }
    }
    const [row] = await listStoreSaleSettlements(container, args.partnerId, {
      orderId: args.orderId,
      includePending: true,
      includePaid: true,
    })
    if (!row) return { payout: null, no_payout: "not_store_sale", display: { ...display, net_payout: null } }
    const payout = payoutOf(row)
    return {
      payout,
      no_payout: null,
      display: { ...display, net_payout: row.fx_rate > 0 ? round2(payout.amount / row.fx_rate) : null },
    }
  } catch (e: any) {
    container
      .resolve("logger")
      ?.warn?.(`[order-payout] could not work out the payout of ${args.orderId}: ${e?.message ?? e}`)
    return { payout: null, no_payout: "unavailable", display: { ...display, net_payout: null } }
  }
}
