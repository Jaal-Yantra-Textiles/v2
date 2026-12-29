import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PARTNER_MODULE } from "../../../modules/partner"
import { grantRowsOfProvenEmail, remainingByAccount, verifiedEmailOf, viewOfGrant } from "../../../lib/store-credit/grants"
import { sessionStoreScope } from "../../../lib/social-sign-in/session-scope"
import { partnerIdOfStore } from "../../../lib/social-sign-in/shop-address"
import { round2 } from "../../../lib/store-credit/rules"

/**
 * GET /store/credits   (customer auth required)
 *
 * The signed-in customer's store credit, for the account page: every credit
 * given to them, what is left of each, and where it works. `store_name` is the
 * partner store a partner credit is for; network credit has none and works on
 * JYT's own stores and on partner stores that accept it.
 *
 * `balances` adds up what is still usable (`status: "active"`) per currency
 * and scope. Hand-built response, no query config.
 *
 * `email_verified: false` = this sign-in did not prove an email address (a
 * password sign-in), so the lists are empty whatever credit the address has:
 * ask the customer to sign in with a code sent to their email.
 *
 * 200: { store_credits: [...], balances: [{ currency_code, network, partner_stores }], email_verified }
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  // Credit is found by the address it was given to, and only a sign-in by
  // emailed code proves an address. A password sign-in sees none.
  const provenEmail = await verifiedEmailOf(
    req.scope,
    req.auth_context.auth_identity_id ?? null,
    req.auth_context.actor_id
  )
  // Signed in with Google or Facebook: only what works in this store.
  const scope = sessionStoreScope(req)
  const here = scope ? (await partnerIdOfStore(req.scope, scope.store_id)).partnerId : null
  const rows = (await grantRowsOfProvenEmail(req.scope, provenEmail)).filter(
    (r) => !scope || !r.partner_id || r.partner_id === here
  )
  const remaining = await remainingByAccount(req.scope, rows.map((r) => r.account_id))

  const partnerIds = [...new Set(rows.map((r) => r.partner_id).filter(Boolean))]
  const partners: any[] = partnerIds.length
    ? await (req.scope.resolve(PARTNER_MODULE) as any).listPartners(
        { id: partnerIds },
        { select: ["id", "name", "storefront_domain"] }
      )
    : []
  const partnerById = new Map(partners.map((p) => [p.id, p]))

  const now = new Date()
  const store_credits = rows
    .map((row) => {
      const v = viewOfGrant(row, remaining.get(row.account_id) ?? 0, now)
      const partner = v.partner_id ? partnerById.get(v.partner_id) : null
      const domain = String(partner?.storefront_domain ?? "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "")
      return {
        id: v.id,
        scope: v.scope,
        store_name: partner?.name ?? null,
        store_url: domain ? `https://${domain}` : null,
        currency_code: v.currency_code,
        amount: v.amount,
        remaining: v.status === "active" ? v.remaining : 0,
        status: v.status,
        note: v.note,
        expires_at: v.expires_at,
        created_at: v.created_at,
      }
    })
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))

  const byCurrency = new Map<string, { currency_code: string; network: number; partner_stores: number }>()
  for (const c of store_credits) {
    if (c.status !== "active") continue
    const b = byCurrency.get(c.currency_code) ?? { currency_code: c.currency_code, network: 0, partner_stores: 0 }
    if (c.scope === "network") b.network = round2(b.network + c.remaining)
    else b.partner_stores = round2(b.partner_stores + c.remaining)
    byCurrency.set(c.currency_code, b)
  }

  res.json({ store_credits, balances: [...byCurrency.values()], email_verified: Boolean(provenEmail) })
}
