import { model } from "@medusajs/framework/utils";
import PurchaseBill from "./purchase-bill";
import PurchaseBillJobCheck from "./purchase-bill-job-check";

/**
 * #2753 S2e — a maker's job on a producer's bill.
 *
 * The producer accepts a maker's firm estimate; the job is billed on the same
 * purchase bill (same PayU link, same deposit / balance arithmetic, same
 * credits and refunds) as material purchases. Nothing reaches the maker until
 * PayU confirms money on the bill — then the job's runs are made and the maker
 * is told (`status: sent`).
 *
 * The estimate is the price: `amount` is the estimate's total as the maker sent
 * it, frozen at acceptance. The ids point into other modules as plain text
 * (like an order's `supplier_partner_id`).
 *
 * `awaiting_payment` → `sent` (runs made) · `cancelled` (withdrawn before
 * payment, or the maker declined — then the amount is credited on the bill).
 *
 * #2753 QC — when the maker finishes, the PRODUCER checks the work through a
 * "Maker job quality check" task (founder, 2026-12-05). Until it is done the
 * balance is not asked for and the maker's payout cannot be approved.
 */
const PurchaseBillJob = model.define("inventory_purchase_bill_job", {
  id: model.id({ prefix: "pbjob" }).primaryKey(),
  design_id: model.text(),
  design_inquiry_id: model.text(),
  design_inquiry_response_id: model.text(),
  maker_partner_id: model.text(),
  quantity: model.number(),
  amount: model.bigNumber(),
  status: model.enum(["awaiting_payment", "sent", "cancelled"]).default("awaiting_payment"),
  /** The MAKER's run, once made. */
  production_run_id: model.text().nullable(),
  /** The producer's quality-check task, made when the maker's run completes. */
  quality_check_task_id: model.text().nullable(),
  /** When the producer finished that task — the balance becomes payable. */
  quality_checked_at: model.dateTime().nullable(),
  /** The maker's open rework task after a failed check (cleared when they finish it). */
  rework_task_id: model.text().nullable(),
  /**
   * Founder 2026-12-31 — a SAMPLE failed the producer's check and the maker is
   * asked whether it is their mistake: the check row the question is about.
   * Cleared when it is settled. The check task stays open meanwhile, so no
   * balance is asked for and no payout goes out. One UPDATE on these three
   * columns decides every race (reply, two days, JYT, the producer's pass).
   */
  fault_check_id: model.text().nullable(),
  /** When the maker was really told: their two days count from here. Null = not told, staff see it. */
  fault_told_at: model.dateTime().nullable(),
  /** The maker disagreed, or two days passed: JYT decides now. */
  fault_with_jyt_at: model.dateTime().nullable(),
  /**
   * #2791 — JYT's share of the maker's pay, basis points (1500 = 15%), frozen
   * when the producer accepts. Null on jobs accepted before #2791: no share.
   */
  commission_bps: model.number().nullable(),
  /**
   * A SAMPLE priced by lib/sample-price.ts, frozen at acceptance; null on every
   * other job. `amount` is what the producer pays for all of it. The maker gets
   * `maker_amount`: their price, their 10% and the pattern. The rest is JYT's
   * fee and its GST.
   */
  maker_amount: model.bigNumber().nullable(),
  maker_extra_amount: model.bigNumber().nullable(),
  pattern_amount: model.bigNumber().nullable(),
  jyt_fee_amount: model.bigNumber().nullable(),
  jyt_fee_gst_amount: model.bigNumber().nullable(),
  /** The job ended after the maker had started: the pattern is made, so it stays paid. */
  pattern_kept_at: model.dateTime().nullable(),
  /**
   * Founder 2026-12-28 — this job remakes pieces lost in transit on an earlier
   * job (`transit_loss.id`). Its bill is waived: JYT pays, the maker is paid
   * as normal. `amount` is the price of the lost pieces only.
   */
  replaces_transit_loss_id: model.text().nullable(),
  /**
   * The steps the producer picked for the maker, task template ids in order
   * (JYT's or the producer's own). NULL = JYT's defaults for the technique.
   * Read when the job starts and the maker's run gets its tasks.
   */
  task_template_ids: model.json().nullable(),
  /**
   * Who pays the courier of the finished pieces, as shown to the producer when
   * they accepted. NULL = agreed before that, or not shown: never billed.
   */
  courier_payer: model.enum(["producer"]).nullable(),
  /** The estimate they saw. Null with a payer = they were told it is not known yet. */
  courier_estimate_paise: model.number().nullable(),
  /**
   * JYT's paid inspection (founder 2026-12-31, lib/inspection-fee.ts), frozen
   * at acceptance. The place is where the maker sends the pieces, and is what
   * says the job has one. Its money is on the bill but never in `amount`, so
   * the maker's pay and what a failed job returns are not worked out from it.
   */
  inspection_location_id: model.text().nullable(),
  /** Makers' price and fabric before GST; null on a sample. */
  inspection_order_value: model.bigNumber().nullable(),
  /** Null = no single share gives the fee: a sample, the least fee, or an order in both parts. */
  inspection_bps: model.number().nullable(),
  inspection_fee_amount: model.bigNumber().nullable(),
  inspection_gst_amount: model.bigNumber().nullable(),
  /** Whole rupees, as billed. */
  inspection_amount: model.bigNumber().nullable(),
  /** The maker finished (or reworked) and JYT's report is not in. */
  inspection_waiting_since: model.dateTime().nullable(),
  /** The first report. From then on the fee is earned. */
  inspected_at: model.dateTime().nullable(),
  /**
   * A sample made in each fabric, as agreed: `[{ inventory_item_id, name,
   * pieces, fabric_extra }]` (lib/fabric-pieces.ts). NULL on every other job.
   */
  fabric_pieces: model.json().nullable(),
  /** The maker's own fabric, inside `amount` (and `maker_amount`), as agreed: OwnFabricOnJob in lib/own-fabric. */
  own_fabric: model.json().nullable(),
  /** Every check decision on this job, newest last. */
  checks: model.hasMany(() => PurchaseBillJobCheck, { mappedBy: "job" }),
  bill: model.belongsTo(() => PurchaseBill, { mappedBy: "jobs" }),
  metadata: model.json().nullable(),
});

export default PurchaseBillJob;
