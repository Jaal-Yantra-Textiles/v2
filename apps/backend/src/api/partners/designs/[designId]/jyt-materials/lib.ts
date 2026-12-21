import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { toMaterialLineView } from "../../../../../lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../../../../../modules/inventory_orders"

/** A design's JYT material lines as its producer sees them, newest first, each with its bill's open pay link. */
export async function readDesignJytMaterials(container: any, producerPartnerId: string, designId: string) {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const lines: any[] = (
    await svc.listPurchaseBillMaterials(
      { design_id: designId, producer_partner_id: producerPartnerId },
      { take: null, order: { created_at: "DESC" }, relations: ["bill", "bill.payments"] }
    )
  ).filter((l: any) => l.status !== "claiming")
  const makerIds = Array.from(new Set(lines.map((l) => l.maker_partner_id).filter(Boolean)))
  const names = new Map<string, string>()
  if (makerIds.length) {
    const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: makerIds } })
    for (const p of data ?? []) names.set(p.id, p.name)
  }
  return lines.map((l) => {
    const open = (l.bill?.payments ?? []).find((p: any) => p?.status === "pending") ?? null
    return {
      ...toMaterialLineView(l, { maker_name: names.get(l.maker_partner_id) ?? null }),
      bill_status: l.bill?.status ?? null,
      pay_link: l.status === "awaiting_payment" ? open?.payu_link ?? null : null,
    }
  })
}
