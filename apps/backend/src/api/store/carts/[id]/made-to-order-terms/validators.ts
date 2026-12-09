import { z } from "zod"

/** #2732 — the buyer's tick. Only `true` means anything; the route says so. */
export const StoreMadeToOrderTermsReq = z.object({
  accepted: z.boolean(),
})
