import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { uploadFilesWorkflow } from "@medusajs/medusa/core-flows"

import { BRIEF_FILE_MAX_BYTES, type BriefFileAnswer } from "../modules/partner-quote/lib/brief-answers"

/**
 * A file a buyer sends from a shop page: artwork on a brief, a reference photo
 * on a buying request. One place for the checks, so both refuse the same things.
 */

const starts = (b: Buffer, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x)

/** Does the content match the type it claims? SVG is text and has no signature. */
export function contentMatchesType(content: Buffer, type: string): boolean {
  switch (type) {
    case "image/jpeg":
      return starts(content, [0xff, 0xd8, 0xff])
    case "image/png":
      return starts(content, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    case "image/gif":
      return content.subarray(0, 4).toString("latin1") === "GIF8"
    case "image/webp":
      return content.subarray(0, 4).toString("latin1") === "RIFF" && content.subarray(8, 12).toString("latin1") === "WEBP"
    case "application/pdf":
      return content.subarray(0, 1024).toString("latin1").includes("%PDF-")
    case "image/svg+xml":
      return true
    default:
      return false
  }
}

/** No paths, no odd characters, keep the extension. */
export const cleanFileName = (name: string): string =>
  name.split(/[\\/]/).pop()!.replace(/[^A-Za-z0-9._-]+/g, "-").slice(-120) || "file"

export async function storeBuyerFile(
  container: MedusaContainer,
  input: { folder: string; name: string; type: string; content_base64: string; types: readonly string[]; allowed: string }
): Promise<BriefFileAnswer> {
  const type = input.type.toLowerCase()
  if (!input.types.includes(type)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Please upload ${input.allowed}.`)
  }
  const content = Buffer.from(input.content_base64, "base64")
  if (!content.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "That file arrived empty. Please pick it again.")
  }
  if (content.length > BRIEF_FILE_MAX_BYTES) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Files can be up to 10 MB each.")
  }
  if (!contentMatchesType(content, type)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `That file could not be read. Please upload ${input.allowed}.`)
  }

  const clean = cleanFileName(input.name)
  const { result } = await uploadFilesWorkflow(container).run({
    input: {
      files: [
        {
          filename: `${input.folder}/${Date.now()}-${clean}`,
          mimeType: type,
          content: content.toString("base64"),
          access: "public",
        },
      ],
    },
  })
  const url = (result as any[])?.[0]?.url
  if (!url) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The upload did not return a file address.")
  return { url, name: clean, type, size: content.length, uploaded_at: new Date().toISOString() }
}
