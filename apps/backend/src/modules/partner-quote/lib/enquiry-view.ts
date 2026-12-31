import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from ".."
import {
  enquiryRoleFor,
  pickPartnerContact,
  quotePaymentState,
  shapeEnquiry,
  shapeQuoteSummary,
  supplierQuoteProblem,
  type EnquiryRole,
  type EnquiryRow,
  type EnquiryView,
  type PartnerRef,
  type QuoteSummary,
} from "./enquiry"
import { withDepositDates } from "./deposit-clock"
import { effectiveQuoteStatus } from "./token"
import { partnerStorefrontOrigin } from "../../../lib/carts/recovery-link"

/**
 * Producer enquiries (#2856) — the READS behind every enquiry response.
 *
 * The rules live in `enquiry.ts`; this file only fetches rows for them. One
 * loader for admin and partner surfaces, so the two cannot form different
 * opinions about who sees what.
 */

export type EnquiryAudience = "admin" | EnquiryRole

export const ENQUIRY_RELATIONS = ["suppliers", "lines", "deposits"]

export async function retrieveEnquiryRow(scope: any, id: string): Promise<EnquiryRow | null> {
  const service: any = scope.resolve(PARTNER_QUOTE_MODULE)
  const rows = await service.listPartnerQuoteEnquiries({ id }, { relations: ENQUIRY_RELATIONS, take: 1 })
  return (rows?.[0] as EnquiryRow) ?? null
}

/**
 * The enquiry as THIS partner may see it, plus their role — or null when they
 * are neither buyer nor supplier (the caller answers 404, never 403).
 */
export async function retrieveEnquiryForPartner(
  scope: any,
  id: string,
  partnerId: string
): Promise<{ row: EnquiryRow; role: EnquiryRole } | null> {
  const row = await retrieveEnquiryRow(scope, id)
  if (!row) return null
  const role = enquiryRoleFor(row, partnerId)
  if (!role) return null
  return { row, role }
}

type LoadedPartner = PartnerRef & { has_storefront: boolean }

async function loadPartners(scope: any, ids: string[]): Promise<Map<string, LoadedPartner>> {
  const out = new Map<string, LoadedPartner>()
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return out
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "handle", "storefront_domain", "custom_domain", "custom_domain_verified"],
    filters: { id: unique },
  })
  for (const p of (data ?? []) as any[]) {
    out.set(p.id, {
      id: p.id,
      name: p.name ?? null,
      handle: p.handle ?? null,
      // The same rule the checkout link uses to pick the supplier's host.
      has_storefront: Boolean(partnerStorefrontOrigin(p)),
    })
  }
  return out
}

/** Accepted carts' metadata, for the "payment link sent" stamps. */
async function loadCartMetadata(scope: any, cartIds: string[]): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>()
  const unique = [...new Set(cartIds.filter(Boolean))]
  if (!unique.length) return out
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "metadata"],
    filters: { id: unique },
  })
  for (const c of (data ?? []) as any[]) out.set(c.id, (c.metadata ?? {}) as Record<string, unknown>)
  return out
}

async function loadVariants(scope: any, variantIds: string[]) {
  const out = new Map<
    string,
    { product_title: string | null; variant_title: string | null; thumbnail: string | null; product_id: string | null }
  >()
  const unique = [...new Set(variantIds.filter(Boolean))]
  if (!unique.length) return out
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_variant",
    fields: ["id", "title", "product_id", "product.title", "product.thumbnail"],
    filters: { id: unique },
    // A soft-deleted variant still has a name worth showing on an old quote.
    withDeleted: true,
  })
  for (const v of (data ?? []) as any[]) {
    out.set(v.id, {
      product_title: v.product?.title ?? null,
      variant_title: v.title ?? null,
      thumbnail: v.product?.thumbnail ?? null,
      product_id: v.product_id ?? null,
    })
  }
  return out
}

/**
 * The quotes to show, already scoped at the QUERY — a supplier's read never
 * loads another supplier's quote in the first place, so no later filter has to
 * be the only thing standing between them.
 */
async function loadQuotes(
  scope: any,
  enquiryIds: string[],
  audience: EnquiryAudience,
  viewerPartnerId: string | null
): Promise<Map<string, any[]>> {
  const byEnquiry = new Map<string, any[]>()
  if (!enquiryIds.length) return byEnquiry
  const service: any = scope.resolve(PARTNER_QUOTE_MODULE)

  const filters: Record<string, unknown> = { enquiry_id: enquiryIds }
  if (audience === "supplier") {
    if (!viewerPartnerId) return byEnquiry
    filters.partner_id = viewerPartnerId
  }
  const quotes: any[] = await service.listPartnerQuotes(filters, {
    relations: ["lines"],
    order: { created_at: "DESC" },
  })
  for (const q of quotes ?? []) {
    // A draft is the supplier's work in progress, not an offer to anyone.
    if (q.status === "draft") continue
    const list = byEnquiry.get(q.enquiry_id) ?? []
    list.push(q)
    byEnquiry.set(q.enquiry_id, list)
  }
  return byEnquiry
}

