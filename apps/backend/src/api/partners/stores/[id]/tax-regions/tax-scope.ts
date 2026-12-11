import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import partnerRegionLink from "../../../../../links/partner-region"

/**
 * 🔴 Tax regions and rates are PLATFORM-WIDE: Medusa keeps one tax region per
 * country (unique country_code + province_code) and every store's checkout —
 * JYT's house store included — is taxed from it. So:
 *
 *  - READ: a partner sees tax regions whose country is one of their regions'
 *    countries, and the rates under them (India partners see India GST).
 *  - WRITE: only a tax region THIS partner created (stamped
 *    `metadata.partner_id` on create), and rates under it. We can't tell
 *    safely from the data whether a region is used by other stores, so any
 *    region not stamped for this partner (JYT's India GST, one another
 *    partner made) is read-only here.
 */
export const TAX_REGION_OWNER_KEY = "partner_id"

export const SHARED_TAX_REGION_MESSAGE =
  "This tax region is shared with other stores (including JYT's), so it can't be changed from your account. Contact JYT support if the tax rate looks wrong."

type TaxRegionLike = {
  country_code?: string | null
  metadata?: Record<string, unknown> | null
} | null | undefined

/** PURE: may the partner READ this tax region (and its rates)? */
export const partnerCanReadTaxRegion = (
  region: TaxRegionLike,
  countryCodes: Set<string>
): boolean => {
  if (!region?.country_code) return false
  return countryCodes.has(String(region.country_code).toLowerCase())
}

/** PURE: may the partner CHANGE / DELETE this tax region (and its rates)? */
export const partnerCanWriteTaxRegion = (
  region: TaxRegionLike,
  countryCodes: Set<string>,
  partnerId: string
): boolean => {
  if (!partnerId || !partnerCanReadTaxRegion(region, countryCodes)) return false
  return (region?.metadata || {})[TAX_REGION_OWNER_KEY] === partnerId
}

/** PURE: tax-rate fields a partner may send (never the raw body). */
export const pickTaxRateFields = (
  body: Record<string, any> | null | undefined,
  opts: { forCreate: boolean }
): Record<string, any> => {
  const out: Record<string, any> = {}
  if (!body) return out
  if (opts.forCreate && typeof body.tax_region_id === "string") {
    out.tax_region_id = body.tax_region_id
  }
  if (typeof body.rate === "number" || body.rate === null) out.rate = body.rate
  if (typeof body.code === "string") out.code = body.code
  if (typeof body.name === "string") out.name = body.name
  if (typeof body.is_default === "boolean") out.is_default = body.is_default
  if (typeof body.is_combinable === "boolean") out.is_combinable = body.is_combinable
  if (Array.isArray(body.rules)) {
    out.rules = body.rules
      .filter((r: any) => r && typeof r.reference === "string" && typeof r.reference_id === "string")
      .map((r: any) => ({ reference: r.reference, reference_id: r.reference_id }))
  }
  if (body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)) {
    out.metadata = body.metadata
  }
  return out
}

/**
 * Lowercase ISO-2 codes of every country in the partner's regions (the
 * partner↔region link) plus the store's default region. Same scope the
 * tax-regions list has always used.
 */
export const partnerTaxCountryCodes = async (
  partnerId: string,
  store: { default_region_id?: string | null } | null | undefined,
  container: MedusaContainer
): Promise<Set<string>> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const codes = new Set<string>()

  const { data: links } = await query.graph({
    entity: partnerRegionLink.entryPoint,
    filters: { partner_id: partnerId },
    fields: ["region_id", "region.countries.iso_2"],
  })
  for (const link of (links || []) as any[]) {
    for (const c of link.region?.countries || []) {
      if (c?.iso_2) codes.add(String(c.iso_2).toLowerCase())
    }
  }

  if (store?.default_region_id) {
    const hasDefaultInLinks = ((links || []) as any[]).some(
      (l: any) => l.region_id === store.default_region_id
    )
    if (!hasDefaultInLinks) {
      const { data: regions } = await query.graph({
        entity: "regions",
        fields: ["countries.iso_2"],
        filters: { id: store.default_region_id },
      })
      for (const c of ((regions?.[0] as any)?.countries || []) as any[]) {
        if (c?.iso_2) codes.add(String(c.iso_2).toLowerCase())
      }
    }
  }

  return codes
}

