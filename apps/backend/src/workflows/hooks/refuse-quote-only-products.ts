import { addToCartWorkflow, createCartWorkflow } from "@medusajs/medusa/core-flows"

import { refuseQuoteOnlyVariants } from "../../lib/quotes/quote-only-products"

/**
 * #2608: a piece made for one buyer is ordered by accepting its quote, never by
 * adding it to a cart. Every way into a cart (shop, API, assistant tools, made
 * to order) runs one of these two workflows.
 */
const variantsOf = (items: any): string[] => (Array.isArray(items) ? items.map((i: any) => i?.variant_id) : [])

addToCartWorkflow.hooks.validate(async ({ input }: any, { container }: any) => {
  await refuseQuoteOnlyVariants(container, variantsOf(input?.items))
})

createCartWorkflow.hooks.validate(async ({ cart }: any, { container }: any) => {
  await refuseQuoteOnlyVariants(container, variantsOf(cart?.items))
})
