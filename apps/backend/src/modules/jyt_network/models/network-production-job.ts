import { model } from "@medusajs/framework/utils"

/**
 * #3062 slice 4 — the dedicated store's own record of one production job it
 * runs on JYT over the link: what it last saw (`state`), and the buyer order
 * the pieces are for, if any. JYT holds the real job; this row is the store's
 * mirror, written by the forwarding routes and the 10-minute sync.
 *
 * `reference_id` is the id the store sent JYT with the estimate request (the
 * same key JYT's `link_production_job` holds), so the two always line up.
 */
const NetworkProductionJob = model.define("network_production_job", {
  id: model.id({ prefix: "jnpj" }).primaryKey(),
  reference_id: model.text().unique(),
  design_id: model.text().nullable(),
  request_id: model.text().nullable(),
  /** Where the job stood when the store last looked (see `productionJobState`). */
  state: model.text().nullable(),
  state_changed_at: model.dateTime().nullable(),
  job_id: model.text().nullable(),
  bill_id: model.text().nullable(),
  maker_run_id: model.text().nullable(),
  maker_name: model.text().nullable(),
  /** The buyer order on this store the pieces are for (optional). */
  order_id: model.text().index().nullable(),
  /** The buyer was told "in production" (claimed before sending, so once). */
  buyer_told_in_production_at: model.dateTime().nullable(),
  synced_at: model.dateTime().nullable(),
  last_error: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default NetworkProductionJob
