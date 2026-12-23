import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { paymentCollectedBy } from "../dropship-supplier-pay"
import {
  PLUGIN_STORE_CREDIT,
  RESTORE_LEDGER_REFERENCE,
  asGrantLike,
  creditStoreOfChannel,
  grantsModule,
} from "./grants"
import {
  NO_CREDIT_USE,
  STORE_CREDIT_LINE_REFERENCE,
  foldCreditUse,
  redemptionsForOrder,
  round2,
  type GrantLike,
  type OrderCreditUse,
  type RedemptionPlan,
} from "./rules"

/**
 * Store credit AFTER the order exists: what was spent, whose money it was,
 * and what JYT owes a partner for it.
 *
 * The record is `store_credit_redemption`, written when the order is placed
 * (`recordOrderRedemptions`, idempotent). The payout code reads it through
 * `creditUseByOrder`. An order whose rows were never written (the placement
 * subscriber failed) is worked out from the order's own credit lines with the
 * same pure function, so a missing row can never make a payout wrong.
 */

const num = (v: unknown) => {
  const raw = v && typeof v === "object" && "value" in (v as any) ? (v as any).value : v
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

/** What an order query must carry for the credit on it to be worked out. */
export const ORDER_CREDIT_FIELDS = [
  "id",
  "currency_code",
  "sales_channel_id",
  "customer_id",
  "credit_lines.id",
  "credit_lines.amount",
  "credit_lines.reference",
  "credit_lines.reference_id",
  "payment_collections.payments.provider_id",
  "payment_collections.payments.data",
  "payment_collections.payments.canceled_at",
]

const grantsByAccountFor = async (container: any, orders: any[]): Promise<Map<string, GrantLike>> => {
  const accounts = new Set<string>()
  for (const o of orders || []) {
    for (const l of o?.credit_lines || []) {
      if (l?.reference === STORE_CREDIT_LINE_REFERENCE && l.reference_id) accounts.add(String(l.reference_id))
    }
  }
  const out = new Map<string, GrantLike>()
  if (!accounts.size) return out
  const rows: any[] = await grantsModule(container).listStoreCreditGrants({ account_id: [...accounts] }, { take: 5000 })
  for (const r of rows || []) out.set(r.account_id, asGrantLike(r))
  return out
}

const planFor = async (
  container: any,
  order: any,
  grants: Map<string, GrantLike>,
  storePartnerCache?: Map<string, string | null>
): Promise<RedemptionPlan[]> => {
  const hasOurs = (order?.credit_lines || []).some(
    (l: any) => l?.reference === STORE_CREDIT_LINE_REFERENCE && grants.has(String(l.reference_id))
  )
  if (!hasOurs) return []
  const channel = String(order.sales_channel_id ?? "")
  let storePartnerId: string | null
  if (storePartnerCache?.has(channel)) storePartnerId = storePartnerCache.get(channel) ?? null
  else {
    storePartnerId = (await creditStoreOfChannel(container, order.sales_channel_id))?.partnerId ?? null
    storePartnerCache?.set(channel, storePartnerId)
  }
  return redemptionsForOrder(order.credit_lines || [], grants, {
    storePartnerId,
    collectedBy: paymentCollectedBy(order),
  })
}

/**
 * Write the redemption rows for a placed order. Safe to call any number of
 * times: one row per grant per order, and rows that exist are left alone.
 * Returns the order's rows (existing and new).
 */
export async function recordOrderRedemptions(container: any, orderId: string): Promise<any[]> {
  const svc = grantsModule(container)
  const existing: any[] = await svc.listStoreCreditRedemptions({ order_id: orderId }, { take: 200 })

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ORDER_CREDIT_FIELDS, filters: { id: orderId } })
  const order = data?.[0]
  if (!order) return existing

  const grants = await grantsByAccountFor(container, [order])
  const plans = await planFor(container, order, grants)
  const have = new Set(existing.map((r) => r.grant_id))
  const missing = plans.filter((p) => !have.has(p.grant_id))
  if (!missing.length) return existing

  let cartId: string | null = null
  try {
    const { data: links } = await query.graph({
      entity: "order_cart",
      fields: ["cart_id"],
      filters: { order_id: orderId },
    })
    cartId = links?.[0]?.cart_id ?? null
  } catch {
    cartId = null
  }

  try {
    await svc.createStoreCreditRedemptions(
      missing.map((p) => ({
        ...p,
        order_id: orderId,
        cart_id: cartId,
        customer_id: order.customer_id ?? null,
        currency_code: String(order.currency_code ?? "").toLowerCase(),
      }))
    )
  } catch (e) {
    // `order.placed` can fire twice and two handlers call this: the unique
    // index refuses the second write. What matters is that the rows exist.
    const after: any[] = await svc.listStoreCreditRedemptions({ order_id: orderId }, { take: 200 })
    if (missing.every((p) => after.some((r) => r.grant_id === p.grant_id))) return after
    throw e
  }
  return svc.listStoreCreditRedemptions({ order_id: orderId }, { take: 200 })
}

