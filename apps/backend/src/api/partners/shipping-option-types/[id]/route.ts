import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { deleteShippingOptionTypesWorkflow } from "@medusajs/medusa/core-flows"
import { getPartnerFromAuthContext } from "../../helpers"
import {
  partnerCanSeeShippingOptionType,
  partnerOwnsShippingOptionType,
  pickShippingOptionTypeFields,
  presentShippingOptionType,
  stampOwnerCode,
} from "../ownership"

const loadType = async (req: AuthenticatedMedusaRequest, id: string) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: types } = await query.graph({
    entity: "shipping_option_type",
    fields: ["*"],
    filters: { id },
  })
  return (types?.[0] as any) || null
}

/**
 * Shared types are read-only; another partner's type answers NOT_FOUND so the
 * response does not confirm it exists.
 */
const loadOwnedType = async (
  req: AuthenticatedMedusaRequest,
  id: string,
  partnerId: string
) => {
  const type = await loadType(req, id)
  if (!type || !partnerCanSeeShippingOptionType(type, partnerId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Shipping option type ${id} not found`
    )
  }
  if (!partnerOwnsShippingOptionType(type, partnerId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This shipping option type is shared by every store, so it can't be changed here. Create your own type instead."
    )
  }
  return type
}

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

  const { id } = req.params
  const type = await loadType(req, id)

  if (!type || !partnerCanSeeShippingOptionType(type, partner.id)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Shipping option type ${id} not found`
    )
  }

  res.json({ shipping_option_type: presentShippingOptionType(type, partner.id) })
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

  const { id } = req.params
  await loadOwnedType(req, id, partner.id)

  const fields = pickShippingOptionTypeFields(req.body as Record<string, any>)
  if (fields.code !== undefined) {
    fields.code = stampOwnerCode(fields.code, partner.id)
  }

  const fulfillmentService = req.scope.resolve(Modules.FULFILLMENT)
  const updated = await fulfillmentService.updateShippingOptionTypes(
    id,
    fields as any,
  )

  res.json({
    shipping_option_type: presentShippingOptionType(updated as any, partner.id),
  })
}

export const DELETE = async (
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

  const { id } = req.params
  await loadOwnedType(req, id, partner.id)
  await deleteShippingOptionTypesWorkflow(req.scope).run({ input: { ids: [id] } })

  res.json({ id, object: "shipping_option_type", deleted: true })
}
