import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOnly } from "../lib/instance-profile"
import { retireOldQuoteProducts } from "../lib/quotes/quote-only-products"

/** Hourly: products made for a quote that ran out, or was replaced or taken back, stop being orderable (#2608). */
async function retireBriefQuoteProducts(container: MedusaContainer) {
  const n = await retireOldQuoteProducts(container)
  if (n) (container.resolve(ContainerRegistrationKeys.LOGGER) as any).info(`[brief-quote] ${n} product(s) of old quotes taken off sale`)
}

export default networkOnly(retireBriefQuoteProducts)

export const config = { name: "retire-brief-quote-products", schedule: "37 * * * *" }
