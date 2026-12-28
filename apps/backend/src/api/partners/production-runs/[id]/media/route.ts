import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { uploadFilesWorkflow } from "@medusajs/medusa/core-flows"

import { retrieveRunForMakerOrProducer } from "../../../../../lib/producer-run-access"

export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    return res.status(401).json({ error: "Partner authentication required" })
  }

  const id = req.params.id

  // The run's maker, or the producer who hired them (founder 2026-12-28).
  const run = await retrieveRunForMakerOrProducer(req.scope, id, partnerId).catch(() => null)

  if (!run) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Production run ${id} not found`
    )
  }

  if (["completed", "cancelled"].includes(String((run as any).status))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Cannot upload media to a ${(run as any).status} production run`
    )
  }

  const rawFiles = Array.isArray((req as any).files)
    ? (req as any).files
    : (req as any).file
      ? [(req as any).file]
      : []

  if (!rawFiles.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "No files provided for upload"
    )
  }

  const results: Array<{ id?: string; url: string }> = []

  for (let i = 0; i < rawFiles.length; i++) {
    const f = rawFiles[i]
    const content = f.buffer?.toString("base64")

    if (!content) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Missing file content for index ${i}`
      )
    }

    const { result: resu } = await uploadFilesWorkflow(req.scope).run({
      input: {
        files: [
          {
            filename: f.originalname,
            mimeType: f.mimetype,
            content,
            access: "public",
          },
        ],
      },
    })

    const uploaded = Array.isArray(resu)
      ? resu
      : Array.isArray((resu as any)?.files)
        ? (resu as any).files
        : Array.isArray((resu as any)?.uploaded)
          ? (resu as any).uploaded
          : []

    const file = uploaded[0]
    if (file) {
      results.push({
        id: file.id,
        url: file.url || file.location || file.key,
      })
    }
  }

  return res.status(200).json({ files: results })
}
