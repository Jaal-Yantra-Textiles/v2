import { model } from "@medusajs/framework/utils"

/**
 * Pieces a courier lost between a maker and where they were sent (founder,
 * 2026-12-28).
 *
 * A run's goods went out on a courier transfer and fewer were counted in than
 * were shipped. The maker is paid for what they handed over; the missing
 * pieces are this record. "Claiming through the courier if the insurance is
 * turned on is a good idea and JYT could absorb the lost cost too if insurance
 * is not present."
 *
 *  - insured booking   → `claim_open`: staff file a claim with the courier,
 *                        then mark it `claimed` (money recovered) or
 *                        `claim_rejected` (JYT absorbs it).
 *  - uninsured booking → `absorbed_by_jyt` straight away.
 *
 * `absorbed_by_jyt_amount` is JYT's own loss, the same typed shape as
 * `freight_absorbed_by_jyt` on JYT material lines. Neither the maker nor the
 * producer is charged for it.
 *
 * One record per transfer (unique index): a transfer is received once, and a
 * retried receipt must not open a second claim.
 */
const TransitLoss = model
  .define("transit_loss", {
    id: model.id({ prefix: "tloss" }).primaryKey(),
    goods_transfer_id: model.text(),
    production_run_id: model.text().nullable(),
    /** The maker who handed the pieces over (the run's partner). */
    partner_id: model.text().nullable(),
    shipment_id: model.text().nullable(),
    carrier: model.text().nullable(),
    awb: model.text().nullable(),
    insured: model.boolean().default(false),
    shipped_quantity: model.float(),
    received_quantity: model.float(),
    pieces_lost: model.float(),
    /** Per-piece value of the run (the maker's agreed rate). */
    unit_value: model.bigNumber(),
    /** pieces_lost × unit_value. */
    amount: model.bigNumber(),
    currency_code: model.text().default("inr"),
    status: model
      .enum(["claim_open", "claimed", "claim_rejected", "absorbed_by_jyt"])
      .default("claim_open"),
    /** Money the courier paid on the claim. */
    recovered_amount: model.bigNumber().nullable(),
    /** What JYT carries: the whole amount uninsured/rejected, the gap after a part-paid claim. */
    absorbed_by_jyt_amount: model.bigNumber().nullable(),
    resolved_at: model.dateTime().nullable(),
    resolved_by: model.text().nullable(),
    resolution_note: model.text().nullable(),
    metadata: model.json().nullable(),
  })
  .indexes([
    { name: "IDX_transit_loss_goods_transfer_id_unique", on: ["goods_transfer_id"], unique: true, where: "deleted_at IS NULL" },
    { name: "IDX_transit_loss_production_run_id", on: ["production_run_id"], where: "deleted_at IS NULL" },
    { name: "IDX_transit_loss_status", on: ["status"], where: "deleted_at IS NULL" },
  ])

export default TransitLoss
