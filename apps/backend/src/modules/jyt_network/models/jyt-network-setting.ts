import { model } from "@medusajs/framework/utils"

/**
 * #3090 — a DEDICATED store's switches for the JYT network. One row per store.
 *
 * The seller turns each one on or off in their partner portal. JYT follows
 * them: a store that is not reporting JYT-brought sales gets no buyers from
 * JYT (founder, 2026-12-27).
 *
 * Also keeps the store's own record of the last push to JYT, so the 10-minute
 * link job knows whether to push again.
 */
const JytNetworkSetting = model.define("jyt_network_setting", {
  id: model.id({ prefix: "jnet" }).primaryKey(),
  /** Show my products on JYT's pages, linking back to my store. Off until the seller allows it. */
  share_products: model.boolean().default(false),
  /** Report sales that came from JYT links. JYT sends buyers only while this is on. */
  report_sales: model.boolean().default(true),
  /** What JYT last heard about these switches, and when. */
  status_sent_at: model.dateTime().nullable(),
  status_sent_hash: model.text().nullable(),
  /** The last products push: when, its fingerprint, and how many JYT kept. */
  shared_at: model.dateTime().nullable(),
  shared_hash: model.text().nullable(),
  shared_count: model.number().nullable(),
  withdrawn_at: model.dateTime().nullable(),
  /** The last error talking to JYT, shown to the seller; cleared on success. */
  last_error: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default JytNetworkSetting
