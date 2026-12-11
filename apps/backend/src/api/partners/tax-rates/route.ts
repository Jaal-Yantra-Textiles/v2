import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { tryGetPartnerStore } from "../helpers"
import {
  loadPartnerTaxRegion,
  partnerTaxCountryCodes,
  pickTaxRateFields,
} from "../stores/[id]/tax-regions/tax-scope"

/**
 * Tax rates are platform-wide (see tax-scope.ts): a partner reads rates under
 * tax regions in their own countries, and creates rates only under a tax
 * region they created.
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await tryGetPartnerStore(req.auth_context, req.scope)
  const countryCodes = await partnerTaxCountryCodes(partner.id, store, req.scope)

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  let taxRegionIds: string[] = []
  if (req.query?.tax_region_id) {
    const region = await loadPartnerTaxRegion(req.scope, {
      partnerId: partner.id,
      countryCodes,
      taxRegionId: String(req.query.tax_region_id),
      mode: "read",
    })
    taxRegionIds = [region.id]
  } else if (countryCodes.size) {
    const { data: regions } = await query.graph({
      entity: "tax_regions",
      fields: ["id"],
      filters: { country_code: [...countryCodes] },
    })
    taxRegionIds = ((regions || []) as any[]).map((r) => r.id)
  }

  if (!taxRegionIds.length) {
    return res.json({ tax_rates: [], count: 0, offset: 0, limit: 20 })
  }

  const { data: rates } = await query.graph({
    entity: "tax_rates",
    fields: ["*", "rules.*"],
    filters: { tax_region_id: taxRegionIds },
  })

  res.json({
    tax_rates: rates || [],
    count: rates?.length || 0,
    offset: 0,
    limit: 20,
  })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await tryGetPartnerStore(req.auth_context, req.scope)

  const input = pickTaxRateFields(req.body as Record<string, any>, { forCreate: true })
  if (!input.tax_region_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "tax_region_id is required")
  }

  // Only under a tax region this partner created — never JYT's GST region
  // or another partner's.
  const countryCodes = await partnerTaxCountryCodes(partner.id, store, req.scope)
  await loadPartnerTaxRegion(req.scope, {
    partnerId: partner.id,
    countryCodes,
    taxRegionId: input.tax_region_id,
    mode: "write",
  })

  const taxService = req.scope.resolve(Modules.TAX) as any
  const rate = await taxService.createTaxRates(input)

  res.status(201).json({ tax_rate: rate })
}
