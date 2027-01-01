import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { isPublicCard, MAKERS_OWN, PUBLIC_CARD } from "../modules/partner_capability/lib/rate-kind"
import { PARTNER_CAPABILITY_MODULE } from "../modules/partner_capability"
import { attachCapabilityMedia } from "../workflows/partner/capability-media"
import { CapabilitySearchInput, PartnerMatch, searchCapabilities } from "./capability-search"
import { acceptsPartnerWork } from "./partner-work-optin"
import { ratesForProduct, sameProduct } from "./rates-for-product"

/**
 * #2753 S2b — a producer looking for someone to make their design.
 *
 * The admin capability search (#2596) with the producer's rules on top:
 *  - never the caller themselves;
 *  - only ACTIVE partners who take work from other partners
 *    (`acceptsPartnerWork`: explicit on, or never decided + has a rate);
 *  - only CONFIRMED rates — a rate we merely derived is not the maker's price;
 *  - evidence carries its photos, because a producer chooses a maker by eye.
 */

type Container = { resolve: (k: string) => any }

export type MakerMatch = Omit<PartnerMatch, "partner" | "evidence"> & {
  partner: { id: string; name: string; handle?: string; country_code: string | null }
  evidence: (PartnerMatch["evidence"][number] & { media: { id: string; url: string }[] })[]
}

const MAX_PHOTOS_PER_SAMPLE = 3
const MAX_SAMPLES_PER_MAKER = 4

/** Which of these partners producers may send work to, keyed by id. */
export const openMakers = async (
  container: Container,
  partnerIds: string[]
): Promise<Map<string, { id: string; name: string; handle?: string; country_code: string | null }>> => {
  const open = new Map<string, any>()
  if (!partnerIds.length) return open
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({
    entity: "partner",
    fields: ["id", "name", "handle", "status", "country_code", "accepts_partner_work"],
    filters: { id: partnerIds },
  })
  const service = container.resolve(PARTNER_CAPABILITY_MODULE)
  const rates = await service.listPartnerCapabilityRates(
    { partner_id: partnerIds, ...MAKERS_OWN },
    { select: ["id", "partner_id"], take: partnerIds.length * 50 }
  )
  const rateCount = new Map<string, number>()
  for (const r of rates as any[]) rateCount.set(r.partner_id, (rateCount.get(r.partner_id) ?? 0) + 1)

  for (const p of partners as any[]) {
    if (p.status !== "active") continue
    if (!acceptsPartnerWork(p.accepts_partner_work, rateCount.get(p.id) ?? 0)) continue
    open.set(p.id, { id: p.id, name: p.name, handle: p.handle, country_code: p.country_code ?? null })
  }
  return open
}

export const searchMakers = async (
  container: Container,
  callerPartnerId: string,
  input: CapabilitySearchInput
): Promise<MakerMatch[]> => {
  const limit = Math.min(input.limit ?? 20, 50)
  // With a technique, material only RANKS makers (#2732): the producer brings
  // the cloth, so a maker whose samples never named "Kala cotton" can still
  // stitch it. As a filter, any free text hid every maker.
  const materialRanksOnly = !!(input.technique && input.material)
  // The product too: it decides which of a maker's rates is shown, not who can do the work.
  const productRanksOnly = !!(input.technique && input.product_type)
  const searchInput = {
    ...input,
    ...(materialRanksOnly ? { material: undefined } : {}),
    ...(productRanksOnly ? { product_type: undefined, rates_for_product: input.product_type } : {}),
  }
  const found = (await searchCapabilities(container, { ...searchInput, limit: 200 })).filter(
    (m) => m.partner.id !== callerPartnerId
  )
  // The ask may list several materials ("Kala cotton, Cotton thread").
  const needles = (input.material ?? "").toLowerCase().split(",").map((n) => n.trim()).filter(Boolean)
  const worksWithMaterial = (m: PartnerMatch) =>
    m.evidence.some((e) => {
      const has = (e.material ?? "").toLowerCase()
      return !!has && needles.some((n) => has.includes(n) || n.includes(has))
    })
  const showsProduct = (m: PartnerMatch) => m.evidence.some((e) => sameProduct(e.product_type, input.product_type))
  const fits = (m: PartnerMatch) => Number(materialRanksOnly && worksWithMaterial(m)) + Number(productRanksOnly && showsProduct(m))
  const matches = [...found].sort((a, b) => fits(b) - fits(a))
  const open = await openMakers(container, matches.map((m) => m.partner.id))
  const kept = matches.filter((m) => open.has(m.partner.id)).slice(0, limit)
  if (!kept.length) return []

  const service = container.resolve(PARTNER_CAPABILITY_MODULE)

  // Without a technique the search attaches no rates; show the maker's whole
  // card so the producer still sees prices.
  if (!input.technique) {
    const all = await service.listPartnerCapabilityRates(
      { partner_id: kept.map((m) => m.partner.id), ...PUBLIC_CARD },
      { take: kept.length * 50, order: { observed_at: "DESC" } }
    )
    const shown = await ratesForProduct(container, all as any[], input.product_type)
    for (const m of kept) {
      m.rates = shown
        .filter((r) => r.partner_id === m.partner.id)
        .map((r) => ({
          id: r.id,
          kind: null,
          technique: r.technique,
          unit: r.unit,
          min_qty: r.min_qty ?? null,
          max_qty: r.max_qty ?? null,
          currency_code: r.currency_code,
          price_low: Number(r.price_low),
          price_high: r.price_high == null ? null : Number(r.price_high),
          setup_fee: r.setup_fee == null ? null : Number(r.setup_fee),
          lead_days: r.lead_days ?? null,
          tax_basis: r.tax_basis,
          source: r.source,
          status: r.status,
          observed_at: new Date(r.observed_at).toISOString(),
          stale: false,
          fits_quantity:
            input.quantity == null ||
            ((r.min_qty == null || input.quantity >= r.min_qty) && (r.max_qty == null || input.quantity <= r.max_qty)),
        }))
    }
  }

  // Photos for the evidence the producer will judge by.
  const sampleIds = kept.flatMap((m) => m.evidence.slice(0, MAX_SAMPLES_PER_MAKER).map((e) => e.id))
  const samples = sampleIds.length
    ? await service.listPartnerCapabilitySamples({ id: sampleIds }, { take: sampleIds.length })
    : []
  const withMedia = await attachCapabilityMedia(container, samples)
  const mediaBySample = new Map<string, { id: string; url: string }[]>(
    (withMedia as any[]).map((s) => [
      s.id,
      (s.media ?? []).slice(0, MAX_PHOTOS_PER_SAMPLE).map((x: any) => ({ id: x.id, url: x.url })),
    ])
  )

  return kept.map((m) => {
    const rates = m.rates.filter((r) => r.status === "confirmed" && isPublicCard(r))
    return {
      partner: open.get(m.partner.id)!,
      evidence: m.evidence.slice(0, MAX_SAMPLES_PER_MAKER).map((e) => ({ ...e, media: mediaBySample.get(e.id) ?? [] })),
      rates,
      needs_rate: !rates.some((r) => r.fits_quantity),
    }
  })
}

/**
 * Guard for anything that hands work to a maker: they must exist, be someone
 * else, be active and take work from other partners. Throws a clear 400.
 */
export const assertMakerOpen = async (
  container: Container,
  callerPartnerId: string,
  makerId: string
): Promise<void> => {
  if (makerId === callerPartnerId) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "You cannot send work to yourself as the maker")
  }
  const open = await openMakers(container, [makerId])
  if (!open.has(makerId)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "That partner is not taking work from other partners. Choose a maker from the search."
    )
  }
}
