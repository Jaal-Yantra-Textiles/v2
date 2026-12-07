import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getPartnerFromAuthContext } from "../../helpers"
import { PARTNER_PAYMENT_CONFIG_MODULE } from "../../../../modules/partner-payment-config"
import {
  presentPaymentConfig,
  sealPayuCredentials,
} from "../../../../modules/partner-payment-config/lib/credentials"
import { UpdatePaymentConfigSchema } from "../validators"

/**
 * GET /partners/payment-config/:configId
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  }

  const configService = req.scope.resolve(PARTNER_PAYMENT_CONFIG_MODULE) as any
  const config = await configService.retrievePartnerPaymentConfig(req.params.configId)

  if (!config || config.partner_id !== partner.id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Payment config not found")
  }

  res.json({ payment_config: presentPaymentConfig(config) })
}

/**
 * POST /partners/payment-config/:configId
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  }

  const configService = req.scope.resolve(PARTNER_PAYMENT_CONFIG_MODULE) as any
  const existing = await configService.retrievePartnerPaymentConfig(req.params.configId)

  if (!existing || existing.partner_id !== partner.id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Payment config not found")
  }

  const parsed = UpdatePaymentConfigSchema.safeParse(req.body)
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid payment config: ${parsed.error.issues
        .map((i) => `${i.path.join(".")} ${i.message}`)
        .join("; ")}`
    )
  }
  const { credentials, ...rest } = parsed.data

  // Credentials are only ever the partner's own PayU account; a Stripe
  // Connect row's state comes from Stripe (webhook), never from this body.
  if (credentials && existing.provider_id !== "pp_payu_payu") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Only a PayU account takes credentials here."
    )
  }

  const updated = await configService.updatePartnerPaymentConfigs({
    id: req.params.configId,
    ...rest,
    ...(credentials
      ? { credentials: sealPayuCredentials(credentials, existing.credentials) }
      : {}),
  })

  res.json({ payment_config: presentPaymentConfig(updated) })
}

/**
 * DELETE /partners/payment-config/:configId
 */
export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  }

  const configService = req.scope.resolve(PARTNER_PAYMENT_CONFIG_MODULE) as any
  const existing = await configService.retrievePartnerPaymentConfig(req.params.configId)

  if (!existing || existing.partner_id !== partner.id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Payment config not found")
  }

  await configService.deletePartnerPaymentConfigs(req.params.configId)

  res.json({ id: req.params.configId, object: "partner_payment_config", deleted: true })
}
