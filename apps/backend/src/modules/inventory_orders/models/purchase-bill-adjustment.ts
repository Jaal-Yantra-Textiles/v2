import { model } from "@medusajs/framework/utils";
import PurchaseBill from "./purchase-bill";

/**
 * #2732 S1c-b — money on a producer's bill that is not a payment.
 *
 * - `credit` lowers what the producer owes on the bill: our quality check gave
 *   a partial credit, a replacement supplier was cheaper, or a purchase failed
 *   and we gave up replacing it (the whole purchase comes off).
 * - `refund` is money we actually sent back to the producer, recorded by an
 *   admin after sending it (we never move money from here).
 *
 * What we owe back is derived, never stored: paid − refunded − (total − credits)
 * (`billRefundDue`). A row is never edited; a changed decision cancels the old
 * credit (`status: cancelled`) and books a new one.
 */
const PurchaseBillAdjustment = model.define("inventory_purchase_bill_adjustment", {
  id: model.id({ prefix: "pbadj" }).primaryKey(),
  kind: model.enum(["credit", "refund"]),
  reason: model.enum([
    "partial_credit",
    "replacement_cheaper",
    "replacements_exhausted",
    "returned_to_producer",
    "refund",
    // #2753 S2e — the maker turned down a paid job; its amount comes off.
    "maker_declined",
    // #2990 — the maker counted in less JYT material than was billed.
    "material_short",
    // #2990 — a paid JYT material line was withdrawn before the fabric was cut.
    "material_withdrawn",
    // #2990 — JYT's quality check failed fabric after the maker's count.
    "material_quality",
    // #3125 hardening — JYT cancelled the maker's run: the unmade share comes off.
    "run_cancelled",
    // Founder 2026-12-28 — pieces lost in transit on an earlier job, credited
    // toward this production at JYT's cost (`transit_loss_id`).
    "transit_loss_credit",
    // Founder 2026-12-29 — an unpaid purchase was cancelled: it comes off the bill.
    "purchase_cancelled",
  ]),
  amount: model.bigNumber(),
  status: model.enum(["active", "cancelled"]).default("active"),
  /** The purchase a credit is for. Null on a refund (refunds are bill-wide). */
  inventory_order_id: model.text().nullable(),
  /** Refunds only: how the money went back (payu_refund, bank_transfer, upi, other). */
  method: model.text().nullable(),
  /** Refunds only: the PayU refund id, bank UTR, etc. */
  reference: model.text().nullable(),
  /** #2753 S2e — the job a `maker_declined` credit is for. */
  purchase_bill_job_id: model.text().nullable(),
  /** #2990 — the JYT material line a `material_*` credit is for. */
  purchase_bill_material_id: model.text().nullable(),
  /** The `transit_loss` a `transit_loss_credit` draws on (fullfilled_orders module). */
  transit_loss_id: model.text().nullable(),
  notes: model.text().nullable(),
  created_by: model.text().nullable(),
  bill: model.belongsTo(() => PurchaseBill, { mappedBy: "adjustments" }),
  metadata: model.json().nullable(),
});

export default PurchaseBillAdjustment;
