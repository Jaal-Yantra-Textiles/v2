import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { readPurchaseBill } from "../../api/partners/purchase-bills/lib/read-bill"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { orderPayableCeiling } from "../../modules/inventory_orders/lib/order-charges"
import {
  MAX_REPLACEMENT_TRIES,
  assertOrderCheckable,
  assertBillPaidForReplacement,
  assertReplaceable,
  liveReplacementOf,
  loadReplacementChain,
} from "./producer-purchase-remedy"
import { assertQualityCheck } from "./record-quality-check"
import { openRemoval } from "./lib/failed-goods-stock"

/**
 * #2732 S1c — everything the admin's quality-check screen needs about one
 * producer purchase, and which actions are open right now.
 *
 * The action flags run the SAME asserts the write workflows run, so the screen
 * never offers a button the server would refuse, and a closed one carries the
 * server's own reason.
 */
export type ActionState = { allowed: boolean; reason: string | null }

/** Run an assert; its message becomes the reason when it refuses. */
async function gate(fn: () => unknown | Promise<unknown>): Promise<ActionState> {
  try {
    await fn()
    return { allowed: true, reason: null }
  } catch (e: any) {
    return { allowed: false, reason: e?.message ?? String(e) }
  }
}

export async function readProducerPurchase(container: any, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)

  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "status",
      "buyer_partner_id",
      "supplier_partner_id",
      "currency_code",
      "total_price",
      "replaces_order_id",
      "bill.id",
      "bill.status",
      "charges.type",
      "charges.amount",
      "quality_checks.*",
      "orderlines.id",
      "orderlines.quantity",
      "orderlines.price",
      "orderlines.inventory_items.id",
      "orderlines.inventory_items.title",
      "orderlines.inventory_items.sku",
    ],
    filters: { id: orderId },
  })
  const order = data?.[0] ?? null
  if (!order) return null
  if (!order.buyer_partner_id) return { is_producer_purchase: false as const, id: order.id }

  const [chain, replacement] = await Promise.all([
    loadReplacementChain(container, order.id),
    liveReplacementOf(container, order.id),
  ])
  const tryNumber = Math.max(0, chain.length - 1)
  const chainSupplierIds: string[] = chain.map((o: any) => o.supplier_partner_id).filter(Boolean)

  const billId: string | null = order.bill?.id ?? null
  const credits: any[] = billId
    ? await svc.listPurchaseBillAdjustments({ bill_id: billId, inventory_order_id: order.id, kind: "credit", status: "active" })
    : []
  const budget = Math.round(orderPayableCeiling(order, order.charges ?? []) * 100) / 100

  const partnerIds = Array.from(new Set([order.buyer_partner_id, ...chainSupplierIds].filter(Boolean)))
  const { data: partners } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: partnerIds } })
  const nameOf = (id: string | null) => (id ? (partners ?? []).find((p: any) => p.id === id)?.name ?? null : null)

  const [canCheck, canReplace, canReturn] = await Promise.all([
    gate(async () => {
      // The record-check step's own asserts (producer order, not cancelled, not still Pending, …).
      assertQualityCheck(order, budget, { inventory_order_id: order.id, result: "passed" })
      await assertOrderCheckable(container, order)
    }),
    // Same preconditions the replacement workflow checks, before a supplier and price are chosen.
    gate(() => {
      assertReplaceable({
        order,
        replacement_id: replacement?.id ?? null,
        returned: credits.some((c) => c.reason === "returned_to_producer"),
        try_number: tryNumber,
        chain_supplier_ids: [],
        new_supplier_id: "",
        budget: 1,
        new_total: 1,
      })
      assertBillPaidForReplacement(order.bill?.status)
    }),
    // Same preconditions the return-money workflow checks.
    gate(() =>
      assertReplaceable({
        order,
        replacement_id: replacement?.id ?? null,
        returned: credits.some((c) => ["returned_to_producer", "replacements_exhausted"].includes(c.reason)),
        try_number: 0,
        chain_supplier_ids: [],
        new_supplier_id: "",
        budget: 1,
        new_total: 1,
      })
    ),
  ])

  const bill = billId ? await readPurchaseBill(container, null, billId) : null
  const checks = [...(order.quality_checks ?? [])]
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((c: any) => ({
      id: c.id,
      result: c.result,
      outcome: c.outcome ?? null,
      credit_amount: c.credit_amount != null ? Number(c.credit_amount) : null,
      notes: c.notes ?? null,
      photos: c.photos ?? [],
      decided_by: c.decided_by ?? null,
      /** What this check took out of the producer's warehouse, and whether it went back. */
      stock_moves: c.stock_moves ?? null,
      created_at: c.created_at,
    }))

  return {
    is_producer_purchase: true as const,
    id: order.id,
    status: order.status,
    currency_code: String(order.currency_code || "inr").toLowerCase(),
    buyer: { id: order.buyer_partner_id, name: nameOf(order.buyer_partner_id) },
    supplier: order.supplier_partner_id ? { id: order.supplier_partner_id, name: nameOf(order.supplier_partner_id) } : null,
    lines: (order.orderlines ?? []).map((l: any) => {
      const item = Array.isArray(l.inventory_items) ? l.inventory_items[0] : l.inventory_items
      return {
        id: l.id,
        inventory_item_id: item?.id ?? null,
        title: item?.title ?? item?.sku ?? null,
        quantity: Number(l.quantity),
        price: Number(l.price),
      }
    }),
    /** What a replacement may cost at most: the money already paid for this purchase. */
    budget,
    try_number: tryNumber,
    max_tries: MAX_REPLACEMENT_TRIES,
    /** Oldest first: the producer's own purchase, then each replacement. */
    chain: [...chain].reverse().map((o: any, i: number) => ({
      id: o.id,
      status: o.status,
      try_number: i,
      supplier: o.supplier_partner_id ? { id: o.supplier_partner_id, name: nameOf(o.supplier_partner_id) } : null,
    })),
    replaced_by: replacement?.id ?? null,
    /** Suppliers who already supplied goods that failed here — never offered again. */
    excluded_supplier_ids: chainSupplierIds,
    credits: credits.map((c) => ({ id: c.id, reason: c.reason, amount: Number(c.amount), notes: c.notes ?? null })),
    latest_check: checks[0] ?? null,
    /** Failed goods currently out of the producer's warehouse (whichever check took them). */
    goods_out: openRemoval(checks)?.moves ?? null,
    checks,
    bill,
    actions: {
      record_check: canCheck,
      replace: canReplace,
      return_money: canReturn,
      record_refund: bill && bill.refund_due > 0
        ? { allowed: true, reason: null }
        : { allowed: false, reason: "Nothing is due back to the producer on this bill." },
    },
  }
}
