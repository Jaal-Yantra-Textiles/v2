import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { MedusaError } from "@medusajs/framework/utils"
import { updatePartnerAdminWorkflow } from "../../../workflows/partners/update-partner-admin"
import { partnerActorForRequest } from "../../../lib/partner-actor"
import { getPartnerFromAuthContext } from "../helpers"

const resolveCurrentAdmin = async (
  req: AuthenticatedMedusaRequest
): Promise<{ partner: any; admin: any }> => {
  if (!req.auth_context?.actor_id) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Partner authentication required"
    )
  }

  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  // The one shared lookup (lib/partner-actor): email first, else phone.
  const actor = await partnerActorForRequest(req)
  const admins = Array.isArray(partner.admins) ? partner.admins : []
  const admin = actor?.admin ? admins.find((a: any) => a?.id === actor.admin!.id) : null
  if (!admin) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Admin not found for current session"
    )
  }

  return { partner, admin }
}

/**
 * GET /partners/me
 * Return the currently authenticated partner admin.
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { admin, partner } = await resolveCurrentAdmin(req)
  // workspace_type lets the mobile app render the persona's surface
  // (an "individual" sees tasks + shared folders, not orders/designs)
  // without a second /partners/details round trip.
  res.json({ admin, partner_id: partner.id, workspace_type: partner.workspace_type })
}

type UpdateMePayload = {
  first_name?: string
  last_name?: string
  phone?: string | null
  preferred_language?: string | null
}

const ALLOWED_FIELDS: (keyof UpdateMePayload)[] = [
  "first_name",
  "last_name",
  "phone",
  "preferred_language",
]

/**
 * PATCH /partners/me
 * Update the currently authenticated partner admin's profile.
 */
export const PATCH = async (
  req: AuthenticatedMedusaRequest<UpdateMePayload>,
  res: MedusaResponse
) => {
  const { admin } = await resolveCurrentAdmin(req)

  const body = (req.validatedBody || req.body || {}) as UpdateMePayload
  const update: Record<string, any> = {}
  for (const key of ALLOWED_FIELDS) {
    if (key in body) update[key] = body[key]
  }

  if (Object.keys(update).length === 0) {
    res.json({ admin })
    return
  }

  // Through the workflow so a phone change also moves the admin's phone-login
  // identity (#2320).
  const { result: updatedAdmin } = await updatePartnerAdminWorkflow(req.scope).run({
    input: { id: admin.id, update },
  })
  res.json({ admin: updatedAdmin })
}
