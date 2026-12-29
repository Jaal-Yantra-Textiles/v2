import { transformForWhatsApp, WHATSAPP_MAX_IMAGE_BYTES } from "../modules/social-provider/image-transformer"

/** Fields `firstDesignPhoto` reads; pass these to a design query. */
export const DESIGN_PHOTO_FIELDS = ["thumbnail_url", "media_files", "design_files", "moodboard"]

const urlOf = (v: any): string | null => {
  const candidates = typeof v === "string" ? [v] : v && typeof v === "object" ? [v.url, v.image, v.src] : []
  for (const c of candidates) {
    if (typeof c === "string" && /^https:\/\//i.test(c.trim())) return c.trim()
  }
  return null
}

/** PURE. The design's picture: its thumbnail, else the first photo filed on it. */
export function firstDesignPhoto(design: any): string | null {
  if (!design) return null
  const thumb = urlOf(design.thumbnail_url)
  if (thumb) return thumb
  for (const key of ["media_files", "design_files", "moodboard"]) {
    for (const item of Array.isArray(design[key]) ? design[key] : []) {
      const url = urlOf(item)
      if (url) return url
    }
  }
  return null
}

/** We only fetch from our own media store. */
const OUR_HOST = /(^|\.)jaalyantra\.com$/i

/**
 * A picture link WhatsApp will really take, or null.
 *
 * Meta accepts a message with a bad picture and drops the WHOLE message later
 * (131053), so a send that "worked" can reach nobody — 132 reminders went that
 * way (#1279). The resized JPEG is therefore fetched and checked here, before
 * it is sent; anything else means the words go without a picture.
 */
export async function usableWhatsAppPhoto(url: string | null): Promise<string | null> {
  if (!url) return null
  try {
    if (!OUR_HOST.test(new URL(url).hostname)) return null
    const resized = transformForWhatsApp(url)
    const res = await fetch(resized, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const bytes = new Uint8Array(await res.arrayBuffer())
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8
    return isJpeg && bytes.length < WHATSAPP_MAX_IMAGE_BYTES ? resized : null
  } catch {
    return null
  }
}
