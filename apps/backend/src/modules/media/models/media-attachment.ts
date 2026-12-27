import { model } from "@medusajs/framework/utils"

/**
 * Where a partner's library file is in use (#3062 slice 5). Written by
 * `POST /partners/media/:id/attach` beside the URL it adds to the target
 * (a design's `media_files`, a run's design, a store product's images), and
 * removed by detach. A file with a live attachment cannot be deleted: detach
 * it first, so a design or product never points at a file that is gone.
 */
const MediaAttachment = model
  .define("media_attachment", {
    id: model.id({ prefix: "matt" }).primaryKey(),
    media_file_id: model.text().index(),
    partner_id: model.text().index(),
    target_type: model.enum(["design", "production_run", "product"]),
    target_id: model.text(),
    /** The URL written onto the target, so detach removes exactly that one. */
    url: model.text(),
    metadata: model.json().nullable(),
  })
  .indexes([
    {
      on: ["media_file_id", "target_type", "target_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ])

export default MediaAttachment
