import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { giveStoreCredit, listGrantViews, normaliseEmail } from "../../../lib/store-credit/grants"
import { GIVE_NEEDS_CONFIRM, type PartnerGiveStoreCreditBody } from "../../../lib/store-credit/validators"
import { getPartnerFromAuthContext } from "../helpers"

const partnerOf = async (req: AuthenticatedMedusaRequest) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return partner
}

/**
 * GET /partners/store-credits?customer_email=&limit=&offset=
 *
 * The store credit THIS partner gave for their own store, newest first, with
 * what is left of each. JYT's network credit is not listed here: it is not the
 * partner's money.
 *
 * 200: { store_credits, count, limit, offset }
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  const q = (req.query || {}) as Record<string, unknown>
  const filters: Record<string, any> = { scope: "partner", partner_id: partner.id }
  if (q.customer_email) filters.customer_email = normaliseEmail(q.customer_email)
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 50))
  const offset = Math.max(0, Number(q.offset) || 0)
  const { grants, count } = await listGrantViews(req.scope, filters, { take: limit, skip: offset })
  // The plugin account is internal plumbing; a partner has no use for it.
  res.json({ store_credits: grants.map(({ account_id, ...g }) => g), count, limit, offset })
}

/**
 * POST /partners/store-credits   { email, amount, note?, expires_at?, notify_customer?, preview?, confirm? }
 *
 * Give a customer credit to spend in this partner's own store. It works
 * nowhere else, and the partner pays for it: when it is spent it comes off
 * what they earn on that order. The scope and who pays are fixed here; nothing
 * in the body can change them.
 */
export const POST = async (req: AuthenticatedMedusaRequest<PartnerGiveStoreCreditBody>, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  const body = req.validatedBody
  if (!body.preview && !body.confirm) throw new MedusaError(MedusaError.Types.INVALID_DATA, GIVE_NEEDS_CONFIRM)

  const result = await giveStoreCredit(req.scope, {
    email: body.email,
    amount: body.amount,
    scope: "partner",
    partner_id: partner.id,
    note: body.note ?? null,
    expires_at: body.expires_at ?? null,
    notify_customer: body.notify_customer !== false,
    preview: Boolean(body.preview),
    created_by: req.auth_context?.actor_id ?? null,
    created_by_type: "partner",
  })
  if (!result.preview) {
    const { account_id, ...grant } = result.grant
    return res.status(201).json({ ...result, grant })
  }
  res.json(result)
}
