import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { deleteTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { validatePartnerStoreAccess } from "../../../../helpers"
import { loadPartnerTaxRegion, partnerTaxCountryCodes, TAX_REGION_OWNER_KEY } from "../tax-scope"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )

  const countryCodes = await partnerTaxCountryCodes(partner.id, store, req.scope)
  // Only regions in the partner's own countries (NOT_FOUND otherwise).
  await loadPartnerTaxRegion(req.scope, {
    partnerId: partner.id,
    countryCodes,
    taxRegionId: req.params.taxRegionId,
    mode: "read",
  })

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: taxRegions } = await query.graph({
    entity: "tax_regions",
    fields: ["*", "tax_rates.*", "children.*", "children.tax_rates.*"],
    filters: { id: req.params.taxRegionId },
  })

  if (!taxRegions?.[0]) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Tax region not found")
  }

  res.json({ tax_region: taxRegions[0] })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )

  const countryCodes = await partnerTaxCountryCodes(partner.id, store, req.scope)
  // Shared tax regions (JYT's GST, another partner's) are read-only.
  const existing = await loadPartnerTaxRegion(req.scope, {
    partnerId: partner.id,
    countryCodes,
    taxRegionId: req.params.taxRegionId,
    mode: "write",
  })

  // Known fields only; the owner stamp can't be removed by the body.
  const body = (req.body || {}) as Record<string, any>
  const update: Record<string, any> = { id: req.params.taxRegionId }
  if (body.province_code !== undefined) {
    update.province_code = body.province_code
      ? String(body.province_code).toLowerCase()
      : body.province_code
  }
  if (body.metadata && typeof body.metadata === "object") {
    update.metadata = {
      ...(existing.metadata || {}),
      ...body.metadata,
      [TAX_REGION_OWNER_KEY]: partner.id,
    }
  }
  const taxService = req.scope.resolve(Modules.TAX) as any
  const updated = await taxService.updateTaxRegions(update)

  res.json({ tax_region: updated })
}

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )

  const countryCodes = await partnerTaxCountryCodes(partner.id, store, req.scope)
  await loadPartnerTaxRegion(req.scope, {
    partnerId: partner.id,
    countryCodes,
    taxRegionId: req.params.taxRegionId,
    mode: "write",
  })

  await deleteTaxRegionsWorkflow(req.scope).run({ input: { ids: [req.params.taxRegionId] } })

  res.json({ id: req.params.taxRegionId, object: "tax_region", deleted: true })
}
