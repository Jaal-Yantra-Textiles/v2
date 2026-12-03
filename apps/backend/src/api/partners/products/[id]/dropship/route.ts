import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"

import { disableDropship, enableDropship, readDropshipState } from "../../../../../lib/dropship"
import partnerProductLink from "../../../../../links/partner-product"
import { getPartnerFromAuthContext } from "../../../helpers"

/**
 * #2745 — drop-ship this product from a supplier partner: checkout quotes the
 * courier from the supplier, and the supplier ships straight to the buyer.
 *
 * GET    → { dropship: state | null }
 * POST   { supplier_partner_id } → switch on (idempotent)
 * DELETE → switch off, restoring the product's previous shipping profile
 */
const Body = z.object({ supplier_partner_id: z.string().min(1) })

async function ownedProduct(req: AuthenticatedMedusaRequest) {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links = [] } = await query.graph({
    entity: partnerProductLink.entryPoint,
    fields: ["partner_id", "product_id"],
    filters: { product_id: req.params.id },
  })
  if (!links.some((l: any) => l.partner_id === partner.id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Product ${req.params.id} not found`)
  }
  return partner
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await ownedProduct(req)
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: req.params.id } })
  res.json({ dropship: readDropshipState(data?.[0]?.metadata) })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await ownedProduct(req)
  const parsed = Body.safeParse(req.body ?? {})
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose the supplier who ships this product.")
  const out = await enableDropship({
    container: req.scope,
    producer_partner_id: partner.id,
    product_id: req.params.id,
    supplier_partner_id: parsed.data.supplier_partner_id,
  })
  res.json(out)
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await ownedProduct(req)
  const out = await disableDropship({ container: req.scope, producer_partner_id: partner.id, product_id: req.params.id })
  res.json({ dropship: null, ...out })
}
