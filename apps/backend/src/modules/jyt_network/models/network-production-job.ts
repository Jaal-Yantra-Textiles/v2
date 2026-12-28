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
  /**
   * Every buyer order already told "in production" for this job. A job re-tied
   * to another order tells the new buyer; each order hears it once.
   */
  buyer_told_order_ids: model.array().nullable(),
  /**
   * Outbox: the events a state move owes, written in the same update as the
   * move and cleared only after the bus took them. An emit that fails is
   * delivered by the next sync, and only once.
   */
  pending_events: model.json().nullable(),
  /**
   * Answers in a row that did not show this job (absent from a complete list,
   * or its request missing). One miss is unknown, not gone: the job is marked
   * gone only after GONE_AFTER_MISSES misses. Reset by any answer that shows it.
   */
  missing_count: model.number().default(0),
  /** The state the job was in when it was marked gone: a job that comes back is judged from here. */
  state_before_gone: model.text().nullable(),
  synced_at: model.dateTime().nullable(),
  last_error: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default NetworkProductionJob
