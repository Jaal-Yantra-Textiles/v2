import { model } from "@medusajs/framework/utils"

/**
 * A message between a producer and a maker about ONE piece of work: a job, an
 * estimate request or a stock order (founder 2026-12-29). There is no message
 * without the work it is about, and none between partners who share no work.
 *
 * Not a `messaging_message`: those are a partner's WhatsApp thread with JYT.
 * Both partners read these rows through `/partners/work-messages`, staff through
 * `/admin/work-messages` (and, for a job, on the run's timeline).
 */
const PartnerWorkMessage = model
  .define("partner_work_message", {
    id: model.id({ prefix: "wmsg" }).primaryKey(),
    about_type: model.enum(["production_run", "design_inquiry", "maker_order"]),
    /** For a job, always the MAKER's run. */
    about_id: model.text(),
    /** The design's name or the order, as it read when this was sent. */
    about_label: model.text(),
    kind: model.enum(["message", "reminder", "reply"]),
    from_partner_id: model.text(),
    to_partner_id: model.text(),
    body: model.text(),
    reply_to_id: model.text().nullable(),
    /** From the caller, so a double tap is one message. */
    request_key: model.text().nullable(),
    /** What each channel answered. Never proof that anyone read it. Null = not tried yet. */
    delivery: model.json().nullable(),
  })
  .indexes([
    { on: ["about_type", "about_id"], name: "idx_partner_work_message_about" },
    { on: ["to_partner_id"], name: "idx_partner_work_message_to" },
  ])

export default PartnerWorkMessage
