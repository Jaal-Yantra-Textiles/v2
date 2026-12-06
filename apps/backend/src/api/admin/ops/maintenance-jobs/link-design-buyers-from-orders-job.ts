import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import designOrderLink from "../../../../links/design-order-link"
import { linkDesignBuyerFromOrder } from "../../../../workflows/designs/link-design-buyer-from-order"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

const MAX_SCAN = 5000

const paramsSchema = z.object({
  order_ids: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) =>
      (Array.isArray(v) ? v : String(v ?? "").split(","))
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  limit: z.coerce.number().int().positive().max(MAX_SCAN).optional().default(500),
})

/**
 * Backfill for the order.placed rule "the buyer of a design order owns the
 * design" (founder 2026-12-05). Orders placed before it shipped left their
 * designs with no customer, so every production email about them reached
 * nobody. Same writer as the subscriber; sends nothing.
 */
export const linkDesignBuyersFromOrdersJob: MaintenanceJob = {
  id: "link-design-buyers-from-orders",
  label: "Attach each design order's buyer to its designs",
  description:
    `For orders that carry designs (design ↔ order link or an item's metadata.design_id), attach the order's customer to every design that has NO customer yet — that link is how production-started / materials-delivered / production-complete emails find their recipient; without it they are dropped silently. Sale orders only (a partner work order is skipped). A design already owned by a different customer is reported, never reassigned. Sends no email. Provide order_ids, or omit to scan orders linked to designs (default 500, max ${MAX_SCAN}). Preview first.`,
  params: [
    { name: "order_ids", type: "string", required: false, description: "Comma-separated order ids (default: scan orders linked to designs)" },
    { name: "limit", type: "number", required: false, description: `Max orders to scan (default 500, max ${MAX_SCAN})` },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const { order_ids, limit } = paramsSchema.parse(params)
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

    let targets: string[] = order_ids
    if (!targets.length) {
      const { data } = await query.graph({
        entity: designOrderLink.entryPoint,
        fields: ["order_id"],
        pagination: { skip: 0, take: limit * 4 },
      })
      targets = [...new Set(((data || []) as any[]).map((r) => String(r.order_id)).filter(Boolean))].slice(0, limit)
    }

    const changes: MaintenanceChange[] = []
    const errors: Array<{ id: string; message: string }> = []
    let already = 0
    let workOrders = 0
    let noCustomer = 0

    for (const orderId of targets) {
      try {
        const r = await linkDesignBuyerFromOrder(container, orderId, { dryRun: dry_run })
        if (r.skipped_reason === "work_order") workOrders++
        if (r.skipped_reason === "no_customer") noCustomer++
        already += r.already_theirs.length
        for (const designId of r.link) {
          changes.push({
            entity: "design",
            id: designId,
            field: "customer_link",
            before: null,
            after: r.customer_id,
            note: `buyer of order ${orderId}`,
          })
        }
        for (const o of r.owned_by_other) {
          errors.push({
            id: o.design_id,
            message: `on order ${orderId} (customer ${r.customer_id}) but already owned by ${o.customer_id} — not reassigned`,
          })
        }
      } catch (e: any) {
        errors.push({ id: orderId, message: e?.message ?? String(e) })
      }
    }

    const verb = dry_run ? "Would attach" : "Attached"
    return {
      job_id: linkDesignBuyersFromOrdersJob.id,
      dry_run,
      applied: !dry_run && changes.length > 0,
      summary:
        `${verb} the buyer to ${changes.length} design(s) across ${targets.length} order(s) — ` +
        `${already} already theirs, ${workOrders} work order(s) skipped, ${noCustomer} order(s) with no customer`,
      changes,
      errors,
    }
  },
}
