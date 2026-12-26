import { defineLink } from "@medusajs/framework/utils"
import StoreModule from "@medusajs/medusa/store"
import ProductModule from "@medusajs/medusa/product"

/**
 * Product tags are GLOBAL in core (one row per value, shared by everyone).
 * This link records which tags a store uses, so a partner's tag list is their
 * own rather than the platform's. Same shape as the customer-group link.
 */
export default defineLink(
  StoreModule.linkable.store,
  { linkable: ProductModule.linkable.productTag, isList: true, field: "product_tags" }
)
