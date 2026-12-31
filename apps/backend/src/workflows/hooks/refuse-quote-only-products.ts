import {
  addShippingMethodToCartWorkflow,
  addToCartWorkflow,
  createCartWorkflow,
  updateLineItemInCartWorkflow,
} from "@medusajs/medusa/core-flows"

import { refuseOtherDelivery, refuseQuoteCartEdit } from "../../lib/quotes/quote-cart"
import { refuseQuoteOnlyVariants } from "../../lib/quotes/quote-only-products"

/**
 * #2608: a piece made for one buyer is ordered by accepting its quote, never by
 * adding it to a cart. Every way into a cart (shop, API, assistant tools, made
 * to order) runs one of these two workflows.
 */
const variantsOf = (items: any): string[] => (Array.isArray(items) ? items.map((i: any) => i?.variant_id) : [])

addToCartWorkflow.hooks.validate(async ({ input }: any, { container }: any) => {
  await refuseQuoteCartEdit(container, input?.cart_id)
  await refuseQuoteOnlyVariants(container, variantsOf(input?.items))
})

createCartWorkflow.hooks.validate(async ({ cart }: any, { container }: any) => {
  await refuseQuoteOnlyVariants(container, variantsOf(cart?.items))
})

/** The cart of an accepted quote keeps its pieces and its delivery. Removing a line has no hook: see the route in middlewares.ts. */
updateLineItemInCartWorkflow.hooks.validate(async ({ input }: any, { container }: any) => {
  await refuseQuoteCartEdit(container, input?.cart_id)
})

addShippingMethodToCartWorkflow.hooks.validate(async ({ input }: any, { container }: any) => {
  await refuseOtherDelivery(container, input?.cart_id, input?.options ?? [])
})
