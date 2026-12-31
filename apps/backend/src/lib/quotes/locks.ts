import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

const locked =
  (prefix: string, timeout: number) =>
  <T>(container: MedusaContainer, id: string, run: () => Promise<T>): Promise<T> =>
    (container.resolve(Modules.LOCKING) as any).execute(`${prefix}:${id}`, run, { timeout })

/**
 * Taken in this order, never the other way round: draft, then brief, then quote.
 */
/** A draft quote: saved, filled again, thrown away or sent, one at a time. */
export const withDraftLock = locked("quote-draft", 60)
/** A brief: the buyer saves it, or its quote is filled or sent. */
export const withBriefLock = locked("quote-brief", 60)
/** A brief whose quote may send itself. Taken before the three above. */
export const withAutoQuoteLock = locked("quote-auto", 120)
/** A sent quote: accepted, taken back, or its products retired. */
export const withQuoteLock = locked("partner-quote", 60)
