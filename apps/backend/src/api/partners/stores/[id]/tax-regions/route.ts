import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { validatePartnerStoreAccess } from "../../../helpers"
import {
  assertPartnerMayCreateTaxRegionFor,
  loadPartnerTaxRegion,
  partnerTaxCountryCodes,
  TAX_REGION_OWNER_KEY,
} from "./tax-scope"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )

  // Countries of the partner's regions (partner↔region link + the store's
  // default region). Lowercased: Medusa stores iso_2 lowercase while
  // partner-ui dropdowns sometimes send "IN".
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const countryCodes = [...(await partnerTaxCountryCodes(partner.id, store, req.scope))]

  // Mirror admin's handler: read filters + queryConfig populated by
  // the validateAndTransformQuery middleware (wired in middlewares.ts
  // using admin's own AdminGetTaxRegionsParams validator). Admin's
  // transform layer handles parent_id: "null" → IS NULL, country_code
  // operator maps, etc. natively. The partner's ownership constraint
  // (country_code limited to the partner's region countries) is the
  // only thing we add on top — it OVERRIDES any user-supplied
  // country_code filter so a partner can't escape their scope.
  //
  // See apps/docs/notes/PARTNER_API_PARITY.md and the
  // feedback_mirror_admin_not_invent memory for why we mirror admin
  // rather than rolling our own filter pipeline.
  const filterableFields = (req as any).filterableFields ?? {}
  const queryConfig = (req as any).queryConfig ?? {}
  const pagination = queryConfig.pagination ?? { skip: 0, take: 20 }

  const filters: Record<string, any> = {
    ...filterableFields,
  }
  // A partner with no region countries sees NO tax regions — previously the
  // filter was skipped and every tax region on the platform came back.
  if (!countryCodes.length) {
    return res.json({
      tax_regions: [],
      count: 0,
      offset: pagination.skip ?? 0,
      limit: pagination.take ?? 20,
    })
  }
  filters.country_code = countryCodes

  const { data: taxRegions, metadata } = await query.graph({
    entity: "tax_regions",
    fields: queryConfig.fields ?? ["*", "tax_rates.*", "children.*"],
    filters,
    pagination,
  })

  res.json({
    tax_regions: taxRegions || [],
    count: metadata?.count ?? taxRegions?.length ?? 0,
    offset: metadata?.skip ?? pagination.skip ?? 0,
    limit: metadata?.take ?? pagination.take ?? 20,
  })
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

  const body = req.body as Record<string, any>

  // Defensive: lowercase country/province codes on create so a UI
  // dropdown sending "IN" / "ON" can't desync from the list filter
  // (which lowercases both sides). The list view bug that prompted
  // this fix would have masked the create with either side
  // normalizing — doing both makes it impossible to recur regardless
  // of how the UI evolves.
  const normalizedBody: Record<string, any> = {
    ...body,
    country_code: body.country_code ? String(body.country_code).toLowerCase() : body.country_code,
    province_code: body.province_code ? String(body.province_code).toLowerCase() : body.province_code,
  }

  // 🔴 Tax regions are platform-wide (one per country, every store is taxed
  // from it). A partner may only create one for a country in their own
  // regions, and a province only under a parent region they created.
  const countryCodes = await partnerTaxCountryCodes(partner.id, store, req.scope)
  if (!normalizedBody.country_code || !countryCodes.has(normalizedBody.country_code)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "You can only add tax regions for countries in your own regions."
    )
  }
  // A tax region taxes EVERY store's checkout for its country: refuse when the
  // country is also in a JYT region or another partner's region, or already
  // has a tax region this partner didn't create.
  await assertPartnerMayCreateTaxRegionFor(req.scope, {
    partnerId: partner.id,
    countryCode: normalizedBody.country_code,
  })
  if (normalizedBody.parent_id) {
    await loadPartnerTaxRegion(req.scope, {
      partnerId: partner.id,
      countryCodes,
      taxRegionId: normalizedBody.parent_id,
      mode: "write",
    })
  }
  // Stamp the creator: only this partner may later change / delete it.
  normalizedBody.metadata = {
    ...(normalizedBody.metadata || {}),
    [TAX_REGION_OWNER_KEY]: partner.id,
  }

  const { result } = await createTaxRegionsWorkflow(req.scope).run({
    input: [normalizedBody] as any,
  })

  res.status(201).json({ tax_region: result[0] })
}
