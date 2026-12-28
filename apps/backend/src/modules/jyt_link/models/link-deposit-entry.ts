import { model } from "@medusajs/framework/utils"

/**
 * #3062 — one movement on an instance partner's prepaid deposit with JYT.
 *
 * `amount` is signed: money in is positive (`deposit`), money taken for a
 * shipped maker order is negative (`charge`). The balance is the sum; nothing
 * stores it. Money set aside for open orders is NOT an entry: it is the
 * `held_amount` on the open `link_maker_order` rows, so a hold can never be
 * left behind by a lost "release".
 */
const LinkDepositEntry = model.define("link_deposit_entry", {
  id: model.id({ prefix: "lde" }).primaryKey(),
  partner_id: model.text().index(),
  kind: model.enum(["deposit", "charge", "refund", "adjustment"]),
  amount: model.bigNumber(),
  currency_code: model.text().default("inr"),
  /** The maker order a charge (or its refund) is for. */
  maker_order_id: model.text().index().nullable(),
  /**
   * Where the money came from when a machine put it here, e.g.
   * `link_payment:<txnid>` for the maker's share of a buyer payment JYT
   * collected. One payment can never fund the deposit twice: the amount
   * already taken from a source is summed by this column.
   */
  source_ref: model.text().index().nullable(),
  /** Why, in words. Required: a bare amount cannot be audited later. */
  reason: model.text(),
  created_by: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default LinkDepositEntry
