/**
 * Product types are shared catalogue vocabulary (every store's products point
 * at them). Partners may read all of them and create new ones; they may only
 * change or delete a type they created, stamped `metadata.partner_id`.
 */
export const PRODUCT_TYPE_OWNER_KEY = "partner_id"

/** PURE: may this partner change / delete the type? Only one they created. */
export const partnerOwnsProductType = (
  type: { metadata?: Record<string, unknown> | null } | null | undefined,
  partnerId: string
): boolean => {
  if (!type || !partnerId) return false
  return (type.metadata || {})[PRODUCT_TYPE_OWNER_KEY] === partnerId
}

/**
 * PURE: the create/update input from a request body — `value` and
 * `metadata` only, with the owner stamp forced to the caller (it can't be
 * removed or re-pointed by the body).
 */
export const buildPartnerProductTypeInput = (
  body: Record<string, any> | null | undefined,
  partnerId: string,
  existingMetadata?: Record<string, unknown> | null
): { value?: string; metadata: Record<string, unknown> } => {
  const out: { value?: string; metadata: Record<string, unknown> } = {
    metadata: { ...(existingMetadata || {}) },
  }
  if (body && typeof body.value === "string") out.value = body.value
  if (body?.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)) {
    out.metadata = { ...out.metadata, ...body.metadata }
  }
  out.metadata[PRODUCT_TYPE_OWNER_KEY] = partnerId
  return out
}
