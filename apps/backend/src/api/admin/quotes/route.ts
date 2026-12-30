import { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { mintQuoteForPartner } from "../../../lib/quotes/mint-for-partner"
import { PARTNER_QUOTE_MODULE } from "../../../modules/partner-quote"
import { buildQuoteListQuery } from "../../../modules/partner-quote/lib/list-query"
import { withEffectiveStatus } from "../../../modules/partner-quote/lib/token"

/**
 * Admin quotes (#1389 S5).
 *
 * The same capability the partner has, reached differently: an admin has no
 * partner of their own, so `partner_id` is required to MINT and optional to
 * LIST. That is the whole difference between the two surfaces.
 *
 * 🔑 Minting goes through `mintQuoteWorkflow` — the same workflow the partner
 * route uses. A second inline implementation would drift from the one that
 * freezes prices, creates the customer group, asserts the price-list rule from
 * a re-read and deletes the list if that assertion fails. That assertion is the
 * only thing standing between a quote and a platform-wide price cut.
 */

/**
 * List across partners, or scoped to one.
 *
 * 🔑 `count` is the number of MATCHING rows, not the length of this page.
 * It used to be `quotes.length` over an unpaginated read, which made the
 * admin table's pager a client-side illusion over the whole table and its
 * count meaningless. Paging, search and sort semantics are shared with
 * `/partners/quotes` via `buildQuoteListQuery` so the two surfaces cannot
 * drift.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const service: any = req.scope.resolve(PARTNER_QUOTE_MODULE)

  // 🔑 ONE `now` for the filter and the stamp (#1510), so a row cannot be
  // selected as active and then labelled expired in the same response.
  const now = new Date()
  const { filters, config } = buildQuoteListQuery(req.query as any, {}, now)

  const [quotes, count] = await service.listAndCountPartnerQuotes(
    filters,
    config
  )

  res.json({
    quotes: (quotes ?? []).map((q: any) => withEffectiveStatus(q, now)),
    count,
    limit: config.take,
    offset: config.skip,
  })
}

/** Mint and email a quote on a partner's behalf. */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.status(201).json(await mintQuoteForPartner(req.scope, req.validatedBody, { actor_id: req.auth_context?.actor_id ?? null }))
}
