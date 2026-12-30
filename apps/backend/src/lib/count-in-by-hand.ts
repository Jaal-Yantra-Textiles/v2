import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { resolveRunGoodsLocation } from "../workflows/production-runs/create-production-run-transfer"
import { runSendToTarget } from "../workflows/production-runs/lib/run-send-to"
import { isEstimateSampleRun } from "../workflows/production-runs/lib/sample-run"
import { PRODUCER_RECEIVED_GOODS_EVENT } from "../workflows/production-runs/producer-receive-goods"
import { receiveGoodsTransfer } from "../workflows/production-runs/receive-goods-transfer"
import { onlyWarehouse, readRunDeliveries } from "./producer-parcels"
import { partnerOwnLocationIds, retrieveRunForProducer } from "./producer-run-access"
import { piecesAlreadySent, sendablePieces } from "./producer-run-sends"

export type CountInByHandInput = { run_id: string; producer_partner_id: string; quantity?: number; notes?: string | null }

/**
 * The producer has the finished sample in hand and no parcel was ever
 * recorded: given in person, or made before parcels were asked for. Writes the
 * hop and its receipt together, through the one receipt there is. A second
 * press answers with the first count.
 */
export async function countInByHand(container: any, input: CountInByHandInput) {
  const refuse = (m: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, m)
  await retrieveRunForProducer(container, input.run_id, input.producer_partner_id)
  return (container.resolve(Modules.LOCKING) as any).execute(
    [`run-count-in-by-hand:${input.run_id}`],
    async () => {
      // A count that broke off half way leaves a row nobody can finish.
      await (container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any).raw(
        `update goods_transfer set status = 'cancelled', updated_at = now()
          where production_run_id = ? and status = 'draft' and shipment_id is null
            and to_location_id is null and to_order_id is null and deleted_at is null`,
        [input.run_id]
      )
      const run: any = await container.resolve(PRODUCTION_RUNS_MODULE).retrieveProductionRun(input.run_id)
      const delivery = (await readRunDeliveries(container, [run], input.producer_partner_id)).get(run.id)!
      const counted = delivery.parcels.find((p) => p.to === "you" && p.state === "received")
      if (counted) {
        return { transfer_id: counted.transfer_id, run_id: run.id, already_received: true, received_quantity: counted.received_quantity ?? 0 }
      }
      if (delivery.can_count_in) throw refuse("The maker already sent these pieces. Count that parcel in instead")
      if (!isEstimateSampleRun(run)) throw refuse("Only a sample can be counted in without a parcel. Ask the maker to send these pieces first")
      if (delivery.delivery_place.reason === "goes_to_next_stage") throw refuse("These pieces go to the next maker, who counts them in")
      if (run.status !== "completed") throw refuse("The maker has not finished these pieces yet")
      if (!delivery.can_count_in_by_hand) {
        throw refuse(
          delivery.parcels.some((p) => p.state === "lost")
            ? "This parcel was already reported as lost. Choose credit or a replacement"
            : "JYT set where these pieces go. Ask JYT"
        )
      }
      const left = Math.max(0, Math.min(sendablePieces(run), Number(run.quantity) || Infinity) - (await piecesAlreadySent(container, run.id)))
      const quantity = input.quantity ?? left
      if (!Number.isFinite(quantity) || !(quantity > 0) || quantity > left) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Count between 1 and ${left} piece${left === 1 ? "" : "s"}`)
      }
      const place = runSendToTarget(run)
      const mine = await partnerOwnLocationIds(container, input.producer_partner_id)
      const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
      const transfer = await goods.createGoodsTransfers({
        production_run_id: run.id,
        design_id: run.design_id ?? null,
        quantity,
        from_location_id: (await resolveRunGoodsLocation(container, run)) ?? "unrecorded",
        // A producer with no warehouse still has the sample in their hand; a sample moves no stock.
        to_location_id: place?.kind === "location" ? place.locationId : onlyWarehouse(mine),
        reason: "stock",
        status: "draft",
        notes: input.notes ?? null,
      })
      try {
        await receiveGoodsTransfer(container, {
          run_id: run.id,
          transfer_id: transfer.id,
          received_quantity: quantity,
          notes: input.notes ?? null,
          actor_id: input.producer_partner_id,
          actor_type: "partner",
        })
      } catch (e) {
        await goods.updateGoodsTransfers({ id: transfer.id, status: "cancelled" }).catch(() => null)
        throw e
      }
      await container
        .resolve(Modules.EVENT_BUS)
        .emit({
          name: PRODUCER_RECEIVED_GOODS_EVENT,
          data: {
            run_id: run.id,
            transfer_id: transfer.id,
            maker_partner_id: run.partner_id,
            producer_partner_id: input.producer_partner_id,
            received_quantity: quantity,
          },
        })
        .catch(() => null)
      return { transfer_id: transfer.id as string, run_id: run.id as string, already_received: false, received_quantity: quantity }
    },
    { timeout: 15 }
  )
}
