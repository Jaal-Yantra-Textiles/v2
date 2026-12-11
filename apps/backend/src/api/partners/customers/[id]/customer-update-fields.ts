import { MedusaError } from "@medusajs/framework/utils"

/**
 * A customer row is SHARED: one platform customer can be adopted by several
 * partner stores (store ↔ customer link). So a partner edit may only touch
 * plain profile fields, and metadata lives in a per-partner namespace that no
 * other store can see or overwrite (2026-12-11 ownership audit).
 */

export const PARTNER_CUSTOMER_EDITABLE_FIELDS = [
  "first_name",
  "last_name",
  "phone",
  "company_name",
] as const

/** Where each partner's customer metadata lives inside `customer.metadata`. */
export const PARTNER_METADATA_KEY = "partner_metadata"

type Metadata = Record<string, any> | null | undefined

/** This partner's slice of a customer's metadata (never anyone else's). */
export const partnerCustomerMetadata = (
  metadata: Metadata,
  partnerId: string
): Record<string, any> => {
  const ns = (metadata as any)?.[PARTNER_METADATA_KEY]?.[partnerId]
  return ns && typeof ns === "object" && !Array.isArray(ns) ? { ...ns } : {}
}

/**
 * PURE: apply a metadata-form patch to this partner's namespace only.
 * Follows the Medusa metadata-form contract: `null` clears the whole
 * (namespaced) object, a key set to "" is removed, anything else is set.
 * Returns the full metadata object to write back.
 */
export const mergePartnerCustomerMetadata = (
  current: Metadata,
  partnerId: string,
  patch: Record<string, any> | null
): Record<string, any> => {
  const base = { ...((current as Record<string, any>) || {}) }
  const allNs = { ...((base[PARTNER_METADATA_KEY] as Record<string, any>) || {}) }

  let ns: Record<string, any> = patch === null ? {} : partnerCustomerMetadata(current, partnerId)
  if (patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (value === "") delete ns[key]
      else ns[key] = value
    }
  }

  if (Object.keys(ns).length) allNs[partnerId] = ns
  else delete allNs[partnerId]

  if (Object.keys(allNs).length) base[PARTNER_METADATA_KEY] = allNs
  else delete base[PARTNER_METADATA_KEY]
  return base
}

/**
 * PURE: turn a partner's update body into the update the shared row may take.
 *  - only `PARTNER_CUSTOMER_EDITABLE_FIELDS` pass;
 *  - `email` is the shared identity — an unchanged value (the edit form always
 *    re-sends it) is ignored, a changed one is refused;
 *  - `metadata` is merged into this partner's namespace;
 *  - everything else (groups, addresses, has_account, …) is dropped.
 */
export const partnerCustomerUpdate = (
  body: Record<string, any> | null | undefined,
  current: { email?: string | null; metadata?: Metadata },
  partnerId: string
): Record<string, any> => {
  const input = body || {}
  const update: Record<string, any> = {}

  for (const field of PARTNER_CUSTOMER_EDITABLE_FIELDS) {
    if (input[field] !== undefined) update[field] = input[field]
  }

  if (input.email !== undefined && input.email !== null) {
    const next = String(input.email).trim().toLowerCase()
    const prev = String(current.email ?? "").trim().toLowerCase()
    if (next !== prev) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "A customer's email is shared across stores and can't be changed from a partner store"
      )
    }
  }

  const meta = input.metadata
  if (meta === null || (meta && typeof meta === "object" && !Array.isArray(meta))) {
    update.metadata = mergePartnerCustomerMetadata(current.metadata, partnerId, meta)
  }

  return update
}

/** What a partner sees: the customer, with only their own metadata slice. */
export const presentCustomerForPartner = <T extends { metadata?: Metadata }>(
  customer: T,
  partnerId: string
): T => ({
  ...customer,
  metadata: partnerCustomerMetadata(customer?.metadata, partnerId),
})
