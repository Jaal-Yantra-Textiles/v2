import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { deleteTaxRatesWorkflow } from "@medusajs/medusa/core-flows"
import { tryGetPartnerStore } from "../../helpers"
import {
  loadPartnerTaxRegion,
  partnerTaxCountryCodes,
  pickTaxRateFields,
} from "../../stores/[id]/tax-regions/tax-scope"

/**
 * Load the rate and check its tax region: readable for GET (NOT_FOUND
 * otherwise), created by this partner for writes (NOT_ALLOWED otherwise —
 * tax regions are platform-wide, see tax-scope.ts).
 */
const loadPartnerTaxRate = async (
  req: AuthenticatedMedusaRequest,
  mode: "read" | "write"
) => {
  const { partner, store } = await tryGetPartnerStore(req.auth_context, req.scope)
  const { id } = req.params

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: rates } = await query.graph({
    entity: "tax_rates",
    fields: ["*", "rules.*"],
    filters: { id },
  })
  const rate = rates?.[0] as any
  if (!rate?.tax_region_id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Tax rate ${id} not found`)
  }

  const countryCodes = await partnerTaxCountryCodes(partner.id, store, req.scope)
  try {
    await loadPartnerTaxRegion(req.scope, {
      partnerId: partner.id,
      countryCodes,
      taxRegionId: rate.tax_region_id,
      mode,
    })
  } catch (e: any) {
    if (e?.type === MedusaError.Types.NOT_FOUND) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Tax rate ${id} not found`)
    }
    throw e
  }
  return rate
}

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const rate = await loadPartnerTaxRate(req, "read")
  res.json({ tax_rate: rate })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await loadPartnerTaxRate(req, "write")

  const { id } = req.params
  // Known fields only — no tax_region_id (can't move a rate to another region).
  const update = pickTaxRateFields(req.body as Record<string, any>, { forCreate: false })
  const taxService = req.scope.resolve(Modules.TAX) as any
  const updated = await taxService.updateTaxRates(id, update)

  res.json({ tax_rate: updated })
}

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await loadPartnerTaxRate(req, "write")

  const { id } = req.params
  await deleteTaxRatesWorkflow(req.scope).run({ input: { ids: [id] } })

  res.json({ id, object: "tax_rate", deleted: true })
}
