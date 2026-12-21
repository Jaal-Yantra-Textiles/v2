/**
 * Shrink a phone photo in the browser before it is uploaded.
 *
 * A product photo straight off a phone is 8 to 10 MB. On a slow line that
 * upload takes minutes, and the product form sent nothing else until it
 * finished. A shop page never shows more than ~2400 px, so the photo is
 * redrawn at that size as a JPEG: typically well under 1 MB.
 *
 * 🔑 It can only make things better: any failure (a format the browser cannot
 * decode, no canvas, a result that is not smaller) returns the ORIGINAL file.
 */

export const MAX_PHOTO_EDGE = 2400
export const PHOTO_JPEG_QUALITY = 0.85
/** Below this a photo is already small enough to send as it is. */
export const SKIP_BELOW_BYTES = 700 * 1024

/** Formats that are safe to redraw as JPEG (no transparency, no animation). */
const SHRINKABLE = new Set(["image/jpeg", "image/jpg", "image/webp"])

/** PURE: the size to draw at so the longest edge is at most `max`. Never grows. */
export const fitWithin = (
  width: number,
  height: number,
  max: number = MAX_PHOTO_EDGE
): { width: number; height: number } => {
  const longest = Math.max(width, height)
  if (!(longest > 0) || longest <= max) {
    return { width, height }
  }
  const scale = max / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** PURE: whether a file is worth redrawing at all. */
export const shouldShrink = (file: { type?: string; size: number }): boolean =>
  SHRINKABLE.has((file.type || "").toLowerCase()) && file.size > SKIP_BELOW_BYTES

/** PURE: `IMG_1234.webp` → `IMG_1234.jpg`. */
export const jpegName = (name: string): string =>
  /\.jpe?g$/i.test(name) ? name : `${name.replace(/\.[^./\\]+$/, "")}.jpg`

/** The photo, smaller. The original file when it cannot or need not shrink. */
export const shrinkPhoto = async (file: File): Promise<File> => {
  if (!shouldShrink(file)) {
    return file
  }

  try {
    if (
      typeof createImageBitmap !== "function" ||
      typeof document === "undefined"
    ) {
      return file
    }

    // `from-image` applies the camera's rotation, so a portrait photo stays
    // upright once the EXIF data is gone.
    const bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
    })
    try {
      const { width, height } = fitWithin(bitmap.width, bitmap.height)
      const canvas = document.createElement("canvas")
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext("2d")
      if (!ctx) {
        return file
      }
      ctx.drawImage(bitmap, 0, 0, width, height)

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", PHOTO_JPEG_QUALITY)
      )
      if (!blob || blob.size >= file.size) {
        return file
      }
      return new File([blob], jpegName(file.name), {
        type: "image/jpeg",
        lastModified: file.lastModified,
      })
    } finally {
      bitmap.close?.()
    }
  } catch (error) {
    console.warn("[shrink-photo] sending the original photo", error)
    return file
  }
}

/** The server refuses any single file above this (`/partners/uploads`). */
export const UPLOAD_LIMIT_BYTES = 10 * 1024 * 1024
/**
 * A photo that will be shrunk may be picked up to this size: newer phones
 * save 12 to 20 MB photos, which end up far below the upload limit.
 */
export const SHRINKABLE_PICK_LIMIT_BYTES = 40 * 1024 * 1024

/** PURE: whether a picked file can be made smaller before upload. */
export const canShrink = (file: { type?: string }): boolean =>
  SHRINKABLE.has((file.type || "").toLowerCase())

/** PURE: the largest size a file of this type may be when it is picked. */
export const pickLimitFor = (file: { type?: string }): number =>
  canShrink(file) ? SHRINKABLE_PICK_LIMIT_BYTES : UPLOAD_LIMIT_BYTES

/** PURE: the plain message for a file the server would refuse, by name. */
export const tooLargeMessage = (name: string): string =>
  `"${name}" is larger than 10 MB, so it cannot be uploaded. Please choose a smaller photo, or save it as a JPEG first.`

/**
 * The file to send: shrunk when it can be, and refused HERE with a message
 * naming the file when it is still over the server's limit, instead of a bare
 * server error after a long upload.
 */
export const prepareForUpload = async (file: File): Promise<File> => {
  const ready = await shrinkPhoto(file)
  if (ready.size > UPLOAD_LIMIT_BYTES) {
    throw new Error(tooLargeMessage(file.name))
  }
  return ready
}
