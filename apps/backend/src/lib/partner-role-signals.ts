import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_MODULE } from "../modules/designs"
import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { PARTNER_CAPABILITY_MODULE } from "../modules/partner_capability"
import { PARTNER_QUOTE_MODULE } from "../modules/partner-quote"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { sellsDirect } from "./partner-capabilities"

/**
 * #2942 — what a partner actually DOES, read from its records, so every
 * contextual screen (sidebar, dashboard cards, design page, Orders tabs, the
 * Create-order choices, and the iOS / Android apps) decides from one place.
 *
 * Founder (2026-12-19): decide from signals the partner has, never from
 * `workspace_type` (that enum mixes "who they are" with "do they sell
 * direct", #2061). A partner can be several of these at once.
 *
 *  - producer: has things made or buys material — owns a design, bought from
 *    a supplier (inventory order as buyer), asked for a buying request, or
 *    sent a maker an estimate request.
 *  - maker: makes for others — has capability rates or samples, has
 *    production runs, was invited to quote on a buying request, has sent a
 *    quote, or supplies inventory orders (ours or a producer's).
 *  - sells_direct: has its own JYT store (same test as `sellsDirect()`).
 *  - dropship_listed: listed as a maker who ships for other sellers.
 *
 * Every read is "is there at least one" (take 1, id only), scoped by this
 * partner's id at the query.
 */
export type PartnerRoleSignals = {
  producer: boolean
  maker: boolean
  sells_direct: boolean
  dropship_listed: boolean
  /** Owns designs, makes designs, or has production runs. */
  has_design_work: boolean
}

type PartnerLike = {
  id: string
  vercel_linked?: boolean | null
  storefront_domain?: string | null
  dropship_listed?: boolean | null
}

const ONE = { take: 1, select: ["id"] }

/** True when the list call finds a row; a module that fails reads as false. */
const any = async (fn: () => Promise<unknown[] | undefined>): Promise<boolean> => {
  try {
    const rows = await fn()
    return Array.isArray(rows) && rows.length > 0
  } catch {
    return false
  }
}

export async function readPartnerRoleSignals(
  scope: any,
  partner: PartnerLike
): Promise<PartnerRoleSignals> {
  const id = partner.id
  const design: any = scope.resolve(DESIGN_MODULE)
  const inquiry: any = scope.resolve(DESIGN_INQUIRY_MODULE)
  const inventory: any = scope.resolve(ORDER_INVENTORY_MODULE)
  const capability: any = scope.resolve(PARTNER_CAPABILITY_MODULE)
  const quote: any = scope.resolve(PARTNER_QUOTE_MODULE)
  const runs: any = scope.resolve(PRODUCTION_RUNS_MODULE)
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)

  const [
    ownsDesign,
    boughtMaterial,
    askedBuyingRequest,
    askedEstimate,
    hasRates,
    hasSamples,
    hasRuns,
    invitedToQuote,
    sentQuote,
    suppliesProducer,
    linked,
  ] = await Promise.all([
    any(() => design.listDesigns({ owner_partner_id: id }, ONE)),
    any(() => inventory.listInventoryOrders({ buyer_partner_id: id }, ONE)),
    any(() => quote.listPartnerQuoteEnquiries({ buyer_partner_id: id }, ONE)),
    any(() => inquiry.listDesignInquiries({ requested_by_partner_id: id }, ONE)),
    any(() => capability.listPartnerCapabilityRates({ partner_id: id }, ONE)),
    any(() => capability.listPartnerCapabilitySamples({ partner_id: id }, ONE)),
    any(() => runs.listProductionRuns({ partner_id: id }, ONE)),
    any(() => quote.listPartnerQuoteEnquirySuppliers({ supplier_partner_id: id }, ONE)),
    any(() => quote.listPartnerQuotes({ partner_id: id }, ONE)),
    any(() => inventory.listInventoryOrders({ supplier_partner_id: id }, ONE)),
    // Our own inventory orders to a supplier, and designs a partner makes,
    // are links rather than columns.
    query
      .graph({
        entity: "partner",
        fields: ["id", "inventory_orders.id", "designs.id"],
        filters: { id },
      })
      .then((r: any) => r?.data?.[0] ?? null)
      .catch(() => null),
  ])

  const linkedInventory: any[] = linked?.inventory_orders ?? []
  const linkedDesigns: any[] = linked?.designs ?? []

  const producer = ownsDesign || boughtMaterial || askedBuyingRequest || askedEstimate
  const maker =
    hasRates ||
    hasSamples ||
    hasRuns ||
    invitedToQuote ||
    sentQuote ||
    suppliesProducer ||
    // A linked inventory order this partner did not buy is one it supplies.
    (linkedInventory.length > 0 && !boughtMaterial) ||
    linkedDesigns.length > 0

  return {
    producer,
    maker,
    sells_direct: sellsDirect(partner as any),
    dropship_listed: partner.dropship_listed === true,
    has_design_work: ownsDesign || hasRuns || linkedDesigns.length > 0,
  }
}
