import { model } from "@medusajs/framework/utils"

/**
 * A partner's answer about one photo on an album review link (#2909).
 *
 * Photos of the same piece are CLUBBED: they share a `group_key` (the first
 * photo's id) and carry the same answer, written together as one card. Prices
 * are ₹ per piece, as a min–max range; either end may be left blank.
 *
 * On a FABRIC link the card is one fabric length and the answer is the fabric
 * columns below instead (fibre, width, metres, ₹ per metre).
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
    /**
     * Fabric links only (`album_review_link.kind = fabric`); null on a piece
     * answer. Null means "not said": an empty field is never stored as 0.
     */
    fibre: model.text().nullable(),
    width: model.float().nullable(),
    width_unit: model.enum(["cm", "inch"]).nullable(),
    metres_available: model.float().nullable(),
    /** Whole rupees for one metre. */
    price_per_metre: model.number().nullable(),
    /** Smallest length the partner will sell, in metres. */
    min_length_m: model.float().nullable(),
    currency_code: model.text().default("inr"),
    /**
     * Set when STAFF filled this answer in (from numbers on the photos) for
     * the partner to check; null once the partner saves the card. While set,
     * the card is not answered.
     */
    prefilled_at: model.dateTime().nullable(),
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
