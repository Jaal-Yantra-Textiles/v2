import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { updateDesignWorkflow } from "../../../../../../workflows/designs/update-design"
import { listSingleDesignsWorkflow } from "../../../../../../workflows/designs/list-single-design"
import { assertAttachableMedia } from "../../../../../../lib/partner-url-guard"
import { recordRunPhotos } from "../../../../../../lib/producer-job-progress"
import { retrieveRunForMakerOrProducer } from "../../../../../../lib/producer-run-access"

const attachMediaSchema = z.object({
  media_files: z
    .array(
      z.object({
        id: z.string().optional(),
        url: z.string().min(1),
        isThumbnail: z.boolean().optional().default(false),
      })
    )
    .min(1),
  metadata: z.record(z.string(), z.any()).optional(),
})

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
      `Cannot attach media to a ${(run as any).status} production run`
    )
  }

  const designId = (run as any).design_id
  if (!designId) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Production run has no design linked"
    )
  }

  const parsed = attachMediaSchema.safeParse(req.body)
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      parsed.error.issues.map((e) => e.message).join(", ")
    )
  }

  const { media_files, metadata: mergedMeta } = parsed.data

  // Find thumbnail
  const thumbnailFile = media_files.find((f) => f.isThumbnail)
  const thumbnail = thumbnailFile?.url || null

  // Fetch current design media
  const { result: currentDesign } = await listSingleDesignsWorkflow(
    req.scope
  ).run({
    input: { id: designId, fields: ["*"] },
  })

  // 🔴 A new address must be a file in our storage; one already on the design
  // may be re-sent (#3131 follow-up).
  assertAttachableMedia(media_files, mergedMeta, currentDesign)

  const existing = (currentDesign as any)?.media_files || []
  const existingMeta = (currentDesign as any)?.metadata || {}

  // De-duplicate by key
  const byKey = new Map<string, any>()
  for (const m of existing) {
    const key = m.id ? `id:${m.id}` : m.url ? `url:${m.url}` : `r:${Math.random()}`
    byKey.set(key, m)
  }
  for (const m of media_files) {
    const key = m.id ? `id:${m.id}` : `url:${m.url}`
    byKey.set(key, m)
  }

  const mergedMedia = Array.from(byKey.values()).map((m: any) => ({
    ...m,
    isThumbnail: thumbnail ? m.url === thumbnail : !!m.isThumbnail,
  }))

  const nextMetadata = {
    ...existingMeta,
    ...(mergedMeta || {}),
    ...(thumbnail ? { thumbnail } : {}),
  }

  const { errors } = await updateDesignWorkflow(req.scope).run({
    input: {
      id: designId,
      media_files: mergedMedia,
      metadata: nextMetadata,
    },
  })

  if (errors?.length) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Failed to attach media"
    )
  }

  // Which photos came with this job: the producer's job card shows them. One
  // already on the design (its own reference photo) is not a photo of the work.
  const before = new Set(existing.map((m: any) => (typeof m === "string" ? m : m?.url)))
  await recordRunPhotos(req.scope, {
    run,
    partnerId,
    urls: media_files.map((m) => m.url).filter((u) => !before.has(u)),
  })

  const { result: updated } = await listSingleDesignsWorkflow(req.scope).run({
    input: { id: designId, fields: ["*"] },
  })

  return res.status(200).json({
    message: "Media attached successfully",
    design: updated,
  })
}
