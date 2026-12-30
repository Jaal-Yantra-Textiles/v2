import { AsyncLocalStorage } from "node:async_hooks"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules, ProductStatus } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { quoteUnusableReason } from "../../modules/partner-quote/lib/token"
import { withQuoteLock } from "./locks"

/**
 * #2608: products that were made for one buyer, on a quote from their brief.
 *
 * 🔑 The marker is our own record: a sent quote with a `brief_id` holds the
 * product on its lines. Only the mint writes that, so no request body, partner
 * or product edit can set or clear it.
 */
const linesOf = async (container: MedusaContainer, filter: Record<string, unknown>): Promise<any[]> => {
  const service: any = container.resolve(PARTNER_QUOTE_MODULE, { allowUnregistered: true })
  if (!service) return []
  return service.listPartnerQuoteLines({ ...filter, quote: { brief_id: { $ne: null } } }, { take: null, relations: ["quote"] })
}

export const quoteOnlyProductIds = async (container: MedusaContainer, productIds: string[]): Promise<Set<string>> =>
  new Set(productIds.length ? (await linesOf(container, { product_id: productIds })).map((l) => l.product_id) : [])

const accepting = new AsyncLocalStorage<true>()
/** Quote acceptance builds its cart inside this. Nothing a request sends can turn it on. */
export const whileAcceptingAQuote = <T>(run: () => Promise<T>): Promise<T> => accepting.run(true, run)

export const isAcceptingAQuote = (): boolean => !!accepting.getStore()

/** Refuse to put such a piece in a cart, except by accepting its quote: that is where the deposit terms are. */
export const refuseQuoteOnlyVariants = async (container: MedusaContainer, variantIds: Array<string | null | undefined>) => {
  if (isAcceptingAQuote()) return
  const ids = [...new Set(variantIds.filter((v): v is string => typeof v === "string" && !!v))]
  if (!ids.length || !(await linesOf(container, { variant_id: ids })).length) return
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This piece was made for one quote. Open that quote to order it.")
}

/**
 * Take the products of a quote that is over (replaced, taken back or expired)
 * back to draft, which no cart accepts. An accepted quote keeps them: its buyer
 * may be paying. Safe to run twice, and in the same lock as an acceptance.
 */
export const retireQuoteProducts = async (container: MedusaContainer, quoteId: string, now = new Date()): Promise<string[]> =>
  withQuoteLock(container, quoteId, async () => {
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const [quote] = await service.listPartnerQuotes({ id: quoteId }, { take: 1, relations: ["lines"] })
    const over = (q: any) => !q.accepted_at && !q.accepted_cart_id && !!quoteUnusableReason(q, now)
    if (!quote?.brief_id || quote.status === "draft" || !over(quote)) return []
    const ids = [...new Set<string>(quote.lines.map((l: any) => l.product_id).filter(Boolean))]
    // A new price for the same pieces is a new quote on the same products.
    const wanted = new Set((await linesOf(container, { product_id: ids })).filter((l) => !over(l.quote)).map((l) => l.product_id))
    const products = await (container.resolve(Modules.PRODUCT) as any).listProducts(
      { id: ids.filter((id) => !wanted.has(id)), status: ProductStatus.PUBLISHED },
      { select: ["id"], take: null }
    )
    const retire = products.map((p: any) => p.id)
    if (retire.length) {
      await updateProductsWorkflow(container).run({ input: { selector: { id: retire }, update: { status: ProductStatus.DRAFT } } })
    }
    return retire
  })

/** Put the products of a quote back on offer, before a new quote is made for the same pieces. */
export const reviveQuoteProducts = async (container: MedusaContainer, quote: { lines?: any[] }) => {
  const ids = [...new Set((quote.lines ?? []).map((l) => l.product_id).filter(Boolean))]
  if (ids.length) await updateProductsWorkflow(container).run({ input: { selector: { id: ids }, update: { status: ProductStatus.PUBLISHED } } })
}

/** Every quote of these briefs, or of all of them. Never throws: the hourly job tries again. */
export const retireOldQuoteProducts = async (container: MedusaContainer, briefId?: string | null, now = new Date()): Promise<number> => {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  let retired = 0
  try {
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const rows: any[] = await service.listPartnerQuotes(
      {
        brief_id: briefId ?? { $ne: null },
        accepted_at: null,
        $or: [{ status: ["revoked", "superseded"] }, { status: "active", expires_at: { $lte: now } }],
      },
      { take: null, relations: ["lines"] }
    )
    const ids = rows.flatMap((q) => q.lines.map((l: any) => l.product_id)).filter(Boolean)
    if (!ids.length) return 0
    const live = new Set(
      (await (container.resolve(Modules.PRODUCT) as any).listProducts({ id: ids, status: ProductStatus.PUBLISHED }, { select: ["id"], take: null })).map((p: any) => p.id)
    )
    for (const q of rows.filter((r) => r.lines.some((l: any) => live.has(l.product_id)))) {
      retired += (await retireQuoteProducts(container, q.id, now)).length
    }
  } catch (e: any) {
    logger.error(`[brief-quote] could not take old products off sale: ${e?.message ?? e}`)
  }
  return retired
}
