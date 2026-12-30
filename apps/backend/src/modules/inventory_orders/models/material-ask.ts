import { model } from "@medusajs/framework/utils";

/**
 * A producer asking JYT for fabric that is not on its shelf, or has no price
 * yet, and what JYT answered.
 *
 * It holds no stock and bills nothing: when JYT has the fabric ready, the
 * producer takes it like any other (`purchase-bill-material`).
 */
const MaterialAsk = model
  .define("inventory_material_ask", {
    id: model.id({ prefix: "mask" }).primaryKey(),
    partner_id: model.text(),
    design_id: model.text().nullable(),
    /** The JYT material asked about; empty when the producer described one. */
    inventory_item_id: model.text().nullable(),
    /** The fabric in words, as asked. */
    fabric: model.text(),
    quantity: model.bigNumber(),
    unit: model.text().default("Meter"),
    needed_by: model.dateTime().nullable(),
    note: model.text().nullable(),
    status: model.enum(["open", "answered", "closed"]).default("open"),
    answer: model.text().nullable(),
    answered_at: model.dateTime().nullable(),
    answered_by: model.text().nullable(),
    closed_at: model.dateTime().nullable(),
    closed_by: model.enum(["partner", "staff"]).nullable(),
  })
  .indexes([
    { on: ["partner_id"], name: "IDX_inventory_material_ask_partner", where: "deleted_at IS NULL" },
    { on: ["status"], name: "IDX_inventory_material_ask_status", where: "deleted_at IS NULL" },
  ]);

export default MaterialAsk;
