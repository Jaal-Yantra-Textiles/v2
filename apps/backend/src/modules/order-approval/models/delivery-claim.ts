import { model } from "@medusajs/framework/utils"

/**
 * #2732 — a buyer reports a problem with a delivered order, with photos,
 * within 7 days of delivery (founder 2026-12-03).
 *
 * Only two things can be claimed: damage in transit, or a piece that does not
 * match the photos the buyer approved. Change of mind is not claimable on a
 * made-to-order piece (made-to-order-terms.ts).
 *
 * Named `delivery_claim`, not `claim`: Medusa's own order claims are an admin
 * order-change flow (replacement items, refunds) and must not be confused with
 * a buyer's report. A report records and alerts us; any refund or replacement
 * stays a person's decision (refunds are manual, founder 2026-12-04).
 */
const DeliveryClaim = model.define("delivery_claim", {
  id: model.id({ prefix: "dclaim" }).primaryKey(),
  order_id: model.text().index(),
  kind: model.enum(["transit_damage", "not_as_approved"]),
  description: model.text(),
  // [{ url, filename? }] uploaded by the buyer.
  photos: model.json().nullable(),
  // The email the buyer typed; it must match the order's email.
  contact_email: model.text().nullable(),
  status: model.enum(["open", "accepted", "declined"]).default("open"),
  // When the order was delivered, as the window was measured from.
  delivered_at: model.dateTime().nullable(),
  resolution_note: model.text().nullable(),
  resolved_at: model.dateTime().nullable(),
  resolved_by: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default DeliveryClaim
