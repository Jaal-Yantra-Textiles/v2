import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { buyerFee, buyerPayable, buyerUnitPrice, orderFeeBps } from "../../../../modules/inventory_orders/lib/buyer-fee"
import { latestQualityCheck } from "../../../../modules/inventory_orders/lib/quality-check"

/**
 * #2732 — the producer's own purchases (inventory orders where they are the
 * BUYER). Prices are shown: they are the producer's own costs.
 */
const PURCHASE_FIELDS = [
  "id",
  "status",
  "currency_code",
  "total_price",
  // JYT's margin, and the courier or tax lines: together, what the buyer pays.
  "jyt_fee_bps",
  "charges.type",
  "charges.amount",
  "quantity",
  "order_date",
  "expected_delivery_date",
  "created_at",
  "metadata",
  "buyer_partner_id",
  "supplier_partner_id",
  // #3062 slice 3 — delivered straight to a maker, for one of the buyer's jobs.
  "deliver_to_partner_id",
  "for_production_run_id",
  // Where it is dropped: `later` = paid for, place not chosen yet.
  "drop_choice",
  "drop_decided_at",
  "drop_design_id",
  "bill.id",
  "bill.status",
  // #2732 S1c-b — a replacement points at the purchase that failed.
  "replaces_order_id",
  // Sent = the supplier link exists (written only by send-to-partner).
  "partner.id",
  // #2732 S1c — our quality check, shown to the buyer with its photos.
  "quality_checks.result",
  "quality_checks.outcome",
  "quality_checks.credit_amount",
  "quality_checks.notes",
  "quality_checks.photos",
  "quality_checks.created_at",
  "orderlines.id",
  "orderlines.quantity",
  "orderlines.price",
  "orderlines.material_name",
  "orderlines.inventory_items.id",
  "orderlines.inventory_items.title",
  "orderlines.inventory_items.unit_of_measure",
  "orderlines.line_fulfillments.quantity_delta",
]

function shape(o: any, supplierNames: Map<string, string>, replacedBy: Map<string, string>) {
  return {
    id: o.id,
    status: o.status,
    currency_code: o.currency_code,
    total_price: Number(o.total_price ?? 0),
    /** JYT's fee on top of the supplier's price, or null when this purchase carries none. */
    jyt_fee: orderFeeBps(o) ? { percent: orderFeeBps(o) / 100, amount: buyerFee(o) } : null,
    /** What you pay for this purchase: the supplier's price, courier and tax lines, and JYT's fee. */
    buyer_total: buyerPayable(o, (o.charges ?? []).filter(Boolean)),
    quantity: Number(o.quantity ?? 0),
    order_date: o.order_date,
    expected_delivery_date: o.expected_delivery_date,
    created_at: o.created_at,
    notes: o.metadata?.buyer_notes ?? null,
    bill: o.bill?.id ? { id: o.bill.id, status: o.bill.status } : null,
    replaces_order_id: o.replaces_order_id ?? null,
    replaced_by: replacedBy.has(o.id) ? { id: replacedBy.get(o.id)! } : null,
    quality_check: (() => {
      const c = latestQualityCheck(o.quality_checks)
      if (!c) return null
      const full: any = c
      return {
        result: full.result,
        outcome: full.outcome ?? null,
        credit_amount: full.credit_amount != null ? Number(full.credit_amount) : null,
        notes: full.notes ?? null,
        photos: full.photos ?? [],
        checked_at: full.created_at ?? null,
      }
    })(),
    sent_to_supplier: Array.isArray(o.partner) ? o.partner.length > 0 : !!o.partner?.id,
    supplier: o.supplier_partner_id
      ? { id: o.supplier_partner_id, name: supplierNames.get(o.supplier_partner_id) ?? null }
      : null,
    // Who it is going to: null = the buyer's own warehouse.
    deliver_to: o.deliver_to_partner_id
      ? {
          maker_partner_id: o.deliver_to_partner_id,
          maker_name: supplierNames.get(o.deliver_to_partner_id) ?? null,
          production_run_id: o.for_production_run_id ?? null,
        }
      : null,
    // `undecided`: the supplier holds it until the buyer chooses (see /drop).
    drop: {
      choice: o.drop_choice ?? (o.deliver_to_partner_id ? "maker" : "own_warehouse"),
      undecided: o.drop_choice === "later" && o.status !== "Cancelled",
      decided_at: o.drop_decided_at ?? null,
      design_id: o.drop_design_id ?? null,
    },
    lines: (o.orderlines ?? []).filter(Boolean).map((l: any) => {
      const ordered = Number(l.quantity) || 0
      const received = (l.line_fulfillments ?? []).reduce(
        (s: number, f: any) => s + (Number(f?.quantity_delta) || 0),
        0
      )
      return {
        id: l.id,
        inventory_item_id: l.inventory_items?.[0]?.id ?? l.inventory_items?.id ?? null,
        title: l.material_name ?? l.inventory_items?.[0]?.title ?? l.inventory_items?.title ?? null,
        unit_of_measure: l.inventory_items?.[0]?.unit_of_measure ?? l.inventory_items?.unit_of_measure ?? null,
        quantity: ordered,
        price: Number(l.price ?? 0),
        /** One unit with JYT's fee. `price` stays the supplier's price: it is what is posted back. */
        buyer_unit_price: buyerUnitPrice(o, Number(l.price ?? 0)),
        received,
      }
    }),
  }
}

/** failed purchase id → its live replacement id, for these purchases. */
async function replacementsFor(query: any, orders: any[]): Promise<Map<string, string>> {
  const ids = orders.map((o) => o.id)
  if (!ids.length) return new Map()
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "status", "replaces_order_id"],
    filters: { replaces_order_id: ids },
  })
  return new Map(
    (data ?? []).filter((r: any) => r.status !== "Cancelled").map((r: any) => [r.replaces_order_id, r.id])
  )
}

async function supplierNamesFor(query: any, orders: any[]): Promise<Map<string, string>> {
  const ids = Array.from(
    new Set(orders.flatMap((o) => [o.supplier_partner_id, o.deliver_to_partner_id]).filter(Boolean))
  )
  if (!ids.length) return new Map()
  const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: ids } })
  return new Map((data ?? []).map((p: any) => [p.id, p.name]))
}

export async function listPartnerPurchases(
  container: any,
  buyerPartnerId: string,
  { limit, offset }: { limit: number; offset: number }
) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: "inventory_orders",
    fields: PURCHASE_FIELDS,
    filters: { buyer_partner_id: buyerPartnerId },
    pagination: { skip: offset, take: limit, order: { created_at: "DESC" } },
  })
  const [names, replaced] = await Promise.all([supplierNamesFor(query, data ?? []), replacementsFor(query, data ?? [])])
  return {
    purchases: (data ?? []).map((o: any) => shape(o, names, replaced)),
    count: metadata?.count ?? (data ?? []).length,
  }
}

/** One purchase, or null when it does not exist OR is not this buyer's — never tell them which. */
export async function getPartnerPurchase(container: any, buyerPartnerId: string, id: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: PURCHASE_FIELDS,
    filters: { id, buyer_partner_id: buyerPartnerId },
  })
  const order = data?.[0]
  if (!order) return null
  const [names, replaced] = await Promise.all([supplierNamesFor(query, [order]), replacementsFor(query, [order])])
  return shape(order, names, replaced)
}
