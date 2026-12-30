import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { confirmedHandmadeShawls } from "../../../../modules/in-gst-tax/lib/handmade"
import { recheckOrderGst, type RecheckLine } from "../../../../modules/in-gst-tax/lib/recheck"
import { TAX_INVOICE_MODULE } from "../../../../modules/tax_invoice"
import type {
  MaintenanceChange,
  MaintenanceJob,
  MaintenanceJobResult,
} from "./registry"

/**
 * Re-check GST on India orders under the per-piece rule (#2973).
 *
 * Before the `in-gst` tax provider, GST came from a product-type tag. Design
 * lines and shipping were always 5%, products with their own type were always
 * 5%, and a ₹2,600 kurta (₹2,476 before GST) was 18%. Orders placed then still
 * carry those tax lines.
 *
 * - No `order_id`: lists every open INR order whose GST would change, with the
 *   difference. Writes nothing, ever.
 * - `order_id`: previews that one order line by line; with dry_run=false it
 *   replaces the order's tax lines and moves its stored summary.
 *
 * 🔑 Store prices INCLUDE GST, so a store order's total does not move: only the
 * GST inside it. A design order's prices EXCLUDE GST, so its total and the
 * balance the buyer owes DO move. Apply only after the founder says yes for
 * that order, then bill the new balance with `send_order_invoice` (an edit
 * does not move the deposit schedule).
 *
 * Refuses to apply: a cancelled order, an order with an issued tax invoice
 * (that needs a revised invoice / credit note by hand), and any order while
 * the IN tax region is not yet on the `in-gst` provider (the next recompute
 * would put the old rates back).
 */

const paramsSchema = z.object({
  order_id: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
})

const JOB_ID = "recheck-in-gst-slab"
const PROVIDER_ID = "tp_in-gst_in-gst"
const OPEN_STATUSES = ["pending", "requires_action", "draft"]

const ORDER_FIELDS = [
  "id",
  "display_id",
  "status",
  "currency_code",
  "metadata",
  "total",
  "tax_total",
  "summary",
  "shipping_address.country_code",
  "items.id",
  "items.title",
  "items.product_id",
  "items.unit_price",
  "items.quantity",
  "items.is_tax_inclusive",
  "items.adjustments.amount",
  "items.tax_lines.rate",
  "shipping_methods.id",
  "shipping_methods.name",
  "shipping_methods.amount",
  "shipping_methods.is_tax_inclusive",
  "shipping_methods.adjustments.amount",
  "shipping_methods.tax_lines.rate",
]

const sumRates = (taxLines: any[] | undefined) =>
  (taxLines ?? []).reduce((s, t) => s + Number(t?.rate ?? 0), 0)
const sumAmounts = (adj: any[] | undefined) =>
  (adj ?? []).reduce((s, a) => s + Number(a?.amount ?? 0), 0)

type ProductFacts = { hs: Map<string, string | null>; handmade: Set<string> }

function toLines(order: any, facts: ProductFacts): RecheckLine[] {
  return [
    ...(order.items ?? []).map((i: any) => ({
      id: i.id,
      kind: "item" as const,
      title: i.title ?? "",
      unit_price: Number(i.unit_price ?? 0),
      quantity: Number(i.quantity ?? 1),
      discount: sumAmounts(i.adjustments),
      is_tax_inclusive: Boolean(i.is_tax_inclusive),
      hs_code: i.product_id ? facts.hs.get(i.product_id) ?? null : null,
      handmade_shawl: facts.handmade.has(i.product_id),
      current_rate: sumRates(i.tax_lines),
    })),
    ...(order.shipping_methods ?? []).map((m: any) => ({
      id: m.id,
      kind: "shipping" as const,
      title: m.name ?? "Shipping",
      unit_price: Number(m.amount ?? 0),
      quantity: 1,
      discount: sumAmounts(m.adjustments),
      is_tax_inclusive: Boolean(m.is_tax_inclusive),
      hs_code: null,
      current_rate: sumRates(m.tax_lines),
    })),
  ]
}

