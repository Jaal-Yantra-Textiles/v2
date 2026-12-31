import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { paymentCollectedBy } from "../dropship-supplier-pay"
import { withHeldDeposits } from "../buying-requests/order-deposit"
import { COLLECTED_BY_FIELDS } from "../payments/collected-by"
import { pickupCashHolders } from "../pickup-cash"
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
  restorableAmount,
  round2,
  type GrantLike,
  type LedgerDebit,
  type OrderCreditUse,
  type RedemptionPlan,
} from "./rules"

/**
 * Store credit AFTER the order exists: what was spent, whose money it was,
 * and what JYT owes a partner for it.
 *
 * 🔑 WHAT WAS SPENT IS READ FROM THE LEDGER, NEVER FROM THE ORDER.
 * When a cart completes, the loyalty plugin debits each credit's account and
 * writes a ledger row `{ type: "debit", reference: "cart", reference_id: <cart
 * id> }` (and deletes it again if the completion rolls back). Those rows are
 * the only proof of a spend. An order's credit LINES are not: partner and
 * admin routes can add a credit line to an order, and a forged
 * `store-credit` line naming a grant's account would otherwise read as
 * "₹100,000 of JYT's credit was spent here" (then: give it back on cancel, or
 * owe it to the partner). So a line is used only as a cheap hint that an order
 * is worth looking at; every amount comes from the ledger. No debit, no row,
 * nothing restored, nothing owed.
 *
 * The record is `store_credit_redemption`, written when the order is placed
 * (`recordOrderRedemptions`, idempotent). The payout code reads it through
 * `creditUseByOrder`. An order whose rows were never written (the placement
 * subscriber failed) is worked out from the ledger with the same pure
 * function, so a missing row can never make a payout wrong.
 */

const num = (v: unknown) => {
  const raw = v && typeof v === "object" && "value" in (v as any) ? (v as any).value : v
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

/** The ledger reference the plugin writes when a cart's credit lines are debited at completion. */
export const CART_DEBIT_LEDGER_REFERENCE = "cart"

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
  ...COLLECTED_BY_FIELDS,
]

/** A hint only: the order carries a store-credit line, so the ledger is worth asking. */
const mayHaveCredit = (order: any) =>
  (order?.credit_lines || []).some((l: any) => l?.reference === STORE_CREDIT_LINE_REFERENCE && l.reference_id)

/** The cart each order was placed from. */
const cartIdByOrder = async (container: any, orderIds: string[]): Promise<Map<string, string>> => {
  const out = new Map<string, string>()
  if (!orderIds.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: "order_cart",
    fields: ["order_id", "cart_id"],
    filters: { order_id: orderIds },
  })
  for (const l of links || []) if (l?.order_id && l?.cart_id) out.set(String(l.order_id), String(l.cart_id))
  return out
}

/** What the plugin's ledger debited for each cart, per account. The only proof of a spend. */
export async function ledgerDebitsByCart(container: any, cartIds: string[]): Promise<Map<string, LedgerDebit[]>> {
  const out = new Map<string, LedgerDebit[]>()
  const ids = [...new Set(cartIds.filter(Boolean))]
  if (!ids.length) return out
  const rows: any[] = await container
    .resolve(PLUGIN_STORE_CREDIT)
    .listAccountTransactions(
      { reference: CART_DEBIT_LEDGER_REFERENCE, reference_id: ids, type: "debit" },
      { take: 5000, relations: ["account"] }
    )
  for (const r of rows || []) {
    const cartId = String(r?.reference_id ?? "")
    const accountId = r?.account_id ?? r?.account?.id
    if (!cartId || !accountId) continue
    out.set(cartId, [...(out.get(cartId) ?? []), { account_id: String(accountId), amount: num(r.amount) }])
  }
  return out
}

const grantsByAccount = async (container: any, accountIds: string[]): Promise<Map<string, GrantLike>> => {
  const out = new Map<string, GrantLike>()
  const ids = [...new Set(accountIds.filter(Boolean))]
  if (!ids.length) return out
  const rows: any[] = await grantsModule(container).listStoreCreditGrants({ account_id: ids }, { take: 5000 })
  for (const r of rows || []) out.set(r.account_id, asGrantLike(r))
  return out
}

