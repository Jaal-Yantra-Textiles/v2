/**
 * Partner tools whose effect leaves the partner's own JYT account: a courier is
 * booked, a buyer or another maker is messaged, money moves, or the public shop
 * changes. Reviewed by hand, because the registry row does not say it.
 *
 * Two things read this: the `openWorldHint` in `tools/list`, and the recipe
 * spec, which makes every recipe step that writes with one of these ask for the
 * partner's yes even when the tool itself is not marked `sensitive`.
 */
export const PARTNER_OPEN_WORLD_TOOLS: ReadonlySet<string> = new Set([
  // Couriers
  "list_order_courier_rates",
  "get_inventory_order_shiprocket_rates",
  "get_inventory_order_fulfillment_rates",
  "check_quote_readiness",
  "book_order_label",
  "attach_order_awb",
  "book_order_pickup",
  "create_order_fulfillment",
  "create_fulfillment_shipment",
  "mark_fulfillment_delivered",
  "cancel_fulfillment",
  "create_inventory_order_shipment",
  "book_seller_shipment_label",
  "cancel_seller_shipment_label",
  // Messages to makers, sellers and designers
  "create_estimate_request",
  "amend_estimate_request",
  "accept_estimate",
  "withdraw_estimate_acceptance",
  "set_jyt_material_maker",
  "send_material_to_maker",
  "send_pieces_to_next_stage",
  "confirm_pieces_received",
  "swap_job_maker",
  "submit_design_inquiry",
  "accept_seller_shipment",
  "decline_seller_shipment",
  "order_stock_from_maker",
  "cancel_maker_stock_order",
  "production_send_estimate_request",
  "production_accept_estimate",
  "production_withdraw_acceptance",
  // Messages to buyers, and money
  "mint_quote",
  "revoke_quote",
  "request_order_balance",
  "cancel_order",
  "transfer_order",
  "confirm_order_edit",
  "capture_payment",
  "refund_payment",
  "mark_payment_collection_paid",
  "give_store_credit",
  "void_store_credit",
  "send_test_email_template",
  "buy_materials",
  "production_pay_bill",
  "submit_inventory_order_payment",
  // The public shop
  "publish_storefront_shell",
  "create_storefront_page",
  "update_storefront_page",
  "add_storefront_page_blocks",
  "update_storefront_page_block",
  "delete_storefront_page_block",
  "seed_storefront_pages",
  "update_storefront_website",
  "update_storefront_analytics",
  "update_storefront_domain",
  "verify_storefront_domain",
  "provision_storefront",
  "redeploy_storefront",
  "add_store_product",
  "update_store_product",
  "bulk_update_products",
  "delete_store_product",
])
