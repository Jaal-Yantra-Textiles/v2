import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { giveStoreCredit, listGrantViews, normaliseEmail } from "../../../lib/store-credit/grants"
import { GIVE_NEEDS_CONFIRM, type AdminGiveStoreCreditBody } from "../../../lib/store-credit/validators"

/**
 * GET /admin/store-credits?customer_email=&customer_id=&partner_id=&scope=&limit=&offset=
 *
 * Store credit given to customers, newest first, each with what is left of it
 * (`remaining`, read from the ledger) and where it stands (`status`: active |
 * spent | expired | voided).
 *
 * 200: { store_credits, count, limit, offset }
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const q = (req.query || {}) as Record<string, unknown>
  const filters: Record<string, any> = {}
  if (q.customer_email) filters.customer_email = normaliseEmail(q.customer_email)
  if (q.customer_id) filters.customer_id = String(q.customer_id)
  if (q.partner_id) filters.partner_id = String(q.partner_id)
  if (q.scope === "network" || q.scope === "partner") filters.scope = q.scope
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 50))
  const offset = Math.max(0, Number(q.offset) || 0)

  const { grants, count } = await listGrantViews(req.scope, filters, { take: limit, skip: offset })
  res.json({ store_credits: grants, count, limit, offset })
}

/**
 * POST /admin/store-credits
 *
 * Give a customer store credit by email address (founder, 2026-12-23).
 *   - `scope: "network"`: JYT pays. Works on JYT's own stores and on partner
 *     stores that accept JYT credit.
 *   - `scope: "partner"` + `partner_id`: that partner pays. Works only in
 *     their store.
 *
 * `preview: true` writes nothing and returns the exact email. A real give
 * must carry `confirm: true`. The customer row is created when the address has
 * none; no login is created.
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminGiveStoreCreditBody>, res: MedusaResponse) => {
  const body = req.validatedBody
  if (!body.preview && !body.confirm) throw new MedusaError(MedusaError.Types.INVALID_DATA, GIVE_NEEDS_CONFIRM)

  const result = await giveStoreCredit(req.scope, {
    email: body.email,
    amount: body.amount,
    currency_code: body.currency_code ?? null,
    scope: body.scope,
    partner_id: body.partner_id ?? null,
    note: body.note ?? null,
    expires_at: body.expires_at ?? null,
    notify_customer: body.notify_customer !== false,
    preview: Boolean(body.preview),
    created_by: req.auth_context?.actor_id ?? null,
    created_by_type: "admin",
    idempotency_key: body.idempotency_key ?? null,
  })
  res.status(result.preview || (result as any).replayed ? 200 : 201).json(result)
}