/**
 * Credit spent on each order, for the payout and fee code.
 * `orders` must carry `ORDER_CREDIT_FIELDS`.
 */
export async function creditUseByOrder(container: any, orders: any[]): Promise<Map<string, OrderCreditUse>> {
  const out = new Map<string, OrderCreditUse>()
  const withCredit = (orders || []).filter((o) =>
    (o?.credit_lines || []).some((l: any) => l?.reference === STORE_CREDIT_LINE_REFERENCE && l.reference_id)
  )
  if (!withCredit.length) return out

  let svc: any
  try {
    svc = grantsModule(container)
  } catch {
    return out
  }
  const rows: any[] = await svc.listStoreCreditRedemptions({ order_id: withCredit.map((o) => o.id) }, { take: 5000 })
  const rowsByOrder = new Map<string, any[]>()
  for (const r of rows || []) rowsByOrder.set(r.order_id, [...(rowsByOrder.get(r.order_id) ?? []), r])

  const unrecorded = withCredit.filter((o) => !rowsByOrder.has(o.id))
  const grants = unrecorded.length ? await grantsByAccountFor(container, unrecorded) : new Map<string, GrantLike>()
  const storeCache = new Map<string, string | null>()

  for (const order of withCredit) {
    const recorded = rowsByOrder.get(order.id)
    const use = foldCreditUse(recorded ?? (await planFor(container, order, grants, storeCache)))
    if (use.jyt_funded || use.partner_funded || use.jyt_owes_partner) out.set(order.id, use)
  }
  return out
}

/** Credit spent on one order. Reads the order itself. */
export async function creditUseOfOrder(container: any, orderId: string): Promise<OrderCreditUse> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ORDER_CREDIT_FIELDS, filters: { id: orderId } })
  if (!data?.[0]) return NO_CREDIT_USE
  return (await creditUseByOrder(container, [data[0]])).get(orderId) ?? NO_CREDIT_USE
}

/**
 * An order was cancelled: give the store credit spent on it back to the
 * grants it came from. Once per redemption (`restored_at`). A grant that was
 * cancelled meanwhile gets nothing back.
 */
export async function restoreOrderRedemptions(container: any, orderId: string) {
  const svc = grantsModule(container)
  const rows: any[] = await recordOrderRedemptions(container, orderId)
  const restored: Array<{ grant_id: string; amount: number }> = []
  for (const row of rows) {
    if (row.restored_at) continue
    const amount = round2(num(row.amount))
    if (!(amount > 0)) continue
    const grant = await svc.retrieveStoreCreditGrant(row.grant_id).catch(() => null)
    if (!grant || grant.voided_at) continue
    // Stamp first: a second run must never credit twice.
    await svc.updateStoreCreditRedemptions({ id: row.id, restored_at: new Date(), restored_amount: amount })
    try {
      await container.resolve(PLUGIN_STORE_CREDIT).creditAccounts([
        {
          account_id: grant.account_id,
          amount,
          reference: RESTORE_LEDGER_REFERENCE,
          reference_id: orderId,
          note: "Order cancelled: store credit given back",
        },
      ])
    } catch (e) {
      await svc.updateStoreCreditRedemptions({ id: row.id, restored_at: null, restored_amount: null })
      throw e
    }
    restored.push({ grant_id: grant.id, amount })
  }
  return restored
}
