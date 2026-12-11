/**
 * Shipping option types are platform-wide rows (Standard, Express, ...) that
 * every store's shipping options point at. Partners may read the shared ones
 * and create their own; they may only change or delete types THEY created.
 *
 * Medusa's `shipping_option_type` model has NO metadata column, so ownership
 * is carried in the stored `code`: `partner:<partner_id>:<code>`. Responses
 * to the owning partner strip that prefix, so the partner sees the code they
 * typed. Types created before this rule carry no prefix and count as shared
 * (read-only) — an admin can still edit them.
 */
export const PARTNER_TYPE_CODE_PREFIX = "partner:"

export const ownerCodePrefix = (partnerId: string) =>
  `${PARTNER_TYPE_CODE_PREFIX}${partnerId}:`

/** PURE: the partner id stamped into a stored code, or null when shared. */
export const shippingOptionTypeOwner = (code: string | null | undefined): string | null => {
  if (!code || !code.startsWith(PARTNER_TYPE_CODE_PREFIX)) return null
  const rest = code.slice(PARTNER_TYPE_CODE_PREFIX.length)
  const sep = rest.indexOf(":")
  if (sep <= 0) return null
  return rest.slice(0, sep)
}

/** PURE: may this partner see the type? Shared ones and their own. */
export const partnerCanSeeShippingOptionType = (
  type: { code?: string | null } | null | undefined,
  partnerId: string
): boolean => {
  if (!type || !partnerId) return false
  const owner = shippingOptionTypeOwner(type.code)
  return owner === null || owner === partnerId
}

/** PURE: may this partner change / delete the type? Only one they created. */
export const partnerOwnsShippingOptionType = (
  type: { code?: string | null } | null | undefined,
  partnerId: string
): boolean => {
  if (!type || !partnerId) return false
  return shippingOptionTypeOwner(type.code) === partnerId
}

/** PURE: the code to store for a partner-typed code (idempotent). */
export const stampOwnerCode = (code: string, partnerId: string): string => {
  const prefix = ownerCodePrefix(partnerId)
  const bare = code.startsWith(prefix) ? code.slice(prefix.length) : code
  return `${prefix}${bare}`
}

/** PURE: what the partner sees — their own prefix stripped. */
export const presentShippingOptionType = <T extends { code?: string | null }>(
  type: T,
  partnerId: string
): T => {
  const prefix = ownerCodePrefix(partnerId)
  if (type?.code && type.code.startsWith(prefix)) {
    return { ...type, code: type.code.slice(prefix.length) }
  }
  return type
}

/** PURE: only label / code / description from a request body. */
export const pickShippingOptionTypeFields = (
  body: Record<string, any> | null | undefined
): { label?: string; code?: string; description?: string | null } => {
  const out: { label?: string; code?: string; description?: string | null } = {}
  if (!body) return out
  if (typeof body.label === "string") out.label = body.label
  if (typeof body.code === "string") out.code = body.code
  if (typeof body.description === "string" || body.description === null) {
    out.description = body.description
  }
  return out
}
