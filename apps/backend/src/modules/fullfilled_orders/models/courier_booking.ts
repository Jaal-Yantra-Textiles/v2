import { model } from "@medusajs/framework/utils"

/**
 * One India Post booking made on JYT's prepaid contract wallet for one parcel
 * (founder, 2026-12-29). Partners start it; the booker (today the browser bot,
 * later India Post's API) only puts it in JYT's cart. Nothing is booked or
 * paid until a person at JYT finishes it and marks it `confirmed`. India Post's
 * API has no cart: there a person approves BEFORE it is booked.
 *
 *   needs_approval         a booking that can't be undone: staff approve it first
 *   queued                 saved, and its money set aside for the day
 *   booking                handed to the booker, no answer yet
 *   awaiting_confirmation  in JYT's India Post cart
 *   unclear                no clear answer: a booking MAY exist. Never retried
 *   not_booked             nothing was booked (over the limit, refused, bad address)
 *   confirmed              a person at JYT finished it
 *   cancelled
 *
 * Money is whole paise, so the day's total is exact in SQL.
 */
const CourierBooking = model
  .define("courier_booking", {
    id: model.id({ prefix: "cbk" }).primaryKey(),
    carrier: model.text().default("india_post"),
    /** Which implementation makes it: `bot` or `api`. */
    booker: model.text(),
    inventory_shipment_id: model.text(),
    /** What the parcel is for: exactly one of these two. */
    inventory_order_id: model.text().index().nullable(),
    goods_transfer_id: model.text().index().nullable(),
    production_run_id: model.text().nullable(),
    /** Who asked. Null when staff did; then no daily limit applies. */
    partner_id: model.text().nullable(),
    requested_by: model.text().nullable(),
    status: model
      .enum(["needs_approval", "queued", "booking", "awaiting_confirmation", "unclear", "not_booked", "confirmed", "cancelled"])
      .default("queued"),
    /** The day the postman comes, YYYY-MM-DD, India time. */
    pickup_date: model.text(),
    /** The India-time day whose limit this counts against, YYYY-MM-DD. */
    booking_day: model.text(),
    /** The most it may cost: what was set aside until the price is known. */
    max_total_paise: model.number(),
    /** India Post's price when it was asked for; null when it could not be read. */
    quoted_paise: model.number().nullable(),
    price_paise: model.number().nullable(),
    /** Null = the records do not say; staff choose when confirming. */
    cost_bearer: model.enum(["jyt", "partner"]).nullable(),
    cost_reason: model.text().nullable(),
    job_id: model.text().nullable(),
    article_number: model.text().nullable(),
    /** JYT's cart reference. Staff only. */
    booking_ref: model.text().nullable(),
    charged_weight: model.text().nullable(),
    /** Why staff have to look at it. Staff only. */
    error: model.text().nullable(),
    started_at: model.dateTime().nullable(),
    finished_at: model.dateTime().nullable(),
    /** Who let a booking that can't be undone go ahead. */
    approved_by: model.text().nullable(),
    confirmed_at: model.dateTime().nullable(),
    confirmed_by: model.text().nullable(),
    cancelled_at: model.dateTime().nullable(),
    cancelled_by: model.text().nullable(),
  })
  .indexes([
    // One booking per parcel, for good: a second row would be a second real booking.
    { on: ["inventory_shipment_id"], unique: true, name: "IDX_courier_booking_shipment_unique" },
    { on: ["partner_id", "booking_day"], name: "IDX_courier_booking_partner_day" },
    { on: ["status"], name: "IDX_courier_booking_status" },
  ])

export default CourierBooking
