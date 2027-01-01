import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { toMaterialLineView } from "../../../../../lib/jyt-materials"
import { readTransferParcels } from "../../../../../lib/producer-parcels"
import { ORDER_INVENTORY_MODULE } from "../../../../../modules/inventory_orders"

/** A design's JYT material lines as its producer sees them, newest first, each with its bill's open pay link. */
export async function readDesignJytMaterials(container: any, producerPartnerId: string, designId: string) {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const lines: any[] = (
    await svc.listPurchaseBillMaterials(
      { design_id: designId, producer_partner_id: producerPartnerId },
      { take: null, order: { created_at: "DESC" }, relations: ["bill", "bill.payments", "bill.jobs"] }
    )
  ).filter((l: any) => l.status !== "claiming")
  const makerIds = Array.from(new Set(lines.map((l) => l.maker_partner_id).filter(Boolean)))
  const names = new Map<string, string>()
  if (makerIds.length) {
    const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: makerIds } })
    for (const p of data ?? []) names.set(p.id, p.name)
  }
  // The box each line travels in, so the card can say courier, number and
  // where it is. Reading it must never cost the producer the card.
  const boxes = await readTransferParcels(container, lines.map((l) => l.transfer_id).filter(Boolean)).catch(() => new Map())
  return lines.map((l) => {
    const box = l.transfer_id ? boxes.get(l.transfer_id) : null
    const open = (l.bill?.payments ?? []).find((p: any) => p?.status === "pending") ?? null
    // A line settled to its cut metres while unpaid is still to be paid: its
    // bill's open link (for the lowered amount) is shown like any unpaid line's.
    const settledUnpaid = l.status === "closed" && l.metadata?.cut_settlement?.payment_case === "unpaid" && l.bill?.status === "awaiting_payment"
    // On one bill with a maker's job: paid there, from the design's estimates.
    const withJob = (l.bill?.jobs ?? []).some((j: any) => j && j.status !== "cancelled")
    const payLink = (l.status === "awaiting_payment" || settledUnpaid) && !withJob ? open?.payu_link ?? null : null
    return {
      paid_with_making: withJob,
      ...toMaterialLineView(l, { maker_name: names.get(l.maker_partner_id) ?? null }),
      // Only what a line about the parcel needs; counting in is the maker's.
      parcel: box
        ? {
            state: box.state,
            carrier_name: box.carrier_name,
            tracking_number: box.tracking_number,
            tracking_link: box.tracking_link,
            tracking_available: box.tracking_available,
            by_hand: box.by_hand,
            own_courier: box.own_courier,
            problem: box.problem,
          }
        : null,
      bill_status: l.bill?.status ?? null,
      pay_link: payLink,
      /** What that link asks for (the whole bill's next payment). */
      pay_amount: payLink && open ? Number(open.amount) : null,
    }
  })
}
