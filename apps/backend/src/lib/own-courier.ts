/**
 * A maker who uses their own courier types its name and number. We book
 * nothing, charge nothing and never ask the carrier: the producer follows the
 * number themselves.
 */
import { ContainerRegistrationKeys, MedusaError, generateEntityId } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { safeTrackingLink } from "../modules/fullfilled_orders/lib/parcel"
import { tellParcelMoved } from "./parcel-bells"
import { retrieveRunForMaker } from "./producer-run-access"

export const ownCourierSchema = z.object({
  carrier_name: z.string().trim().min(2, "Give the courier's name").max(60),
  tracking_number: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9 \-/]{2,39}$/, "The tracking number has 3 to 40 letters and numbers"),
  tracking_link: z
    .string()
    .trim()
    .nullish()
    .refine((v) => !v || !!safeTrackingLink(v), "The tracking link must start with https://"),
})
export type OwnCourier = z.infer<typeof ownCourierSchema>

/**
 * Put the courier on a hop, or correct it, while nobody has counted it in.
 * The hop row is locked first, so a count, a cancel and an edit take turns.
 */
export async function saveOwnCourier(container: any, transferId: string, input: OwnCourier): Promise<void> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const refuse = (m: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, m)
  const link = safeTrackingLink(input.tracking_link)
  await pg.transaction(async (trx: any) => {
    const t = (await trx.raw(`select id, status, shipment_id, from_location_id from goods_transfer where id = ? and deleted_at is null for update`, [transferId])).rows[0]
    if (!t) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Goods transfer ${transferId} not found`)
    if (t.status === "delivered") throw refuse("These pieces were already counted in, so the courier can no longer be changed")
    if (t.status === "cancelled") throw refuse("This parcel was cancelled")
    if (t.shipment_id) {
      const done = await trx.raw(
        `update inventory_shipment set carrier = ?, tracking_number = ?, tracking_url = ?, updated_at = now()
          where id = ? and own_courier is true and deleted_at is null returning id`,
        [input.carrier_name, input.tracking_number, link, t.shipment_id]
      )
      if (!done.rows.length) throw refuse("This parcel was booked through JYT, so its courier cannot be changed here")
      return
    }
    const id = generateEntityId(undefined, "invship")
    await trx("inventory_shipment").insert({
      id,
      carrier: input.carrier_name,
      tracking_number: input.tracking_number,
      tracking_url: link,
      own_courier: true,
      status: "created",
      pickup_stock_location_id: t.from_location_id,
      metadata: JSON.stringify({ context: "goods_transfer", goods_transfer_id: t.id }),
    })
    await trx.raw(
      `update goods_transfer set shipment_id = ?, status = 'in_transit', shipped_at = coalesce(shipped_at, now()), updated_at = now() where id = ?`,
      [id, t.id]
    )
  })
}

/** The maker gives, or corrects, the courier of a parcel they already sent. */
export async function setMakerCourier(
  container: any,
  input: { run_id: string; transfer_id: string; maker_partner_id: string; courier: OwnCourier }
) {
  const run = await retrieveRunForMaker(container, input.run_id, input.maker_partner_id)
  const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const [t] = await goods.listGoodsTransfers({ id: input.transfer_id, production_run_id: run.id }, { take: 1 })
  if (!t) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Goods transfer ${input.transfer_id} not found`)
  await saveOwnCourier(container, t.id, input.courier)
  await tellParcelMoved(container, t.id, "sent")
}
