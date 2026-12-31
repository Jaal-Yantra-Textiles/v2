/**
 * #2949 / #3027 — the GST number of whoever pays the freight on a Delhivery B2B
 * "to-pay" booking (`freight_mode: "fod"`, the consignee pays on delivery).
 *
 * CONFIRMED LIVE 2026-12-23: Delhivery refuses a to-pay booking with "Either
 * PAN or GSTIN must be provided in the billing address", and reads the GSTIN
 * only under the key `gst_number` (`gstin` is not accepted). The adapter
 * refuses before sending when neither is there; this fills it in from our own
 * records when the operator did not type one.
 *
 * On a to-pay booking the CONSIGNEE pays, so the GSTIN is the destination's:
 *  - a location one partner owns (partner -> stock location link): that
 *    partner's own `tax_id`, when it is a GST number;
 *  - a location no partner owns (ours): JYT's GSTIN, from the admin-managed
 *    `platform_tax_identity` table (India row).
 *
 *  - a CUSTOMER (a production run's goods sent straight to an order's buyer,
 *    #2949 founder 2026-12-25): the buyer's own GSTIN, when they are a
 *    business with one on the order or their customer record
 *    (`resolveBuyerType`).
 *
 * 🔴 It never borrows: a partner's location with no GSTIN on the partner does
 * NOT fall back to JYT's, and neither does a customer. Billing someone else's
 * freight to our GSTIN would be a false declaration. That case comes back
 * with a reason, and the booking is refused with it.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import partnerStockLocationLink from "../../../links/partner-stock-location"
import { resolvePlatformTaxIdForCountry } from "../seller-tax-id"
import { normalizeGstNumber, normalizePan } from "./adapter"

export type PayerGst =
  | { gst_number: string; source: "partner" | "platform" | "customer"; payer: string }
  | { gst_number: null; reason: string }

/** The buyer when the consignee is a customer (see `resolveBuyerType`). */
export type CustomerConsignee = {
  type: "business" | "individual"
  gstin?: string | null
  company_name?: string | null
  /** "#5024", for the reason text. */
  order_label?: string | null
}

type Billing = { gst_number?: string | null; pan?: string | null; [k: string]: any }

/** PURE. Does this billing address already carry a usable GST number or PAN? */
export const billingHasPayerTaxId = (billing?: Billing | null): boolean =>
  !!normalizeGstNumber(billing?.gst_number) || !!normalizePan(billing?.pan)

/**
 * PURE. The consignee is a customer: only their own GSTIN will do. An
 * individual has none; a business without one on record is refused. 🔴 Never
 * JYT's, never a partner's.
 */
export function decideCustomerPayerGst(customer: CustomerConsignee): PayerGst {
  const order = customer.order_label ? ` on order ${customer.order_label}` : ""
  if (customer.type !== "business") {
    return {
      gst_number: null,
      reason: `The buyer${order} is an individual (or nobody recorded them as a business), so there is no GST number for them to pay the freight under. Give their PAN in the billing address, or do not use to-pay. If they are a business, set customer_type "business" and their gstin on the order or the customer.`,
    }
  }
  const name = String(customer.company_name ?? "").trim() || "the buyer"
  const gst = normalizeGstNumber(customer.gstin)
  if (gst) return { gst_number: gst, source: "customer", payer: name }
  return {
    gst_number: null,
    reason: `${name}${order} is a business buyer with no valid GST number on record. Add their gstin to the order or the customer, or give their gst_number (or pan) in the billing address.`,
  }
}

/**
 * PURE. The decision, from what was read:
 *  - `customer`: the consignee is an order's buyer (decided from them alone);
 *  - `ownerIds`: the partners linked to the destination location;
 *  - `partner`: that partner's row, when exactly one;
 *  - `platformGst`: JYT's GSTIN for India, if set.
 */
export function decidePayerGst(input: {
  ownerIds: string[]
  partner?: { name?: string | null; tax_id?: string | null } | null
  platformGst?: string | null
  locationName?: string | null
  customer?: CustomerConsignee | null
}): PayerGst {
  // A customer consignee is never "a location no partner owns": it must not
  // reach the JYT branch below.
  if (input.customer) return decideCustomerPayerGst(input.customer)
  const where = input.locationName ? `"${input.locationName}"` : "the destination"
  if (input.ownerIds.length > 1) {
    return {
      gst_number: null,
      reason: `${where} belongs to more than one partner, so who pays the freight is not clear. Give the payer's gst_number (or pan) in the billing address.`,
    }
  }
  if (input.ownerIds.length === 1) {
    const name = String(input.partner?.name ?? "").trim() || "the partner"
    const gst = normalizeGstNumber(input.partner?.tax_id)
    if (gst) return { gst_number: gst, source: "partner", payer: name }
    return {
      gst_number: null,
      reason: `${where} belongs to ${name}, who pays the freight on a to-pay booking, and ${name} has no GST number on their partner profile. Add it to the partner (tax id), or give their gst_number (or pan) in the billing address.`,
    }
  }
  const platform = normalizeGstNumber(input.platformGst)
  if (platform) return { gst_number: platform, source: "platform", payer: "JYT" }
  return {
    gst_number: null,
    reason: `${where} is ours, and no GST number for India is set in the platform tax identities. Add it there, or give gst_number (or pan) in the billing address.`,
  }
}

/**
 * The GST number of the consignee at `locationId`, read from our records.
 * Best-effort on reads: a failed read gives a reason, never a guess.
 */
export async function resolveConsigneeGst(
  container: MedusaContainer,
  location: { id?: string | null; name?: string | null } | null | undefined
): Promise<PayerGst> {
  const locationName = location?.name ?? null
  if (!location?.id) {
    return decidePayerGst({
      ownerIds: [],
      platformGst: await resolvePlatformTaxIdForCountry(container, "IN").catch(() => undefined),
      locationName,
    })
  }
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: links } = await query.graph({
      entity: (partnerStockLocationLink as any).entryPoint,
      fields: ["partner_id", "stock_location_id"],
      filters: { stock_location_id: location.id },
    })
    const ownerIds = Array.from(
      new Set(
        ((links ?? []) as any[]).map((l) => String(l?.partner_id ?? "").trim()).filter(Boolean)
      )
    )
    let partner: { name?: string | null; tax_id?: string | null } | null = null
    if (ownerIds.length === 1) {
      const { data: partners } = await query.graph({
        entity: "partners",
        fields: ["id", "name", "tax_id"],
        filters: { id: ownerIds[0] },
      })
      partner = partners?.[0] ?? null
    }
    const platformGst = ownerIds.length
      ? null
      : await resolvePlatformTaxIdForCountry(container, "IN")
    return decidePayerGst({ ownerIds, partner, platformGst, locationName })
  } catch (e: any) {
    return {
      gst_number: null,
      reason: `Could not read who owns the destination (${e?.message || "read failed"}). Give the payer's gst_number (or pan) in the billing address.`,
    }
  }
}
