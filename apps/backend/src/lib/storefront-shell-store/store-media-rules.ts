/**
 * The rules a picture must meet to go into a store's media (#3033). No
 * imports beyond the error type: safe to load anywhere, and unit-tested.
 */
import { MedusaError } from "@medusajs/framework/utils"

export const STORE_MEDIA_MIME = /^image\/(jpeg|jpg|png|webp|gif)$/i
export const STORE_MEDIA_MAX_FILES = 10
export const STORE_MEDIA_MAX_BYTES = 10 * 1024 * 1024

/** Refuses anything that is not a web image. Names the files it refused. */
export function assertStoreImages(files: Array<{ filename: string; mimeType: string }>): void {
  if (!files.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "No files were uploaded")
  if (files.length > STORE_MEDIA_MAX_FILES) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Too many files in one request (max ${STORE_MEDIA_MAX_FILES}).`)
  }
  const rejected = files.filter((f) => !STORE_MEDIA_MIME.test(f.mimeType || ""))
  if (rejected.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Only JPEG, PNG, WebP or GIF images can be used in a store. Rejected: ${rejected
        .map((f) => `${f.filename} (${f.mimeType || "unknown type"})`)
        .join(", ")}`
    )
  }
}

/** A file name for an image fetched from an address: the last path part, or `image.<type>`. */
export function importedFileName(url: string, mimeType: string, name?: string | null): string {
  const ext = (mimeType.split("/")[1] || "jpg").toLowerCase().replace("jpeg", "jpg")
  const clean = (s: string) => s.replace(/[^A-Za-z0-9._ -]/g, "").trim().slice(0, 80)
  let base = name ? clean(name) : ""
  if (!base) {
    try {
      base = clean(decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() || ""))
    } catch {
      base = ""
    }
  }
  if (!base) base = "image"
  return /\.(jpe?g|png|webp|gif)$/i.test(base) ? base : `${base}.${ext}`
}

/** The most a picture sent inside a JSON request may weigh, before base64. */
export const STORE_MEDIA_MAX_INLINE_BYTES = 5 * 1024 * 1024

/** What an image is, by its own first bytes. */
export function sniffStoreImage(b: Buffer): string | null {
  if (b.length < 12) return null
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg"
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png"
  if (/^GIF8[79]a$/.test(b.toString("latin1", 0, 6))) return "image/gif"
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp"
  return null
}

/** A base64 picture (a `data:` address is fine), checked and re-encoded. */
export function decodeStoreImage(input: string): { mimeType: string; content: string } {
  const bad = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)
  const b64 = input.replace(/^data:[^,]{0,100},/, "").replace(/\s+/g, "")
  // Before decoding: 4 letters carry 3 bytes.
  if ((b64.length / 4) * 3 - 2 > STORE_MEDIA_MAX_INLINE_BYTES) {
    throw bad("A picture sent this way can be 5 MB at most. Make it smaller, or give its public address instead.")
  }
  // Buffer.from skips what it cannot read, so a cut or broken string would be
  // stored as a broken picture. Encoding it again must give the same string.
  // Not a pattern over the whole string: that overflows the stack on a big one.
  const bytes = Buffer.from(b64, "base64")
  if (!bytes.length || bytes.toString("base64") !== b64) {
    throw bad("content_base64 is not complete base64. Send the whole file, encoded once.")
  }
  const mimeType = sniffStoreImage(bytes)
  if (!mimeType) throw bad("Only JPEG, PNG, WebP or GIF images can be used in a store. This file is none of those.")
  return { mimeType, content: b64 }
}
