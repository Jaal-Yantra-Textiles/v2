import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"

/**
 * Best-effort writer for one `inventory_order_activity` timeline row.
 *
 * Why it exists: `occurred_at` is a required column (NOT NULL, no default).
 * The shipment writers (create, cancel, attach AWB, India Post request and
 * booking) built their rows by hand and left it out, so MikroORM refused every
 * one ("Value for InventoryOrderActivity.occurred_at is required, 'undefined'
 * found") and the try/catch around each call swallowed it. On prod the two
 * DTDC cancels on inv_order_01M8DGBJ81JBJ04C7A3ATPR0TV (2026-11-29) left no
 * timeline entry for exactly this reason. One writer that always stamps the
 * time, and always logs the real error, closes that class of bug.
 *
 * Never throws: the event it records has already happened.
 */
export type InventoryOrderActivityRow = {
  inventory_order_id: string
  /** DB enum: lifecycle_event | reminder_sent | note | system. */
  activity_type: "lifecycle_event" | "reminder_sent" | "note" | "system"
  /** Free text, e.g. "shipment_cancelled". */
  kind: string
  /** DB enum: system | admin | partner | scheduled_flow. */
  actor_type?: "system" | "admin" | "partner" | "scheduled_flow"
  actor_id?: string | null
  partner_id?: string | null
  summary?: string | null
  payload?: Record<string, any> | null
  /** Defaults to now. */
  occurred_at?: Date
}

export function buildInventoryOrderActivityRow(
  row: InventoryOrderActivityRow,
  now: Date = new Date()
): Required<Omit<InventoryOrderActivityRow, "occurred_at">> & { occurred_at: Date } {
  return {
    inventory_order_id: row.inventory_order_id,
    activity_type: row.activity_type,
    kind: row.kind,
    actor_type: row.actor_type ?? "system",
    actor_id: row.actor_id ?? null,
    partner_id: row.partner_id ?? null,
    summary: row.summary ?? null,
    payload: row.payload ?? null,
    occurred_at: row.occurred_at ?? now,
  }
}

export async function recordInventoryOrderActivity(
  container: MedusaContainer | { resolve: (key: string) => any },
  row: InventoryOrderActivityRow
): Promise<{ recorded: boolean; error: string | null }> {
  try {
    const service: any = container.resolve(ORDER_INVENTORY_MODULE)
    await service.createInventoryOrderActivities(buildInventoryOrderActivityRow(row))
    return { recorded: true, error: null }
  } catch (e: any) {
    const message = e?.message ? String(e.message) : String(e)
    try {
      const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
      logger.warn(
        `[inventory-order-activity] ${row.kind} on ${row.inventory_order_id} NOT recorded: ${message}`
      )
    } catch {
      /* no logger: nothing more we can do */
    }
    return { recorded: false, error: message }
  }
}
