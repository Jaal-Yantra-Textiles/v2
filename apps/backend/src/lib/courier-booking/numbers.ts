import { ContainerRegistrationKeys, generateEntityId } from "@medusajs/framework/utils"

import { barcodeAt, type BarcodeRange } from "../../modules/shipping-providers/india-post/barcode"

/** Ask India Post for more numbers when fewer than this are left. */
export const FEW_NUMBERS_LEFT = 50

/**
 * The next tracking number of our own range, for one booking. The only place
 * numbers come from: if India Post issues them per parcel instead, this is
 * the function to change.
 */
export async function takeIndiaPostNumber(
  container: any,
  range: BarcodeRange,
  bookingId: string
): Promise<{ number: string; left: number }> {
  return container.resolve(ContainerRegistrationKeys.PG_CONNECTION).transaction(async (trx: any) => {
    // One at a time: the next number is read, then taken.
    await trx.raw(`select pg_advisory_xact_lock(hashtext('india-post-numbers'))`)
    const { rows } = await trx.raw(
      `select max(serial) as last from india_post_number where prefix = ? and serial between ? and ?`,
      [range.prefix, range.first, range.last]
    )
    const serial = rows[0].last === null ? range.first : Number(rows[0].last) + 1
    if (serial > range.last) throw new Error("Our India Post tracking numbers are used up. Ask India Post for more")
    const number = barcodeAt(range, serial - range.first)
    await trx.raw(
      `insert into india_post_number (id, number, prefix, serial, courier_booking_id) values (?, ?, ?, ?, ?)`,
      [generateEntityId("", "ipn"), number, range.prefix, serial, bookingId]
    )
    return { number, left: range.last - serial }
  })
}
