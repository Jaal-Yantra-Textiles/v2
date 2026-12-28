/**
 * GET /store/partner-listings?partner_id=… — #3090: the products a DEDICATED
 * store shares with JYT, for JYT's own pages (cicilabel, partner pages).
 *
 * Only live listings: a store that stopped sharing, or went quiet for 3 days,
 * shows nothing. Each `url` goes to the seller's own store, where the sale
 * happens; the store reports a JYT-brought sale back over the link.
 * These are not JYT products and cannot be added to a JYT cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listListings } from "../../../lib/jyt-link-listings"
import { jytSendsBuyersTo } from "../../../lib/jyt-link-network"
import { JYT_LINK_PLACES, type JytLinkPlace, jytReferralCodeFor, withJytRef } from "../../../lib/jyt-storefront-link"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const partnerId = String((req.query as any)?.partner_id ?? "").trim()
  if (!/^[A-Za-z0-9_]{1,64}$/.test(partnerId)) {
    return res.status(400).json({ message: "partner_id is required." })
  }
  // Where on JYT these are shown; names the code, so the seller sees where a sale came from.
  const asked = String((req.query as any)?.place ?? "")
  const place: JytLinkPlace = Object.prototype.hasOwnProperty.call(JYT_LINK_PLACES, asked) ? (asked as JytLinkPlace) : "cicilabel-showcase"
  // No reporting, no buyers: a store that switched sales reporting off (or
  // went quiet) shows nothing on JYT's pages.
  if (!(await jytSendsBuyersTo(req.scope, partnerId))) {
    return res.json({ listings: [], count: 0 })
  }
  const { listings } = await listListings(req.scope, partnerId, { liveOnly: true })
  const code = listings.length ? await jytReferralCodeFor(req.scope, partnerId, place) : null
  res.json({
    listings: listings.map(({ partner_id, product_ref, synced_at, live, url, ...rest }) => ({
      ...rest,
      url: withJytRef(url, code),
    })),
    count: listings.length,
  })
}
