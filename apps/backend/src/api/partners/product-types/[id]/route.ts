import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  updateProductTypesWorkflow,
  deleteProductTypesWorkflow,
} from "@medusajs/medusa/core-flows"
import { getPartnerFromAuthContext } from "../../helpers"
import { buildPartnerProductTypeInput, partnerOwnsProductType } from "../ownership"

/**
 * Product types are shared vocabulary: a partner may only change or delete a
 * type they created (metadata.partner_id). Returns the row.
 */
const loadOwnedProductType = async (
  req: AuthenticatedMedusaRequest,
  partnerId: string
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_types",
    fields: ["id", "value", "metadata"],
    filters: { id: req.params.id },
  })
  const type = data?.[0] as any
  if (!type) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product type not found")
  }
  if (!partnerOwnsProductType(type, partnerId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This product type is shared by every store, so it can't be changed here. Create your own type instead."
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

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_types",
    fields: ["*"],
    filters: { id: req.params.id },
  })

  if (!data?.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Product type not found"
    )
  }

  res.json({ product_type: data[0] })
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

  const existing = await loadOwnedProductType(req, partner.id)
  const update = buildPartnerProductTypeInput(
    req.body as Record<string, any>,
    partner.id,
    existing.metadata
  )

  const { result } = await updateProductTypesWorkflow(req.scope).run({
    input: {
      selector: { id: req.params.id },
      update: update as any,
    },
  })

  res.json({ product_type: result[0] })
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

  await loadOwnedProductType(req, partner.id)

  await deleteProductTypesWorkflow(req.scope).run({
    input: { ids: [req.params.id] },
  })

  res.status(200).json({ id: req.params.id, object: "product_type", deleted: true })
}
