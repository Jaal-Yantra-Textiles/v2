import { model } from "@medusajs/framework/utils"

/**
 * A customer email about a design, waiting to be sent (founder 2026-12-05:
 * "Sreeni got two emails — batch into a single email if one customer has
 * several designs").
 *
 * The design events (assigned / production started / production completed)
 * QUEUE a row here instead of emailing at once. The flush job groups unsent
 * rows by (customer, kind) after a short quiet period and sends ONE email per
 * group: a single design reads exactly as before; several designs arrive as
 * one email naming them all.
 *
 * Insert-only until sent — two events landing together cannot overwrite each
 * other the way a read-modify-write on customer metadata could.
 */
const DesignNotice = model.define("design_notice", {
  id: model.id({ prefix: "dnotice" }).primaryKey(),
  customer_id: model.text(),
  /** assigned | production_started | production_completed */
  kind: model.text(),
  design_id: model.text(),
  design_name: model.text(),
  design_url: model.text().nullable(),
  design_status: model.text().nullable(),
  payload: model.json().nullable(),
  sent_at: model.dateTime().nullable(),
  /** The id shared by every row that went out in the same email. */
  batch_id: model.text().nullable(),
})

export default DesignNotice
