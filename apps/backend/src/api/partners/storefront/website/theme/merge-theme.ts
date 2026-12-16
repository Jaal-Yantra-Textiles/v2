/**
 * Apply a theme PATCH to the stored theme — JSON Merge Patch (RFC 7386):
 *
 *   - objects merge recursively: keys the patch leaves out are kept, so the AI
 *     chat / MCP can send `{ hero: { bg_animation } }` and keep `hero.title`;
 *   - arrays and plain values replace (a menu sent with 2 links HAS 2 links);
 *   - `null` REMOVES the key. This is the only way to delete a setting.
 *
 * The result is stored verbatim (WebsiteService.replaceWebsiteTheme), so what
 * this returns is exactly what the shop reads. Shared by the partner theme
 * route, the admin one (#2061) and the style-kit routes (jyt#2636).
 */
export function deepMergeTheme(
  existing: Record<string, any>,
  incoming: Record<string, any>
): Record<string, any> {
  return mergePatch(existing ?? {}, incoming ?? {}) as Record<string, any>
}

const isPlainObject = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v)

function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isPlainObject(patch)) return patch
  const result: Record<string, any> = isPlainObject(target) ? { ...target } : {}
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key]
    else if (value !== undefined) result[key] = mergePatch(result[key], value)
  }
  return result
}

/**
 * Validation strips `null`s (the theme schema's fields are optional, not
 * nullable). Put them back from the raw body so they reach the merge as
 * "remove this key". Only nulls are taken from the raw body; every other
 * value comes from the validated one.
 */
export function withNullRemovals(
  validated: Record<string, any>,
  raw: unknown
): Record<string, any> {
  if (!isPlainObject(raw)) return validated
  const out: Record<string, any> = { ...validated }
  for (const [key, value] of Object.entries(raw)) {
    if (value === null) out[key] = null
    else if (isPlainObject(value) && isPlainObject(out[key])) {
      out[key] = withNullRemovals(out[key], value)
    }
  }
  return out
}

/** Drop `null`s before validation; `withNullRemovals` restores them after. */
export function stripNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value
  if (!isPlainObject(value)) return value
  const out: Record<string, any> = {}
  for (const [k, v] of Object.entries(value)) {
    if (v === null) continue
    out[k] = stripNulls(v)
  }
  return out
}
