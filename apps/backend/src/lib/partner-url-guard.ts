/**
 * Partner-sent addresses must be files in our own storage (#3131 follow-up).
 *
 * #3136 closed this on POST /partners/media. The same hole stayed open on the
 * other partner writes that store an address someone else later renders:
 * design / run media attach, storefront theme images and payment documents.
 *
 * Rule: a NEW address must pass `isOwnStorageUrl` (https, our bucket / CDN).
 * An address ALREADY saved on that record is kept as it is, so a partner can
 * still re-send or pick as thumbnail an image staff put there from elsewhere,
 * and an old theme with an outside image still saves.
 */
import { MedusaError } from "@medusajs/framework/utils"

import { isOwnStorageUrl } from "./own-storage-url"

export const OWN_STORAGE_URL_MESSAGE =
  "must be the address our upload routes returned (a file in our storage)"

/** PURE: own storage, or one of the addresses already on the record. */
export function isAllowedPartnerUrl(raw: unknown, existing: Iterable<string> = []): boolean {
  if (typeof raw !== "string") return false
  for (const e of existing) if (e === raw) return true
  return isOwnStorageUrl(raw)
}

/** Addresses already on a design: its media files and its thumbnail. */
export function designUrls(design: any): Set<string> {
  const out = new Set<string>()
  for (const m of Array.isArray(design?.media_files) ? design.media_files : []) {
    if (typeof m?.url === "string") out.add(m.url)
  }
  if (typeof design?.thumbnail_url === "string") out.add(design.thumbnail_url)
  if (typeof design?.metadata?.thumbnail === "string") out.add(design.metadata.thumbnail)
  return out
}

/**
 * Media attach (design or run): every file url, and a metadata.thumbnail if
 * sent, must be own storage or already on the design. Throws INVALID_DATA.
 */
export function assertAttachableMedia(
  files: Array<{ url: string }>,
  metadata: Record<string, unknown> | undefined,
  design: any
): void {
  const existing = designUrls(design)
  const bad = files.map((f) => f.url).filter((u) => !isAllowedPartnerUrl(u, existing))
  const thumb = metadata?.thumbnail
  if (thumb !== undefined && thumb !== null && !isAllowedPartnerUrl(thumb, existing)) bad.push(String(thumb))
  if (bad.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `media url ${OWN_STORAGE_URL_MESSAGE}: ${bad.slice(0, 3).join(", ")}`
    )
  }
}

/** Theme keys that hold an image address. */
export const THEME_IMAGE_KEYS = new Set([
  "logo_url",
  "favicon_url",
  "image_url",
  "background_image_url",
  "avatar_url",
])

function collectThemeImages(node: unknown, path: string, out: Array<{ path: string; value: string }>) {
  if (Array.isArray(node)) {
    node.forEach((v, i) => collectThemeImages(v, `${path}[${i}]`, out))
    return
  }
  if (!node || typeof node !== "object") return
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const p = path ? `${path}.${k}` : k
    if (THEME_IMAGE_KEYS.has(k) && typeof v === "string") out.push({ path: p, value: v })
    else collectThemeImages(v, p, out)
  }
}

/**
 * PURE: theme image fields that are not allowed. Allowed: empty, own storage,
 * a root-relative path on the store's own site ("/favicon.ico", never "//x"),
 * or a value already somewhere in the saved theme.
 */
export function themeImageProblems(incoming: unknown, existing: unknown): string[] {
  const saved: Array<{ path: string; value: string }> = []
  collectThemeImages(existing, "", saved)
  const savedValues = new Set(saved.map((s) => s.value))
  const sent: Array<{ path: string; value: string }> = []
  collectThemeImages(incoming, "", sent)
  return sent
    .filter(({ value }) => {
      const v = value.trim()
      if (!v) return false
      if (savedValues.has(value)) return false
      if (/^\/(?![/\\])[^\s]*$/.test(v) && !v.includes("..")) return false
      return !isOwnStorageUrl(v)
    })
    .map(({ path }) => path)
}