async function productFacts(container: any, orders: any[]): Promise<ProductFacts> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const ids = [
    ...new Set(
      orders.flatMap((o) => (o.items ?? []).map((i: any) => i.product_id)).filter(Boolean)
    ),
  ]
  const map = new Map<string, string | null>()
  if (!ids.length) return { hs: map, handmade: new Set() }
  // By id only: a filtered /admin/products read goes through the index engine.
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "hs_code"],
    filters: { id: ids },
  })
  for (const p of data ?? []) map.set(p.id, p.hs_code ?? null)
  const handmade = await confirmedHandmadeShawls(container.resolve(ContainerRegistrationKeys.PG_CONNECTION), ids)
  return { hs: map, handmade }
}

const isIndia = (o: any) =>
  String(o.currency_code ?? "").toLowerCase() === "inr" &&
  String(o.shipping_address?.country_code ?? "in").toLowerCase() === "in"

export const recheckInGstSlabJob: MaintenanceJob = {
  id: JOB_ID,
  label: "Re-check GST on India orders (5% / 18% per piece)",
  description:
    "#2973. Without `order_id`: lists open INR orders whose GST would change under the per-piece rule (5% up to ₹2,500 a piece before GST, 18% above; fabric HS 50–60 and staff-marked handmade shawls always 5%; shipping takes the highest goods rate) and the difference. Writes nothing. With `order_id`: previews that order line by line; dry_run=false replaces its tax lines and moves its stored summary. Store orders keep their total (prices include GST); design orders' totals and balances MOVE (prices exclude GST) — apply only with the founder's yes, then bill with send_order_invoice. Refuses a cancelled order, one with an issued tax invoice, and any apply before the IN tax region is on the in-gst provider.",
  params: [
    {
      name: "order_id",
      type: "string",
      required: false,
      description: "One order to preview / apply. Leave out to list all affected open orders.",
    },
    {
      name: "limit",
      type: "number",
      required: false,
      description: "List mode: how many recent open orders to scan (default 300).",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params ?? {})
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ")
      )
    }
    const { order_id, limit } = parsed.data
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

    // ── List mode: never writes ────────────────────────────────────────────
    if (!order_id) {
      const { data: orders } = await query.graph({
        entity: "order",
        fields: ORDER_FIELDS,
        filters: { status: OPEN_STATUSES, currency_code: "inr" },
        pagination: { take: limit ?? 300, order: { created_at: "DESC" } },
      })
      const india = (orders ?? []).filter(isIndia)
      const facts = await productFacts(container, india)
      const changes: MaintenanceChange[] = []
      let taxDelta = 0
      let totalDelta = 0
      for (const o of india) {
        const r = recheckOrderGst(toLines(o, facts))
        if (!r.changed.length) continue
        taxDelta += r.tax_after - r.tax_before
        totalDelta += r.total_after - r.total_before
        changes.push({
          entity: "order",
          id: o.id,
          field: "tax_total / total",
          before: { display_id: o.display_id, tax: r.tax_before, total: r.total_before },
          after: { tax: r.tax_after, total: r.total_after },
          note:
            (o.metadata?.source === "design-order" ? "design order (balance moves). " : "") +
            r.changed
              .map((l) => `${l.kind === "shipping" ? "shipping" : l.title}: ${l.current_rate}% → ${l.new_rate}%`)
              .join("; "),
        })
      }
      return {
        job_id: JOB_ID,
        dry_run: true,
        applied: false,
        summary:
          `${changes.length} of ${india.length} open India orders would change: GST ${taxDelta >= 0 ? "+" : ""}${Math.round(taxDelta * 100) / 100}, ` +
          `totals ${totalDelta >= 0 ? "+" : ""}${Math.round(totalDelta * 100) / 100} (only design orders' totals move). List only; run per order to apply.`,
        changes,
      }
    }

    // ── One order ──────────────────────────────────────────────────────────
    const read = async () =>
      (await query.graph({ entity: "order", fields: ORDER_FIELDS, filters: { id: order_id } }))
        .data?.[0]
    const order = await read()
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${order_id} not found`)

    const refuse = (message: string): MaintenanceJobResult => ({
      job_id: JOB_ID,
      dry_run,
      applied: false,
      summary: `REFUSED: ${message}`,
      changes: [],
    })
    if (!isIndia(order)) return refuse("Not an INR order shipping to India.")
    if (order.status === "canceled") return refuse("This order is cancelled.")

    const facts = await productFacts(container, [order])
    const r = recheckOrderGst(toLines(order, facts))
    const paid = Number(order.summary?.transaction_total ?? order.summary?.paid_total ?? 0)

    const changes: MaintenanceChange[] = r.changed.map((l) => ({
      entity: l.kind === "item" ? "order_line_item" : "order_shipping_method",
      id: l.id,
      field: "tax rate",
      before: { rate: l.current_rate, tax: l.tax_before },
      after: { rate: l.new_rate, tax: l.tax_after },
      note: l.title,
    }))
    if (!r.changed.length) {
      return {
        job_id: JOB_ID,
        dry_run,
        applied: false,
        summary: `Order #${order.display_id} already follows the per-piece rule. Nothing to do.`,
        changes: [],
      }
    }
    changes.push({
      entity: "order",
      id: order_id,
      field: "total",
      before: r.total_before,
      after: r.total_after,
      note: `GST ${r.tax_before} → ${r.tax_after}; paid ${paid}; owed after ${Math.round((r.total_after - paid) * 100) / 100}`,
    })

    const headline =
      `Order #${order.display_id}: GST ${r.tax_before} → ${r.tax_after}, total ${r.total_before} → ${r.total_after}, ` +
      `paid ${paid}, owed ${Math.round((r.total_after - paid) * 100) / 100}`

    if (dry_run) {
      return { job_id: JOB_ID, dry_run, applied: false, summary: `Would set: ${headline}.`, changes }
    }

    // Guards that only matter for a write.
    const tax: any = container.resolve(Modules.TAX)
    const [region] = await tax.listTaxRegions({ country_code: "in", parent_id: null })
    if (region?.provider_id !== PROVIDER_ID) {
      return refuse(
        `The IN tax region is on "${region?.provider_id}", not ${PROVIDER_ID}. Switch it first, or the next recompute puts the old rates back.`
      )
    }
    const invoices: any = container.resolve(TAX_INVOICE_MODULE)
    const issued = await invoices.listTaxInvoices({ order_id, status: "issued" })
    if (issued?.length) {
      return refuse(
        `A tax invoice is already issued for this order (${issued.map((i: any) => i.id).join(", ")}). It needs a revised invoice or credit note by hand.`
      )
    }

    const orderModule: any = container.resolve(Modules.ORDER)
    const describe = (rate: number) => `GST ${rate}%`
    await orderModule.setOrderLineItemTaxLines(
      order_id,
      r.lines
        .filter((l) => l.kind === "item")
        .map((l) => ({
          item_id: l.id,
          rate: l.new_rate,
          code: "GST",
          description: describe(l.new_rate),
          provider_id: "in-gst",
        }))
    )
    await orderModule.setOrderShippingMethodTaxLines(
      order_id,
      r.lines
        .filter((l) => l.kind === "shipping")
        .map((l) => ({
          shipping_method_id: l.id,
          rate: l.new_rate,
          code: "GST",
          description: describe(l.new_rate),
          provider_id: "in-gst",
        }))
    )

    // The stored summary does not follow tax lines written outside an order
    // change (see add-missing-design-order-tax-job.ts).
    const after = await read()
    const newTotal = Number(after.total)
    const [summaryRow] = await orderModule.listOrderSummaries({ order_id })
    if (summaryRow) {
      const totals = { ...(summaryRow.totals ?? {}) }
      const transactionTotal = Number(totals.transaction_total ?? 0)
      for (const key of ["current_order_total", "original_order_total", "accounting_total"]) {
        totals[key] = newTotal
      }
      totals.pending_difference = Math.round((newTotal - transactionTotal) * 100) / 100
      await orderModule.updateOrderSummaries({ id: summaryRow.id, totals })
    }

    const final = await read()
    return {
      job_id: JOB_ID,
      dry_run,
      applied: true,
      summary:
        `Set: order #${order.display_id} GST ${r.tax_before} → ${Math.round(Number(final.tax_total) * 100) / 100}, total ${r.total_before} → ${Math.round(Number(final.total) * 100) / 100}, ` +
        `owed ${Number(final.summary?.pending_difference ?? 0)}. Bill a design-order balance with send_order_invoice.`,
      changes,
    }
  },
}
