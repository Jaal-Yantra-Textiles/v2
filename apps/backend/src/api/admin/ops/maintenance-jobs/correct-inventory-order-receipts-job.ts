import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"

import { FULLFILLED_ORDERS_MODULE } from "../../../../modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../../../modules/inventory_orders"
import {
  parseLineTotals,
  planReceiptCorrection,
  sumReceipts,
} from "../../../../workflows/inventory_orders/lib/plan-receipt-correction"
import type {
  MaintenanceChange,
  MaintenanceJob,
  MaintenanceJobResult,
} from "./registry"

export const CORRECT_RECEIPTS_JOB_ID = "correct-inventory-order-receipts"

const paramsSchema = z.object({
  order_id: z.string().trim().min(1, "order_id is required"),
  lines: z.string().optional(),
  sync_partner_record: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => v === true || v === "true"),
  note: z.string().trim().min(5, "note is required: say how the correct figure was established"),
})

const money = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

/**
 * Correct what an inventory order's lines RECEIVED, and nothing else (#1613).
 *
 * The operator states the correct received TOTAL per line. The job writes one
 * `correction` receipt row per line whose total differs, holding the DELTA, so
 * the history of what was recorded before stays readable.
 *
 * 🔴 What it deliberately does NOT do:
 *
 *  - **Post or reverse stock.** It is for a receipt record that disagrees with
 *    goods already counted. If the stock is wrong too, that is a different job.
 *  - **Change the order's status**, or emit `inventory-order.status-changed` /
 *    the service's generic `updated`: the partner WhatsApp status flow listens
 *    there. The partner record is written with one SQL UPDATE for that reason.
 *  - **Touch payouts.** Payouts are priced from these rows, so the order's
 *    receipt value moves; the preview states by how much. A draft payout is
 *    refreshed by its own job.
 */
