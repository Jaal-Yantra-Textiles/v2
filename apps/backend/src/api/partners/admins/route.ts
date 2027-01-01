import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { actedBy, partnerActorForRequest, teamAddVerdict } from "../../../lib/partner-actor"
import addPartnerAdminWorkflow from "../../../workflows/partners/add-partner-admin"
import { getPartnerFromAuthContext } from "../helpers"
import type { AddTeamMemberBody } from "./validators"

/**
 * GET /partners/admins
 * List admins for the current partner.
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: [
      "admins.id",
      "admins.first_name",
      "admins.last_name",
      "admins.email",
      "admins.phone",
      "admins.role",
      "admins.is_active",
      "admins.created_at",
    ],
    filters: { id: partner.id },
  })

  const admins = (data?.[0] as any)?.admins || []
  // So the team page shows its owner-only actions to an owner and nobody else.
  const actor = await partnerActorForRequest(req)
  res.json({
    admins,
    count: admins.length,
    current_admin_id: actor?.admin?.id ?? null,
    can_manage_team: !!actor?.acts_as_owner,
  })
}

/**
 * POST /partners/admins
 * Add a team member to the current partner. OWNER ONLY (or, for a partner with
 * no active owner, its earliest team member: `actingOwnerId`). Registers the
 * sign-in and emails the new person their sign-in details; the password is
 * NOT in this answer.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<AddTeamMemberBody>,
  res: MedusaResponse
) => {
  const actor = await partnerActorForRequest(req)
  if (!actor) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  const body = req.validatedBody
  const role = body.role ?? "admin"
  const verdict = teamAddVerdict({ team: actor.team, actorId: actor.admin?.id, role })
  if (!verdict.ok) {
    return res.status(verdict.status).json({ message: verdict.message })
  }

  const by = await actedBy(req)
  const { result } = await addPartnerAdminWorkflow(req.scope).run({
    input: {
      partner_id: actor.partner_id,
      admin: {
        email: body.email,
        first_name: body.first_name,
        last_name: body.last_name,
        phone: body.phone,
        role,
        metadata: {
          added_by: { admin_id: by?.admin_id ?? null, name: by?.name ?? null, at: new Date().toISOString() },
        },
      },
      password: body.password,
    },
  })

  const a: any = result.admin
  res.status(201).json({
    admin: {
      id: a.id,
      first_name: a.first_name,
      last_name: a.last_name,
      email: a.email,
      phone: a.phone,
      role: a.role,
      is_active: a.is_active,
      created_at: a.created_at,
    },
  })
}
