import { model } from "@medusajs/framework/utils";

/**
 * What one real courier booking of a maker's finished pieces cost, billed to
 * the producer at that cost (founder 2026-12-31). One row per booking, so a
 * second press, a retry or a repeated webhook can never bill it twice.
 */
const PurchaseBillCourier = model
  .define("inventory_purchase_bill_courier", {
    id: model.id({ prefix: "pbcour" }).primaryKey(),
    bill_id: model.text(),
    purchase_bill_job_id: model.text(),
    goods_transfer_id: model.text(),
    /** `inventory_shipment.id`: the booking. */
    shipment_id: model.text(),
    /** What the courier charged JYT. */
    actual_paise: model.number(),
    /** What it put on the bill: whole rupees, rounded down. 0 once cancelled. */
    billed_rupees: model.number(),
    notes: model.text().nullable(),
    created_by: model.text().nullable(),
  })
  .indexes([
    { on: ["shipment_id"], name: "uniq_purchase_bill_courier_shipment", unique: true, where: "deleted_at IS NULL" },
    { on: ["bill_id"], name: "IDX_purchase_bill_courier_bill", where: "deleted_at IS NULL" },
  ]);

export default PurchaseBillCourier;
