import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { FULLFILLED_ORDERS_MODULE } from "../../../../modules/fullfilled_orders"
import { getInventoryOrderRoute } from "../../../../workflows/inventory_orders/lib/repoint-route"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * #3103 / founder 2026-12-28 — "correct it".
 *
 * Until #3132 an ORDINARY supplier purchase (delivered to the buyer's own
 * warehouse) never took the goods off the supplier's warehouse when they sent
 * them, so every supplier's stock read high by everything they ever sold. #3132
 * fixed the send going forward and marks each dispatch it takes
 * (`inventory_dispatch.supplier_stock_taken_at`); this job takes the stock for
 * the sends before it.
 *
 * Which sends:
 *  - a supplier's dispatch (`inventory_dispatch`, written only by the supplier's
 *    send) dated before `before`, never marked as taken;
 *  - the order ships FROM a warehouse of the partner who sent it — the same rule
 *    the #3132 send uses; an order shipping from someone else's warehouse (JYT's
 *    own) is left alone;
 *  - not a deliver-to-maker order (#3119), whose send always took its stock.
 *
 * 🔴 `before` is REQUIRED and must be no later than the moment the running
 * server started including #3132: a send made by #3132's code before this
 * job's marker existed took its stock but carries no mark. Merge time of #3132:
 * 2026-12-28T00:31:20Z.
 *
 * Safety:
 *  - dry run by default: per supplier warehouse and item, what comes off and
 *    what the stock becomes;
 *  - an item whose stock would go below 0 is FLAGGED and left untouched (never
 *    clamped): stock that was moved or counted by hand since needs a person;
 *  - apply marks every dispatch it took, so a second run takes nothing.
 */

const paramsSchema = z.object({
  before: z
    .string()
    .min(1, "before is required: the time the running server started including #3132 (ISO date)")
    .refine((s) => !Number.isNaN(Date.parse(s)), "before must be an ISO date, e.g. 2026-12-28T00:31:20Z"),
  /** One supplier, for a spot check. */
  partner_id: z.string().min(1).optional(),
})

type Candidate = {
  dispatch_id: string
  order_id: string
  partner_id: string
  inventory_item_id: string
  location_id: string
  quantity: number
}

export const correctSupplierStockForPastSendsJob: MaintenanceJob = {
  id: "correct-supplier-stock-for-past-sends",
  label: "Take past supplier sales off the supplier's warehouse",
  description:
    "Before #3132, an ordinary supplier purchase never took the goods off the supplier's own warehouse when they sent them, so supplier stock reads high by every past sale. This takes each past send (a supplier dispatch dated before `before`, never marked as taken) off the warehouse it shipped from — only when that warehouse belongs to the supplier who sent it, never JYT's or anyone else's, and never a deliver-to-maker order (those always took their stock). Dry run by default: lists, per supplier warehouse and item, what comes off and what the stock becomes. An item that would go below 0 is flagged and left untouched for a person, never clamped. Apply marks each dispatch it takes (inventory_dispatch.supplier_stock_taken_at), so a second run takes nothing. `before` is required and must be no later than when the running server started including #3132 (merged 2026-12-28T00:31:20Z): sends after that took their stock already.",
  params: [
    {
      name: "before",
      type: "string",
      required: true,
      description:
        "ISO date. Only sends dated before this. Must be no later than when the running server started including #3132 (merged 2026-12-28T00:31:20Z).",
    },
    {
      name: "partner_id",
      type: "string",
      required: false,
      description: "Only this supplier, e.g. for a spot check before a full pass.",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params)
    if (!parsed.success) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
    }
    const before = new Date(parsed.data.before)
    const dispatchSvc: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const inventory: any = container.resolve(Modules.INVENTORY)

    const all: any[] = await dispatchSvc.listInventoryDispatches(
      {
        supplier_stock_taken_at: null,
        dispatched_at: { $lt: before },
        ...(parsed.data.partner_id ? { partner_id: parsed.data.partner_id } : {}),
      },
      { take: null }
    )
    const dispatches = all.filter((d) => !!d.partner_id && Number(d.quantity) > 0)

    const errors: Array<{ id: string; message: string }> = []
    const changes: MaintenanceChange[] = []
    const candidates: Candidate[] = []
    const ownCache = new Map<string, Set<string>>()

    const byOrder = new Map<string, any[]>()
    for (const d of dispatches) {
      const list = byOrder.get(d.inventory_order_id) ?? []
      list.push(d)
      byOrder.set(d.inventory_order_id, list)
    }

    for (const [orderId, list] of byOrder) {
      try {
        const { data } = await query.graph({
          entity: "inventory_orders",
          fields: ["id", "deliver_to_partner_id", "orderlines.id", "orderlines.inventory_items.id"],
          filters: { id: orderId },
        })
        const order = data?.[0]
        if (!order) continue
        if (order.deliver_to_partner_id) continue // #3119's send always took its stock
        const fromId = (await getInventoryOrderRoute(container, orderId)).fromId
        if (!fromId) continue
        for (const d of list) {
          let own = ownCache.get(d.partner_id)
          if (!own) {
            const { data: p } = await query.graph({
              entity: "partners",
              fields: ["stock_locations.id"],
              filters: { id: d.partner_id },
            })
            own = new Set(((p?.[0]?.stock_locations ?? []) as any[]).map((l) => String(l?.id)))
            ownCache.set(d.partner_id, own)
          }
          if (!own.has(String(fromId))) continue // shipped from someone else's warehouse
          const ol = (order.orderlines ?? []).find((x: any) => String(x?.id) === String(d.inventory_order_line_id))
          const itemId = (ol?.inventory_items ?? [])[0]?.id
          if (!itemId) continue
          candidates.push({
            dispatch_id: d.id,
            order_id: orderId,
            partner_id: d.partner_id,
            inventory_item_id: itemId,
            location_id: String(fromId),
            quantity: Number(d.quantity),
          })
        }
      } catch (e: any) {
        errors.push({ id: orderId, message: e?.message ?? String(e) })
      }
    }

    // One decision per warehouse + item: what comes off in total, and whether
    // the stock can bear it.
    const groups = new Map<string, Candidate[]>()
    for (const c of candidates) {
      const key = `${c.location_id}|${c.inventory_item_id}`
      groups.set(key, [...(groups.get(key) ?? []), c])
    }

    let taken = 0
    let flagged = 0
    let noLevel = 0
    const now = new Date()
    for (const [, group] of groups) {
      const { inventory_item_id, location_id, partner_id } = group[0]
      const total = Math.round(group.reduce((s, c) => s + c.quantity, 0) * 1000) / 1000
      const [level] = await inventory.listInventoryLevels({ inventory_item_id, location_id })
      const orders = Array.from(new Set(group.map((c) => c.order_id)))
      if (!level) {
        noLevel++
        changes.push({
          entity: "inventory_level",
          id: `${inventory_item_id}@${location_id}`,
          field: "stocked_quantity",
          before: null,
          after: null,
          note: `SKIPPED: the supplier's warehouse has no stock record for this item; ${total} sent on ${orders.length} order(s) (${orders.join(", ")}). Nothing to take from.`,
        })
        continue
      }
      const stocked = Number(level.stocked_quantity ?? 0)
      const after = Math.round((stocked - total) * 1000) / 1000
      if (after < 0) {
        flagged++
        changes.push({
          entity: "inventory_level",
          id: level.id,
          field: "stocked_quantity",
          before: stocked,
          after: stocked,
          note: `FLAGGED, NOT CHANGED: partner ${partner_id} stocks ${stocked} but past sends total ${total} (${group.length} send(s) on ${orders.join(", ")}); taking them would go to ${after}. Needs a person: the stock was probably moved or counted by hand since.`,
        })
        continue
      }
      changes.push({
        entity: "inventory_level",
        id: level.id,
        field: "stocked_quantity",
        before: stocked,
        after,
        note: `partner ${partner_id}: ${group.length} past send(s) totalling ${total} on ${orders.join(", ")} never came off this warehouse (before #3132).`,
      })
      if (!dry_run) {
        await inventory.adjustInventory(inventory_item_id, location_id, -total)
        await dispatchSvc.updateInventoryDispatches(
          group.map((c) => ({ id: c.dispatch_id, supplier_stock_taken_at: now, supplier_stock_location_id: location_id }))
        )
        taken++
      }
    }

    const ready = changes.length - flagged - noLevel
    return {
      job_id: "correct-supplier-stock-for-past-sends",
      dry_run,
      applied: !dry_run && taken > 0,
      summary: `${candidates.length} past send(s) to take before ${before.toISOString()}: ${ready} warehouse item(s) ${
        dry_run ? "would be corrected" : "corrected"
      }, ${flagged} flagged (would go below 0, left untouched), ${noLevel} with no stock record.`,
      changes,
      ...(errors.length ? { errors } : {}),
    }
  },
}