export const correctInventoryOrderReceiptsJob: MaintenanceJob = {
  id: CORRECT_RECEIPTS_JOB_ID,
  label: "Correct what an inventory order's lines received (no stock, no message)",
  description:
    "Set the received TOTAL on named lines of one inventory order by writing a 'correction' receipt row holding the difference, and optionally set metadata.partner_delivered_lines to match the receipts. For an order whose receipt record is wrong while the goods are already counted. Posts NO stock, changes NO status, emits NO status event (so no partner WhatsApp). Refuses a line that is not on the order and a negative total. A second run with the same totals writes nothing. Payouts are priced from receipts, so the dry run states the change in the order's receipt value and the current stock of each line's item for a sanity check. Writes a timeline row.",
  params: [
    { name: "order_id", type: "string", required: true, description: "The inventory order" },
    {
      name: "lines",
      type: "string",
      required: false,
      description:
        "Comma-separated <order line id>=<correct received total>, e.g. 01ABC=3,01DEF=32. Totals, not differences.",
    },
    {
      name: "sync_partner_record",
      type: "boolean",
      required: false,
      description:
        "Also set metadata.partner_delivered_lines to the receipt totals of every line (after any corrections named here)",
    },
    {
      name: "note",
      type: "string",
      required: true,
      description: "How the correct figure was established (who ruled, what was counted)",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params)
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ")
      )
    }
    const { order_id, sync_partner_record, note } = parsed.data

    let totals: Record<string, number>
    try {
      totals = parseLineTotals(parsed.data.lines)
    } catch (e: any) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `lines: ${e?.message ?? e}`)
    }

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

    const { data: orders } = await query.graph({
      entity: "inventory_orders",
      fields: [
        "id",
        "status",
        "metadata",
        "orderlines.id",
        "orderlines.quantity",
        "orderlines.price",
        "orderlines.material_name",
        "orderlines.inventory_items.id",
        "orderlines.line_fulfillments.id",
        "orderlines.line_fulfillments.quantity_delta",
      ],
      filters: { id: [order_id] },
    })
    const order = (orders || [])[0]
    if (!order) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Inventory order ${order_id} not found`)
    }
    if (order.status === "Cancelled") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Inventory order ${order_id} is cancelled: its receipts were reversed with it`
      )
    }

    const orderlines = ((order.orderlines || []) as any[]).filter(Boolean)
    const plan = planReceiptCorrection({
      orderlines,
      metadata: order.metadata,
      totals,
      sync_partner_record,
    })
    if (!plan.ok) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, plan.reason)
    }

    // Current stock per line item, for the operator's eyes only. Read through
    // query.graph so this job never holds the inventory service at all.
    const stockNote = new Map<string, string>()
    const itemByLine = new Map<string, string>()
    for (const c of plan.corrections) {
      const line = orderlines.find((l) => String(l.id) === c.line_id)
      const item = Array.isArray(line?.inventory_items) ? line.inventory_items[0] : line?.inventory_items
      if (item?.id) itemByLine.set(c.line_id, String(item.id))
    }
    if (itemByLine.size) {
      try {
        const { data: levels } = await query.graph({
          entity: "inventory_level",
          fields: ["inventory_item_id", "location_id", "stocked_quantity"],
          filters: { inventory_item_id: Array.from(new Set(itemByLine.values())) },
        })
        for (const [lineId, itemId] of itemByLine) {
          const mine = ((levels || []) as any[]).filter((l) => l.inventory_item_id === itemId)
          stockNote.set(
            lineId,
            mine.length
              ? mine.map((l) => `${Number(l.stocked_quantity)} at ${l.location_id}`).join(", ")
              : "no stock record"
          )
        }
      } catch {
        // A sanity figure only: never a reason to refuse the correction.
      }
    }

    const changes: MaintenanceChange[] = plan.corrections.map((c) => ({
      entity: "inventory_order_line",
      id: c.line_id,
      field: "received (sum of line_fulfillments)",
      before: c.before,
      after: c.after,
      note:
        `order ${order_id} (${order.status})` +
        (c.material_name ? ` · ${c.material_name}` : "") +
        ` · ordered ${c.ordered} @ ${money(c.unit_price)}/unit` +
        ` · correction row ${c.delta > 0 ? "+" : ""}${c.delta}` +
        ` · receipt value ${c.value_change >= 0 ? "+" : ""}${money(c.value_change)}` +
        ` · stock now: ${stockNote.get(c.line_id) ?? "not read"} (NOT changed)`,
    }))

    if (plan.partner_record_after && plan.partner_record_changes) {
      changes.push({
        entity: "inventory_order",
        id: order_id,
        field: "metadata.partner_delivered_lines",
        before: (order.metadata || {}).partner_delivered_lines ?? null,
        after: plan.partner_record_after,
        note: "partner record set to the receipt totals · no status change, no partner message",
      })
    }

    const valueLine = `Receipt value ${plan.value_change >= 0 ? "+" : ""}${money(plan.value_change)}.`
    const untouched = "No stock posted, no status change, no partner message."

    if (!changes.length) {
      return {
        job_id: CORRECT_RECEIPTS_JOB_ID,
        dry_run,
        applied: false,
        summary: `Nothing to correct on ${order_id}: the named totals and the partner record already match.`,
        changes,
      }
    }

    if (dry_run) {
      return {
        job_id: CORRECT_RECEIPTS_JOB_ID,
        dry_run,
        applied: false,
        summary: `Would correct ${plan.corrections.length} line(s) on ${order_id}${
          plan.partner_record_changes ? " and set the partner record to match" : ""
        }. ${valueLine} ${untouched}`,
        changes,
      }
    }

    const fulfillments: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const inventoryOrders: any = container.resolve(ORDER_INVENTORY_MODULE)
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)

    const transactionId = `maint:${CORRECT_RECEIPTS_JOB_ID}:${Date.now()}`
    const errors: Array<{ id: string; message: string }> = []
    let written = 0

    for (const c of plan.corrections) {
      try {
        const created = await fulfillments.createLine_fulfillments({
          quantity_delta: c.delta,
          event_type: "correction",
          transaction_id: transactionId,
          notes: note,
          metadata: {
            job: CORRECT_RECEIPTS_JOB_ID,
            total_before: c.before,
            total_after: c.after,
          },
        })
        await link.create([
          {
            [ORDER_INVENTORY_MODULE]: { inventory_order_line_id: c.line_id },
            [FULLFILLED_ORDERS_MODULE]: { line_fulfillment_id: created.id },
          },
          {
            [ORDER_INVENTORY_MODULE]: { inventory_orders_id: order_id },
            [FULLFILLED_ORDERS_MODULE]: { line_fulfillment_id: created.id },
          },
        ])
        written++
      } catch (e: any) {
        errors.push({ id: c.line_id, message: e?.message ?? String(e) })
      }
    }

    // Read every corrected line back: a write that reports success may have
    // persisted nothing, and a link that failed leaves the row unsummed.
    if (plan.corrections.length) {
      const { data: after } = await query.graph({
        entity: "inventory_orders",
        fields: ["id", "orderlines.id", "orderlines.line_fulfillments.quantity_delta"],
        filters: { id: [order_id] },
      })
      const afterLines = (((after || [])[0]?.orderlines || []) as any[]).filter(Boolean)
      for (const c of plan.corrections) {
        const got = sumReceipts(afterLines.find((l) => String(l.id) === c.line_id))
        if (Math.abs(got - c.after) > 0.0001 && !errors.some((e) => e.id === c.line_id)) {
          errors.push({ id: c.line_id, message: `read back ${got}, wanted ${c.after}` })
        }
      }
    }

    let partnerRecordWritten = false
    if (plan.partner_record_after && plan.partner_record_changes && !errors.length) {
      const metadata = {
        ...(order.metadata ?? {}),
        partner_delivered_lines: plan.partner_record_after,
        receipts_corrected: {
          at: new Date().toISOString(),
          job: CORRECT_RECEIPTS_JOB_ID,
          note,
          previous_partner_delivered_lines: (order.metadata || {}).partner_delivered_lines ?? null,
        },
      }
      // One SQL UPDATE, never the service: updateInventoryOrders emits the
      // generic `updated` event, and the status flow hangs off the same bus.
      const result = await pg.raw(
        `update inventory_orders
            set metadata = ?::jsonb, updated_at = now()
          where id = ? and status = ? and deleted_at is null
         returning id`,
        [JSON.stringify(metadata), order_id, order.status]
      )
      const rows = result?.rows ?? result ?? []
      if (rows.length) partnerRecordWritten = true
      else errors.push({ id: order_id, message: `status moved from '${order.status}' while running — partner record not written` })
    }

    if (written || partnerRecordWritten) {
      try {
        await inventoryOrders.createInventoryOrderActivities({
          inventory_order_id: order_id,
          activity_type: "lifecycle_event",
          kind: "receipts_corrected",
          actor_type: "admin",
          actor_id: null,
          partner_id: null,
          channel: null,
          message_id: null,
          template_name: null,
          recipient: null,
          summary: `Receipts corrected on ${written} line(s)${
            partnerRecordWritten ? ", partner record set to match" : ""
          }. No stock posted, no status change, no partner message. ${note}`,
          payload: {
            corrections: plan.corrections.map((c) => ({
              line_id: c.line_id,
              before: c.before,
              after: c.after,
              delta: c.delta,
            })),
            partner_record_synced: partnerRecordWritten,
            value_change: plan.value_change,
          },
          occurred_at: new Date(),
        })
      } catch (e: any) {
        logger?.warn?.(`[${CORRECT_RECEIPTS_JOB_ID}] ${order_id}: timeline row failed: ${e?.message ?? e}`)
      }
    }

    return {
      job_id: CORRECT_RECEIPTS_JOB_ID,
      dry_run,
      applied: written > 0 || partnerRecordWritten,
      summary:
        `Corrected ${written} of ${plan.corrections.length} line(s) on ${order_id}` +
        `${partnerRecordWritten ? "; partner record set to match" : ""}. ${valueLine} ${untouched}` +
        (errors.length ? ` ${errors.length} failed — see errors.` : ""),
      changes,
      ...(errors.length ? { errors } : {}),
    }
  },
}