/**
 * Load a tax region the partner may read (NOT_FOUND otherwise) and, for
 * `mode: "write"`, one they created (NOT_ALLOWED otherwise).
 */
export const loadPartnerTaxRegion = async (
  container: MedusaContainer,
  args: {
    partnerId: string
    countryCodes: Set<string>
    taxRegionId: string
    mode: "read" | "write"
    fields?: string[]
  }
): Promise<any> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const baseFields = ["id", "country_code", "metadata"]
  const { data } = await query.graph({
    entity: "tax_regions",
    fields: [...new Set([...baseFields, ...(args.fields || [])])],
    filters: { id: args.taxRegionId },
  })
  const region = data?.[0] as any
  if (!region || !partnerCanReadTaxRegion(region, args.countryCodes)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Tax region not found")
  }
  if (
    args.mode === "write" &&
    !partnerCanWriteTaxRegion(region, args.countryCodes, args.partnerId)
  ) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, SHARED_TAX_REGION_MESSAGE)
  }
  return region
}

export const sharedTaxCountryMessage = (countryCode: string) =>
  `Tax for ${String(countryCode).toUpperCase()} is shared with other stores and is set by JYT`

/**
 * PURE: may this partner CREATE a tax region for this country?
 *
 * A tax region taxes every store's checkout for its country, so a partner may
 * only add one when the country is used SOLELY by this partner's regions:
 *  - every region holding the country is linked to this partner and to no
 *    one else (an unlinked region is JYT's; JYT's admin regions are also
 *    propagated to every partner, so a region linked to others is shared),
 *  - and every tax region that already exists for the country is one this
 *    partner created.
 */
export const partnerMayCreateTaxRegionFor = (args: {
  countryCode: string | null | undefined
  partnerId: string
  regions: Array<{ id: string; countries?: Array<{ iso_2?: string | null } | null> | null }>
  links: Array<{ region_id?: string | null; partner_id?: string | null }>
  existingTaxRegions: TaxRegionLike[]
}): boolean => {
  const code = args.countryCode ? String(args.countryCode).toLowerCase() : ""
  if (!code || !args.partnerId) return false

  const regionIds = args.regions
    .filter((r) =>
      (r?.countries || []).some((c) => c?.iso_2 && String(c.iso_2).toLowerCase() === code)
    )
    .map((r) => r.id)
  if (!regionIds.length) return false

  for (const regionId of regionIds) {
    const partners = new Set(
      args.links
        .filter((l) => l?.region_id === regionId && l?.partner_id)
        .map((l) => l.partner_id as string)
    )
    if (partners.size !== 1 || !partners.has(args.partnerId)) return false
  }

  for (const tr of args.existingTaxRegions) {
    if (!tr?.country_code || String(tr.country_code).toLowerCase() !== code) continue
    if ((tr.metadata || {})[TAX_REGION_OWNER_KEY] !== args.partnerId) return false
  }
  return true
}

/**
 * Throws NOT_ALLOWED unless the country is used solely by this partner's
 * regions and has no tax region the partner didn't create.
 */
export const assertPartnerMayCreateTaxRegionFor = async (
  container: MedusaContainer,
  args: { partnerId: string; countryCode: string }
): Promise<void> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const code = String(args.countryCode).toLowerCase()

  const { data: regions } = await query.graph({
    entity: "regions",
    fields: ["id", "countries.iso_2"],
  })
  const withCountry = ((regions || []) as any[]).filter((r) =>
    (r?.countries || []).some((c: any) => c?.iso_2 && String(c.iso_2).toLowerCase() === code)
  )
  const { data: links } = withCountry.length
    ? await query.graph({
        entity: partnerRegionLink.entryPoint,
        fields: ["region_id", "partner_id"],
        filters: { region_id: withCountry.map((r) => r.id) },
      })
    : { data: [] as any[] }
  const { data: existingTaxRegions } = await query.graph({
    entity: "tax_regions",
    fields: ["id", "country_code", "metadata"],
    filters: { country_code: code },
  })

  const ok = partnerMayCreateTaxRegionFor({
    countryCode: code,
    partnerId: args.partnerId,
    regions: withCountry,
    links: (links || []) as any[],
    existingTaxRegions: (existingTaxRegions || []) as any[],
  })
  if (!ok) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, sharedTaxCountryMessage(code))
  }
}
