import { model } from "@medusajs/framework/utils";
import PurchaseBillJob from "./purchase-bill-job";

/**
 * #2753 QC — one decision on a maker's finished work. Every decision is a row,
 * never an overwrite (like `inventory_order_quality_check`): the history is
 * what counts the rework tries.
 *
 * - `passed` — the work is accepted; the balance is payable.
 * - `failed` + `rework` — the maker reworks the same pieces (a rework task),
 *   then the producer checks again. Founder, 2026-12-05: the supplier rule —
 *   two reworks, and a third failure returns the money.
 * - `failed` + `money_back` — that third failure: the job's amount is
 *   credited on the bill and the maker is not paid.
 * - `failed` + `partial_credit` — JYT only: the work is kept, `credit_amount`
 *   comes off the bill and off the maker's payout.
 * - `failed` + `asked_maker` — a sample: the maker is asked whether it is their
 *   mistake. What came of it is on the `fault_*` columns, and as its own row
 *   when it became a rework or money back.
 * - `inspection` (passed or failed) — JYT's paid inspection report. It decides
 *   nothing: the producer reads it and then makes their own check.
 */
const PurchaseBillJobCheck = model.define("inventory_purchase_bill_job_check", {
  id: model.id({ prefix: "pbjqc" }).primaryKey(),
  result: model.enum(["passed", "failed"]),
  outcome: model.enum(["rework", "money_back", "partial_credit", "asked_maker", "inspection"]).nullable(),
  credit_amount: model.bigNumber().nullable(),
  /** JYT's own fee inside `credit_amount`: given back to the producer, not taken from the maker. */
  credit_jyt_amount: model.bigNumber().nullable(),
  /**
   * A sample made in each fabric: the stock items whose pieces were not right.
   * The others were looked at and are fine. NULL = the job as a whole.
   */
  failed_fabrics: model.json().nullable(),
  /** What the producer asked for those pieces: made again, or their price back. */
  failed_remedy: model.enum(["redo", "credit"]).nullable(),
  notes: model.text().nullable(),
  /** Photo urls the checker attached. */
  photos: model.json().nullable(),
  /** Inspection only: `[{ what, asked, found, unit }]`. */
  measurements: model.json().nullable(),
  /**
   * Money back only: the stock written off at the maker's location —
   * `{ removed: [{ inventory_item_id, location_id, quantity }], unrecorded }`
   * (like a supplier check's `stock_moves`), so a reversal puts back exactly that.
   */
  stock_moves: model.json().nullable(),
  /** The producer's quality-check task this decision closed, if any. */
  task_id: model.text().nullable(),
  /** Partner id (the producer) or admin user id. */
  decided_by: model.text().nullable(),
  decided_by_type: model.enum(["partner", "admin"]),
  fault_answer: model.enum(["agreed", "disagreed", "no_answer"]).nullable(),
  fault_answer_note: model.text().nullable(),
  fault_answered_at: model.dateTime().nullable(),
  /** JYT's decision, with its reason: both sides read it. */
  fault_decision: model.enum(["maker", "not_maker"]).nullable(),
  fault_decision_reason: model.text().nullable(),
  fault_decided_by: model.text().nullable(),
  fault_decided_at: model.dateTime().nullable(),
  job: model.belongsTo(() => PurchaseBillJob, { mappedBy: "checks" }),
  metadata: model.json().nullable(),
});

export default PurchaseBillJobCheck;
