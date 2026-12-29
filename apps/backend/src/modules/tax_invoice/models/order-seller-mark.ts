import { model } from "@medusajs/framework/utils"

/**
 * Staff have said JYT is the seller of this order, placed on a partner's store.
 *
 * No row = the partner is the seller, which is the default. Only
 * `POST /admin/orders/:id/jyt-seller` writes one; no job, subscriber or import
 * may. It is one of the conditions for a JYT tax invoice on such an order, not
 * the only one (`lib/invoices/jyt-seller.ts`).
 */
const OrderSellerMark = model
  .define("order_seller_mark", {
    id: model.id({ prefix: "oslr" }).primaryKey(),
    order_id: model.text(),
    seller: model.enum(["jyt"]).default("jyt"),
    reason: model.text(),
    marked_by: model.text().nullable(),
  })
  .indexes([{ on: ["order_id"], unique: true, where: "deleted_at IS NULL" }])

export default OrderSellerMark
