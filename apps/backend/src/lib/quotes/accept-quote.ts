import type { MedusaContainer } from "@medusajs/framework/types"

import { acceptQuoteWorkflow, type AcceptQuoteInput } from "../../workflows/partner-quote/accept-quote"
import { withQuoteLock } from "./locks"

/** Accept a quote, one at a time: two presses make one cart, and a quote being taken back is not accepted half way. */
export const acceptQuote = async (container: MedusaContainer, input: AcceptQuoteInput) =>
  withQuoteLock(container, input.quote_id, async () => (await acceptQuoteWorkflow(container).run({ input })).result as any)
