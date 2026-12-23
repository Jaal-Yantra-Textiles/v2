import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, ContainerRegistrationKeys } from "@medusajs/framework/utils"
import addPartnerAdminWorkflow from "../../../../../workflows/partners/add-partner-admin"
import { sendAdminPartnerCreationEmail } from "../../../../../workflows/email/send-notification-email"
import {
  passwordToShow,
  welcomeEmailOutcome,
} from "../../../../../lib/partner-admin/welcome-email-outcome"

/**
 * POST /admin/partners/:id/admins
 * Add a new admin to an existing partner. Registers auth credentials and sends welcome email.
 *
 * The welcome email is sent HERE, not by the background `partner.admin.added`
 * subscriber, so the response can say whether it really went out (#1856). The
 * screen used to say "Welcome email sent" no matter what, and printed the temp
 * password in the same toast. Now `temp_password` comes back only when the
 * system made it up and the email did not go out: then it is the only way the
 * new admin can sign in.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { id: partnerId } = req.params
  const body = req.body as {
    email: string
    first_name?: string
    last_name?: string
    phone?: string
    role?: "owner" | "admin" | "manager"
    password?: string
  }

  if (!body.email) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Email is required"
    )
  }

  const { result } = await addPartnerAdminWorkflow(req.scope).run({
    input: {
      partner_id: partnerId,
      admin: {
        email: body.email,
        first_name: body.first_name,
        last_name: body.last_name,
        phone: body.phone,
        role: body.role || "admin",
      },
      password: body.password,
      skip_welcome_email: true,
    },
  })

  let notification: any = null
  let sendError: unknown = null
  try {
    const { result: sent } = await sendAdminPartnerCreationEmail(req.scope).run({
      input: {
        to: body.email,
        partner_name: await partnerName(req, partnerId),
        temp_password: result.tempPassword,
      },
    })
    notification = sent
  } catch (e) {
    sendError = e
    req.scope
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`[partner-admin] welcome email to ${body.email} failed: ${(e as any)?.message ?? e}`)
  }
  const welcome_email = welcomeEmailOutcome(notification, sendError)

  res.status(201).json({
    admin: result.admin,
    welcome_email,
    temp_password: passwordToShow(welcome_email, body.password, result.tempPassword),
  })
}

async function partnerName(req: AuthenticatedMedusaRequest, partnerId: string) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["name"],
    filters: { id: partnerId },
  })
  return (data?.[0] as any)?.name ?? ""
}

/**
 * GET /admin/partners/:id/admins
 * List admins for a partner.
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { id: partnerId } = req.params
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
      "admins.preferred_language",
      "admins.created_at",
      // Last seen (lib/partner-presence). Null = not seen since tracking
      // began, not "never".
      "admins.last_login",
      "admins.last_active_at",
      "admins.last_active_client",
    ],
    filters: { id: partnerId },
  })

  const admins = (data?.[0] as any)?.admins || []

  res.json({ admins, count: admins.length })
}
