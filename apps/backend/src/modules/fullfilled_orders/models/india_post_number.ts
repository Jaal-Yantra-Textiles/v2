import { model } from "@medusajs/framework/utils"

/**
 * A tracking number from our own India Post range, given to one booking. A row
 * is never deleted and a number never given out again, even when its booking
 * was refused: India Post may have seen it.
 */
const IndiaPostNumber = model
  .define("india_post_number", {
    id: model.id({ prefix: "ipn" }).primaryKey(),
    /** The full 13 characters, with the check digit. */
    number: model.text(),
    prefix: model.text(),
    serial: model.number(),
    courier_booking_id: model.text().index(),
  })
  .indexes([{ on: ["prefix", "serial"], unique: true, name: "IDX_india_post_number_serial_unique" }])

export default IndiaPostNumber
