import { defineLink } from "@medusajs/framework/utils"
import StoreModule from "@medusajs/medusa/store"
import ProductModule from "@medusajs/medusa/product"

/**
 * Product tags are GLOBAL in core (one row per value, shared by everyone).
 * This link records which tags a store uses, so a partner's tag list is their
 * own rather than the platform's.
 *
 * Unlike the customer-group link, BOTH sides are lists: a tag value exists
 * once, so two stores that use the same word share the tag row and each needs
 * its own link to it.
 */
export default defineLink(
  { linkable: StoreModule.linkable.store, isList: true },
  { linkable: ProductModule.linkable.productTag, isList: true, field: "product_tags" }
)
