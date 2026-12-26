import { model } from "@medusajs/framework/utils"

/**
 * #3062 — an instance partner's standing with JYT for maker orders.
 *
 * `credit_limit` is how far below zero the deposit may go. It starts at 0
 * (pay first) and is raised by JYT staff as the partner builds a paying
 * record. No row = 0; the row is always written with a number.
 */
const LinkAccount = model.define("link_account", {
  id: model.id({ prefix: "lacc" }).primaryKey(),
  partner_id: model.text().unique(),
  credit_limit: model.bigNumber(),
  currency_code: model.text().default("inr"),
  note: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default LinkAccount
