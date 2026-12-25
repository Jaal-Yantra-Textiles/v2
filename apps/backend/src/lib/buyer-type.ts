import { normalizeGstin } from "../modules/partner/tax-id-lib"

/**
 * #2949 (founder 2026-12-25): is the buyer of an order a business or an
 * individual? It decides the courier lane when a production run's goods go
 * straight to that buyer: a business goes B2B, an individual goes by weight.
 *
 * The keys are the ones partner draft orders already write
 * (`draftBuyerMetadata` / `ensureStoreCustomer` in `partner-draft-orders.ts`):
 *   metadata.customer_type  "individual" | "business"
 *   metadata.company_name
 *   metadata.gstin
 * on the ORDER, and the same keys on the CUSTOMER record. Staff set them with
 * the ordinary admin updates (POST /admin/orders/:id, POST /admin/customers/:id
 * with `metadata`; Medusa merges metadata on update).
 *
 * Precedence:
 *  1. the order's `customer_type` (this sale's buyer, as recorded on the sale);
 *  2. the customer record's `customer_type`;
 *  3. no type recorded anywhere: a company name means a business (founder
 *     2026-12-25, "company name counts as company"; the same default partner
 *     draft orders use). The order's `metadata.company_name` first, then the
 *     customer record (`metadata.company_name`, then its `company_name`).
 *     An explicit "individual" on either still wins over a company name;
 *  4. otherwise individual (founder: "default when unknown = individual").
 *
 * A business's GSTIN and company name come from the source that said
 * "business". When the ORDER says business but carries no GSTIN, the
 * customer record's is used only if that record ALSO says business: it is the
 * same buyer. Nothing here ever reaches for anyone else's GSTIN (JYT's, a
 * partner's).
 *
 * A malformed GSTIN is not a GSTIN: it is left out and reported in
 * `invalid_gstin`, so the screen can say "fix this" instead of booking on it.
 */

export type BuyerType = "business" | "individual"

export type ResolvedBuyer = {
  type: BuyerType
  /** Valid GSTIN only. */
  gstin?: string
  company_name?: string
  /** Where `type` came from. */
  source: "order" | "customer" | "default"
  /** True when no type was recorded and a company name made it a business. */
  inferred_from_company_name?: boolean
  /** A GSTIN was recorded but does not have the GSTIN shape. */
  invalid_gstin?: string
}

type WithMetadata = { metadata?: Record<string, unknown> | null } | null | undefined
type CustomerRow = (WithMetadata & { company_name?: string | null }) | null | undefined

const text = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined
  const t = v.trim()
  return t || undefined
}

const typeOf = (row: WithMetadata): BuyerType | undefined => {
  const v = text(row?.metadata?.customer_type)?.toLowerCase()
  return v === "business" || v === "individual" ? v : undefined
}

/** PURE. Who the buyer is, from the order and its customer record. */
export function resolveBuyerType(order: WithMetadata, customer?: CustomerRow): ResolvedBuyer {
  const orderType = typeOf(order)
  const customerType = typeOf(customer)

  if (orderType === "individual") return { type: "individual", source: "order" }
  if (!orderType && customerType === "individual") {
    return { type: "individual", source: "customer" }
  }
  if (!orderType && !customerType) {
    // Nobody typed the buyer: a company name makes them a business.
    const orderCompany = text(order?.metadata?.company_name)
    const customerCompany =
      text(customer?.metadata?.company_name) ?? text(customer?.company_name)
    if (!orderCompany && !customerCompany) return { type: "individual", source: "default" }
    return collectBusiness(
      {
        type: "business",
        source: orderCompany ? "order" : "customer",
        inferred_from_company_name: true,
      },
      [order, customer],
      customer
    )
  }

  // A business. Its facts come from the source that said so, then (for an
  // order that said so) the same buyer's customer record when it agrees.
  const sources: WithMetadata[] =
    orderType === "business"
      ? customerType === "business"
        ? [order, customer]
        : [order]
      : [customer]

  return collectBusiness(
    { type: "business", source: orderType === "business" ? "order" : "customer" },
    sources,
    customer
  )
}

/** A business's GSTIN and company name, from `sources` in order. */
function collectBusiness(
  out: ResolvedBuyer,
  sources: WithMetadata[],
  customer: CustomerRow
): ResolvedBuyer {
  for (const row of sources) {
    const raw = text(row?.metadata?.gstin)
    if (raw && !out.gstin) {
      const gstin = normalizeGstin(raw)
      if (gstin) out.gstin = gstin
      else if (!out.invalid_gstin) out.invalid_gstin = raw
    }
    if (!out.company_name) out.company_name = text(row?.metadata?.company_name)
  }
  if (out.gstin) delete out.invalid_gstin
  if (!out.company_name) out.company_name = text(customer?.company_name)
  if (!out.company_name) delete out.company_name
  return out
}
