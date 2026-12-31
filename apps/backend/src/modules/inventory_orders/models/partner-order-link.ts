import { model } from "@medusajs/framework/utils"

/**
 * The private link in the email a partner gets when an inventory order is sent
 * to them (founder, 2026-12-31). It opens that ONE order with no sign-in.
 *
 * - The raw token lives only in the email. Here: its sha256.
 * - One live link per order and partner (unique index). That row is also the
 *   claim that the email went once: the node that sends it creates the row
 *   first, and a second run finds it and sends nothing.
 * - Dead after `expires_at`, or once `revoked_at` is set.
 */
const PartnerOrderLink = model.define("inventory_order_partner_link", {
    id: model.id({ prefix: "iolink" }).primaryKey(),
    inventory_order_id: model.text(),
    partner_id: model.text(),
    token_hash: model.text().unique(),
    /** The order number the email carries in its subject; a reply is matched on it. */
    order_ref: model.text(),
    expires_at: model.dateTime(),
    revoked_at: model.dateTime().nullable(),
    /** The addresses the email went to. */
    emailed_to: model.json().nullable(),
    emailed_at: model.dateTime().nullable(),
  }).indexes([
  { on: ["inventory_order_id", "partner_id"], unique: true, where: "revoked_at IS NULL AND deleted_at IS NULL", name: "uniq_inventory_order_partner_link_live" },
  { on: ["order_ref"], name: "IDX_inventory_order_partner_link_ref" },
])

export default PartnerOrderLink
