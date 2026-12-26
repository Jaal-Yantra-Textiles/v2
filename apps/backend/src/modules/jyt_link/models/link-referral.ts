import { model } from "@medusajs/framework/utils"

/**
 * #3062 — a referral code JYT gives out for one dedicated store.
 *
 * A buyer who arrives with `?ref=<code>` is a buyer JYT brought: the store
 * copies `ref` onto the cart, the order keeps it, and the store's server tells
 * JYT when the sale is paid. JYT then marks the payment `jyt_brought` by
 * itself, and commission is kept on it.
 *
 * The code is random and JYT's own, so a made-up `ref` matches nothing. A
 * revoked code stops counting for new sales; sales it already marked stay.
 */
const LinkReferral = model.define("link_referral", {
  id: model.id({ prefix: "lref" }).primaryKey(),
  partner_id: model.text().index(),
  code: model.text().unique(),
  /** What staff called it: the campaign, page or person the link was given to. */
  label: model.text(),
  created_by: model.text().nullable(),
  revoked_at: model.dateTime().nullable(),
  revoked_by: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default LinkReferral
