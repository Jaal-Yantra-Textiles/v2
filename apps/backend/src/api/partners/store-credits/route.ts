import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  StoreCreditRateLimitError,
  giveStoreCredit,
  listGrantViews,
  normaliseEmail,
  partnerViewOfGive,
  partnerViewOfGrant,
} from "../../../lib/store-credit/grants"
import { GIVE_NEEDS_CONFIRM, type PartnerGiveStoreCreditBody } from "../../../lib/store-credit/validators"
import { getPartnerFromAuthContext } from "../helpers"
import { personOrPartner } from "../../../lib/partner-actor"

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
  // No plugin account and no platform customer id: a partner knows the address they typed, nothing more.
  res.json({ store_credits: grants.map(partnerViewOfGrant), count, limit, offset })
}

/**
 * POST /partners/store-credits   { email, amount, note?, expires_at?, notify_customer?, preview?, confirm?, idempotency_key? }
 *
 * Give a customer credit to spend in this partner's own store. It works
 * nowhere else, and the partner pays for it: when it is spent it comes off
 * what they earn on that order. The scope and who pays are fixed here; nothing
 * in the body can change them.
 *
 * The answer says nothing about the address beyond what the partner typed
 * (`customer: { email }`): not whether it is a platform customer, not whether
 * it has a login. At most `PARTNER_GIVES_PER_DAY` real gives in 24 hours
 * (429 after that); previews are free.
 */
export const POST = async (req: AuthenticatedMedusaRequest<PartnerGiveStoreCreditBody>, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  const body = req.validatedBody
  if (!body.preview && !body.confirm) throw new MedusaError(MedusaError.Types.INVALID_DATA, GIVE_NEEDS_CONFIRM)

  let result: Awaited<ReturnType<typeof giveStoreCredit>>
  try {
    result = await giveStoreCredit(req.scope, {
      email: body.email,
      amount: body.amount,
      scope: "partner",
      partner_id: partner.id,
      note: body.note ?? null,
      expires_at: body.expires_at ?? null,
      notify_customer: body.notify_customer !== false,
      preview: Boolean(body.preview),
      created_by: await personOrPartner(req),
      created_by_type: "partner",
      idempotency_key: body.idempotency_key ?? null,
    })
  } catch (e) {
    if (e instanceof StoreCreditRateLimitError) {
      return res.status(429).json({ type: "rate_limited", message: e.message, limit_per_day: e.limit })
    }
    throw e
  }
  res.status(result.preview || (result as any).replayed ? 200 : 201).json(partnerViewOfGive(result))
}
