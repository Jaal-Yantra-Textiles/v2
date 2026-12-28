import { model } from "@medusajs/framework/utils"
import PaymentSubmissionItem from "./payment_submission_item"

const PaymentSubmission = model.define("payment_submission", {
  id: model.id().primaryKey(),
  partner_id: model.text(),
  status: model
    .enum(["Draft", "Pending", "Under_Review", "Approved", "Rejected", "Paid"])
    .default("Draft"),
  total_amount: model.bigNumber(),
  currency: model.text().default("inr"),
  submitted_at: model.dateTime().nullable(),
  reviewed_at: model.dateTime().nullable(),
  reviewed_by: model.text().nullable(),
  /**
   * When money actually moved — as distinct from `status: "Paid"`, which
   * approval sets before anything has demonstrably been sent (#1636 Q4).
   *
   * There is deliberately no `payment_type` column beside it: the payout's
   * type is `internal_payment_details.type` on the linked method, and a second
   * copy is a second thing to disagree with.
   */
  paid_at: model.dateTime().nullable(),
  rejection_reason: model.text().nullable(),
  notes: model.text().nullable(),
  documents: model.json().nullable(), // [{ id, url, filename, mimeType }] — partner bills/invoices
  /**
   * #3095 — the HELD part of a run payout (retention). A held payout is a
   * second Draft beside the run's pay-now payout, carrying one `retention`
   * line that names no run and no design — so no run/design claim guard counts
   * it twice; the pay-now line alone claims the pieces. It may not be approved
   * before `held_until`, nor while the run has a quality failure open or in
   * rework. Typed columns, not metadata — they decide when money moves.
   */
  hold_reason: model.enum(["retention"]).nullable(),
  held_until: model.dateTime().nullable(),
  held_for_run_id: model.text().nullable(),
  metadata: model.json().nullable(),
  items: model.hasMany(() => PaymentSubmissionItem, {
    mappedBy: "submission",
  }),
})

export default PaymentSubmission
