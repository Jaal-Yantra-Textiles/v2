import { model } from "@medusajs/framework/utils"

/**
 * What JYT knows about a partner's dedicated server from the signed link:
 * what the server said about itself, and how its last real calls went. One
 * row per partner; the partner is always the registry entry that signed.
 */
const LinkServer = model.define("link_server", {
  id: model.id({ prefix: "lsrv" }).primaryKey(),
  partner_id: model.text().unique(),
  /** The build it runs, as it said. Null = it does not know (an image that was not told). */
  commit: model.text().nullable(),
  built_at: model.dateTime().nullable(),
  /** What the server can do over the link (`LINK_SERVER_VERSION` in its code). */
  link_version: model.number().nullable(),
  /** How each part of its 10-minute link job last went: { production: "ok" | "failed", … }. */
  sync: model.json().nullable(),
  /** How many of its products are marked as made by a JYT maker. */
  maker_products: model.number().nullable(),
  reported_at: model.dateTime().nullable(),
  /** The last real call per area, written by JYT itself: { couriers: { ok, at }, … }. */
  last_calls: model.json().nullable(),
  /** How its last nightly update ended (`dedicated-server-update.ts`). */
  last_update: model.json().nullable(),
})

export default LinkServer
