import { model } from "@medusajs/framework/utils"

/**
 * A partner's answer about one photo on an album review link (#2909).
 *
 * Photos of the same piece are CLUBBED: they share a `group_key` (the first
 * photo's id) and carry the same answer, written together as one card. Prices
 * are ₹ per piece, as a min–max range; either end may be left blank.
 */
const AlbumReviewAnswer = model
  .define("album_review_answer", {
    id: model.id({ prefix: "aans" }).primaryKey(),
    link_id: model.text().index(),
    media_file_id: model.text(),
    group_key: model.text(),
    spinning: model.enum(["mill_spun", "hand_spun", "not_sure"]).nullable(),
    wholesale_min: model.number().nullable(),
    wholesale_max: model.number().nullable(),
    retail_min: model.number().nullable(),
    retail_max: model.number().nullable(),
    currency_code: model.text().default("inr"),
    note: model.text().nullable(),
    metadata: model.json().nullable(),
  })
  .indexes([
    {
      on: ["link_id", "media_file_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ])

export default AlbumReviewAnswer