/** The redemption plan of each order, from the ledger. Orders with no debit are left out. */
const plansFromLedger = async (
  container: any,
  orders: any[]
): Promise<Map<string, { plans: RedemptionPlan[]; cartId: string; debits: LedgerDebit[] }>> => {
  const out = new Map<string, { plans: RedemptionPlan[]; cartId: string; debits: LedgerDebit[] }>()
  if (!orders.length) return out
  const carts = await cartIdByOrder(container, orders.map((o) => o.id))
  const debits = await ledgerDebitsByCart(container, [...carts.values()])
  if (!debits.size) return out
  const grants = await grantsByAccount(
    container,
    [...debits.values()].flat().map((d) => String(d.account_id))
  )
  const storeCache = new Map<string, string | null>()
  const pickupCash = await pickupCashHolders(container, orders.map((o) => o.id))
  await withHeldDeposits(container, orders)
  for (const order of orders) {
    const cartId = carts.get(order.id)
    const own = cartId ? debits.get(cartId) : undefined
    if (!cartId || !own?.length) continue
    const channel = String(order.sales_channel_id ?? "")
    if (!storeCache.has(channel)) {
      storeCache.set(channel, (await creditStoreOfChannel(container, order.sales_channel_id))?.partnerId ?? null)
    }
    const plans = redemptionsForOrder(own, grants, {
      storePartnerId: storeCache.get(channel) ?? null,
      collectedBy: paymentCollectedBy(order, undefined, pickupCash.get(order.id) === "seller"),
    })
    if (plans.length) out.set(order.id, { plans, cartId, debits: own })
  }
  return out
}

/**
 * Write the redemption rows for a placed order. Safe to call any number of
 * times: one row per grant per order, and rows that exist are left alone.
 * Returns the order's rows (existing and new). Writes nothing for an order
 * the ledger shows no debit for.
 */
export async function recordOrderRedemptions(container: any, orderId: string): Promise<any[]> {
  const svc = grantsModule(container)
  const existing: any[] = await svc.listStoreCreditRedemptions({ order_id: orderId }, { take: 200 })

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ORDER_CREDIT_FIELDS, filters: { id: orderId } })
  const order = data?.[0]
  if (!order || !mayHaveCredit(order)) return existing

  const found = (await plansFromLedger(container, [order])).get(orderId)
  const have = new Set(existing.map((r) => r.grant_id))
  const missing = (found?.plans ?? []).filter((p) => !have.has(p.grant_id))
  if (!missing.length) return existing

  try {
    await svc.createStoreCreditRedemptions(
      missing.map((p) => ({
        ...p,
        order_id: orderId,
        cart_id: found!.cartId,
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
  const withCredit = (orders || []).filter(mayHaveCredit)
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
  const fromLedger = await plansFromLedger(container, unrecorded)

  for (const order of withCredit) {
    const use = foldCreditUse(rowsByOrder.get(order.id) ?? fromLedger.get(order.id)?.plans ?? [])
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
 * grants it came from.
 *
 *   - Only what the LEDGER debited for the order's cart is given back, never
 *     more than the row says, less anything already given back.
 *   - Once per redemption: the row is claimed with one conditional update
 *     (`claimRedemptionRestore`), and only the caller whose update changed the
 *     row credits the account. Two cancel events cannot both pay.
 *   - A grant that was cancelled meanwhile gets nothing back.
 */
export async function restoreOrderRedemptions(container: any, orderId: string) {
  const svc = grantsModule(container)
  const rows: any[] = await recordOrderRedemptions(container, orderId)
  const restored: Array<{ grant_id: string; amount: number }> = []
  if (!rows.some((r) => !r.restored_at)) return restored

  const cartId = (await cartIdByOrder(container, [orderId])).get(orderId)
  const debited = new Map<string, number>()
  for (const d of (cartId ? (await ledgerDebitsByCart(container, [cartId])).get(cartId) : undefined) ?? []) {
    debited.set(String(d.account_id), round2((debited.get(String(d.account_id)) ?? 0) + num(d.amount)))
  }

  for (const row of rows) {
    if (row.restored_at) continue
    const grant = await svc.retrieveStoreCreditGrant(row.grant_id).catch(() => null)
    if (!grant || grant.voided_at) continue
    const amount = restorableAmount(row, debited.get(grant.account_id) ?? 0)
    if (!(amount > 0)) continue
    // Claim first, atomically: a second run must never credit twice.
    if (!(await svc.claimRedemptionRestore(row.id, amount))) continue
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
      await svc.releaseRedemptionRestore(row.id)
      throw e
    }
    restored.push({ grant_id: grant.id, amount })
  }
  return restored
}
