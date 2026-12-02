import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getPartnerFromAuthContext } from "../helpers"
import { PARTNER_PAYMENT_CONFIG_MODULE } from "../../../modules/partner-payment-config"
import {
  presentPaymentConfig,
  sealPayuCredentials,
} from "../../../modules/partner-payment-config/lib/credentials"
import { CreatePaymentConfigSchema } from "./validators"

/**
 * GET /partners/payment-config
 * List all payment configs for the authenticated partner (secrets masked).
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
  const configs = await configService.listPartnerPaymentConfigs({
    partner_id: partner.id,
  })

  res.json({ payment_configs: (configs || []).map(presentPaymentConfig) })
}

/**
 * POST /partners/payment-config
 * Save the partner's own PayU account (#2717). The salt is stored SEALED
 * (lib/credentials.ts); re-posting for the same provider updates the row.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  }

  const parsed = CreatePaymentConfigSchema.safeParse(req.body)
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      (req.body as any)?.provider_id === "pp_stripe_stripe"
        ? "Stripe accounts connect through Stripe Connect, not a pasted key."
        : `Invalid payment config: ${parsed.error.issues
            .map((i) => `${i.path.join(".")} ${i.message}`)
            .join("; ")}`
    )
  }
  const body = parsed.data

  const configService = req.scope.resolve(PARTNER_PAYMENT_CONFIG_MODULE) as any

  const existing = await configService.listPartnerPaymentConfigs({
    partner_id: partner.id,
    provider_id: body.provider_id,
  })

  if (existing?.length > 0) {
    const updated = await configService.updatePartnerPaymentConfigs({
      id: existing[0].id,
      credentials: sealPayuCredentials(body.credentials, existing[0].credentials),
      is_active: body.is_active ?? true,
      metadata: body.metadata,
    })
    return res.json({ payment_config: presentPaymentConfig(updated) })
  }

  const config = await configService.createPartnerPaymentConfigs({
    partner_id: partner.id,
    provider_id: body.provider_id,
    credentials: sealPayuCredentials(body.credentials),
    is_active: body.is_active ?? true,
    metadata: body.metadata,
  })

  res.status(201).json({ payment_config: presentPaymentConfig(config) })
}
