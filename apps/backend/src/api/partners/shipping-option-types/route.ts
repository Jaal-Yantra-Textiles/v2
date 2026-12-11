import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { getPartnerFromAuthContext } from "../helpers"
import {
  partnerCanSeeShippingOptionType,
  pickShippingOptionTypeFields,
  presentShippingOptionType,
  stampOwnerCode,
} from "./ownership"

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
  const { data: allTypes } = await query.graph({
    entity: "shipping_option_type",
    fields: ["*"],
  })

  // Shared types (the shipping-option forms need them) + this partner's own;
  // never another partner's.
  const types = ((allTypes || []) as any[])
    .filter((t) => partnerCanSeeShippingOptionType(t, partner.id))
    .map((t) => presentShippingOptionType(t, partner.id))

  res.json({
    shipping_option_types: types,
    count: types.length,
    offset: 0,
    limit: 20,
  })
}

export const POST = async (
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

  const fields = pickShippingOptionTypeFields(req.body as Record<string, any>)
  if (!fields.label || !fields.code) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "label and code are required"
    )
  }

  const fulfillmentService = req.scope.resolve(Modules.FULFILLMENT)
  const result = await fulfillmentService.createShippingOptionTypes([
    {
      label: fields.label,
      description: fields.description ?? undefined,
      // Ownership lives in the code (the model has no metadata column).
      code: stampOwnerCode(fields.code, partner.id),
    },
  ])

  res.status(201).json({
    shipping_option_type: presentShippingOptionType(result[0] as any, partner.id),
  })
}
