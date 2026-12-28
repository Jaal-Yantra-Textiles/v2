import { model } from "@medusajs/framework/utils"

/**
 * One stock adjustment made through the partner inventory API (#3062 slice 6).
 *
 * Medusa keeps no history of level changes, so "why did this shelf go from 40
 * to 36?" had no answer. Every adjust through `/partners/inventory/...` writes
 * one row here, in the same workflow as the level change, so the two never
 * disagree. Changes made elsewhere (orders, production runs, admin) are not
 * logged here.
 */
const InventoryAdjustment = model
  .define("partner_inventory_adjustment", {
    id: model.id({ prefix: "pinvadj" }).primaryKey(),
    partner_id: model.text(),
    inventory_item_id: model.text(),
    location_id: model.text(),
    /** Signed: +5 adds five, -3 takes three away. */
    delta: model.bigNumber(),
    stocked_before: model.bigNumber().nullable(),
    stocked_after: model.bigNumber().nullable(),
    reason: model.enum(["count", "damaged", "lost", "found", "returned", "received", "used", "other"]),
    note: model.text().nullable(),
    created_by: model.text().nullable(),
  })
  .indexes([
    { on: ["partner_id", "created_at"] },
    { on: ["inventory_item_id", "location_id"] },
  ])

export default InventoryAdjustment
