import { model } from "@medusajs/framework/utils"

/**
 * A one-tap link that asks a partner about the photos in one media folder
 * (#2909): per piece, mill-spun or hand-spun, and the wholesale and retail ₹
 * price range. Same token rules as a design preview link (#2500): the raw token
 * lives only in the URL, `token_hash` (sha256) is what we keep, and the link
 * stays usable until it expires or is revoked.
 *
 * The photos are read at VIEW time from the folder, so a photo added after the
 * link went out shows up on the partner's page.
 */
const AlbumReviewLink = model.define("album_review_link", {
  id: model.id({ prefix: "arev" }).primaryKey(),
  folder_id: model.text().index(),
  /** Who it is for. The token is the capability; this names the answerer. */
  partner_id: model.text().nullable(),
  token_hash: model.text().unique(),
  /**
   * What the photos show, which decides the questions asked. `piece` (the
   * default, every link before this column): spinning + wholesale/retail ₹ per
   * piece. `fabric`: fibre, width, metres available and the ₹ price per metre.
   */
  kind: model.enum(["piece", "fabric"]).default("piece"),
  /** Heading on the page, e.g. "Kashmir shoot, 16 Dec". */
  label: model.text().nullable(),
  expires_at: model.dateTime().nullable(),
  revoked_at: model.dateTime().nullable(),
  /** When the WhatsApp went out, if it did. */
  sent_at: model.dateTime().nullable(),
  created_by: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default AlbumReviewLink