/** Many enquiries → views, with every read batched. */
export async function buildEnquiryViews(
  scope: any,
  rows: EnquiryRow[],
  audience: EnquiryAudience,
  viewerPartnerId: string | null = null
): Promise<EnquiryView[]> {
  if (!rows.length) return []
  rows = await withDepositDates(scope, rows)

  const quotesByEnquiry = await loadQuotes(
    scope,
    rows.map((r) => r.id),
    audience,
    viewerPartnerId
  )
  const allQuotes = [...quotesByEnquiry.values()].flat()

  const partnerIds: string[] = []
  for (const r of rows) {
    if (r.buyer_partner_id) partnerIds.push(r.buyer_partner_id)
    for (const s of r.suppliers ?? []) {
      // A supplier never needs the other suppliers' names — don't even read them.
      if (audience !== "supplier" || s.supplier_partner_id === viewerPartnerId) {
        partnerIds.push(s.supplier_partner_id)
      }
    }
  }
  for (const q of allQuotes) partnerIds.push(q.partner_id)

  const [partners, variants, carts] = await Promise.all([
    loadPartners(scope, partnerIds),
    loadVariants(
      scope,
      allQuotes.flatMap((q) => ((q.lines ?? []) as any[]).map((l) => l.variant_id))
    ),
    loadCartMetadata(
      scope,
      allQuotes.map((q) => q.accepted_cart_id).filter(Boolean)
    ),
  ])

  const now = new Date()
  return rows.map((row) => {
    const quotes: QuoteSummary[] = (quotesByEnquiry.get(row.id) ?? []).map((q) =>
      shapeQuoteSummary(q, {
        status: effectiveQuoteStatus(q, now),
        supplierName: partners.get(q.partner_id)?.name ?? null,
        payment: quotePaymentState({
          acceptedCartId: q.accepted_cart_id,
          supplierHasStorefront: partners.get(q.partner_id)?.has_storefront ?? false,
          cartMetadata: q.accepted_cart_id ? carts.get(q.accepted_cart_id) ?? null : null,
        }),
        variants,
      })
    )
    return shapeEnquiry(row, { audience, viewerPartnerId, partners, quotes })
  })
}

export async function buildEnquiryView(
  scope: any,
  row: EnquiryRow,
  audience: EnquiryAudience,
  viewerPartnerId: string | null = null
): Promise<EnquiryView> {
  const [view] = await buildEnquiryViews(scope, [row], audience, viewerPartnerId)
  return view
}

/** Paging params, clamped the same way the quote-brief list clamps them. */
export function enquiryPaging(q: Record<string, unknown>): { take: number; skip: number } {
  const take = Math.min(Math.max(Number(q.limit) || 20, 1), 100)
  const skip = Math.max(Number(q.offset) || 0, 0)
  return { take, skip }
}

/**
 * The preflight for a supplier quoting FROM an enquiry (#2856). Runs before
 * the mint, so a refusal costs nothing — no customer, no price list.
 *
 * 🔴 Neither buyer nor supplier → NOT_FOUND. The producer itself → refused:
 * it can't quote its own enquiry.
 *
 * Returns the producer's contact, which defaults the quote's buyer email/name.
 * A request from a shop has no producer: the buyer is on the request itself.
 */
export async function resolveSupplierQuoteEnquiry(
  scope: any,
  enquiryId: string,
  partnerId: string
): Promise<{ enquiry: EnquiryRow; buyer: { email: string | null; name: string | null; company: string | null } }> {
  const found = await retrieveEnquiryForPartner(scope, enquiryId, partnerId)
  if (!found) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
  if (found.role !== "supplier") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You can't quote on your own enquiry.")
  }
  const mine = (found.row.suppliers ?? []).find((s) => s.supplier_partner_id === partnerId) ?? null
  const problem = supplierQuoteProblem(found.row, mine)
  if (problem) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, problem)

  // A null filter would match every partner.
  if (!found.row.buyer_partner_id) {
    return { enquiry: found.row, buyer: { email: null, name: null, company: null } }
  }
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "admins.email", "admins.role", "admins.first_name", "admins.last_name"],
    filters: { id: found.row.buyer_partner_id },
  })
  const producer = (data ?? [])[0] as any
  const contact = pickPartnerContact(producer)
  return {
    enquiry: found.row,
    buyer: { email: contact.email, name: contact.name, company: producer?.name ?? null },
  }
}
