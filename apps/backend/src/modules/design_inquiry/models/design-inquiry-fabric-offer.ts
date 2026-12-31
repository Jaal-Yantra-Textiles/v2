import { model } from "@medusajs/framework/utils"

/**
 * A maker offers a fabric of their own with their answer to a request
 * (founder, 2026-12-31). The producer never sees it until JYT staff have
 * verified it. A changed offer is a new row: what was verified never moves.
 */
const DesignInquiryFabricOffer = model
  .define("design_inquiry_fabric_offer", {
    id: model.id({ prefix: "dinqfo" }).primaryKey(),
    inquiry_id: model.text(),
    response_id: model.text(),
    partner_id: model.text(),

    name: model.text(),
    /** The maker's own price for one metre, before tax. */
    price_per_metre: model.bigNumber(),
    metres_per_piece: model.float(),
    /** What they have to give. */
    metres_available: model.float(),
    photo_urls: model.json(),
    /** Which of the request's materials it takes the place of, by its place in the list. Null = it is one more. */
    replaces_option: model.number().nullable(),

    status: model.enum(["pending", "verified", "rejected", "withdrawn"]).default("pending"),
    /** Why staff said no; the maker reads it. */
    reason: model.text().nullable(),
    decided_by: model.text().nullable(),
    decided_at: model.dateTime().nullable(),

    /** On a full order: the approved sample was made in it, so the order is too. */
    from_offer_id: model.text().nullable(),
  })
  .indexes([
    { on: ["response_id"], name: "uniq_design_inquiry_fabric_offer_live", unique: true, where: "status <> 'withdrawn' AND deleted_at IS NULL" },
    { on: ["status"], name: "idx_design_inquiry_fabric_offer_status", where: "deleted_at IS NULL" },
  ])

export default DesignInquiryFabricOffer
