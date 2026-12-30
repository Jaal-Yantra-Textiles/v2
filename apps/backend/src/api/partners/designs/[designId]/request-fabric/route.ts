/**
 * @route GET /partners/designs/:designId/request-fabric?pieces=1&full_pieces=60&metres=item_1:1.6,item_2:2
 *   — before a price request is sent: for each JYT fabric, is there enough for
 *   this producer now, or is it woven to order?
 * @scope partner (design OWNER)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { readRequestFabric } from "../../../../../lib/request-fabric"
import { assertPartnerOwnsDesign } from "../../helpers"

const count = (v: unknown) => {
  const n = Math.floor(Number(v))
  return n > 0 && n <= 100000 ? n : 0
}

export const GET = async (
  req: AuthenticatedMedusaRequest & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const asked = new Map(
    String(req.query.metres ?? "")
      .split(",")
      .slice(0, 20)
      .map((p) => p.split(":"))
      .filter(([id]) => !!id)
      .map(([id, m]) => [id, Number(m) > 0 && Number(m) <= 1000 ? Number(m) : null] as const)
  )
  // Only what is on this design: the stock of any other item is nobody's business here.
  const { data } = await (req.scope.resolve(ContainerRegistrationKeys.QUERY) as any).graph({
    entity: "design",
    fields: ["id", "inventory_items.id", "inventory_items.title"],
    filters: { id: design.id },
  })
  const materials = ((data?.[0]?.inventory_items ?? []) as any[])
    .filter((i) => i && asked.has(i.id))
    .map((i) => ({ inventory_item_id: i.id, name: i.title ?? i.id, metres_per_piece: asked.get(i.id), source: "jyt" as const }))
  const fabric = await readRequestFabric(req.scope, {
    producer_partner_id: partner.id,
    design_id: design.id,
    asks: [{ id: "ask", materials, pieces: count(req.query.pieces), full_pieces: count(req.query.full_pieces) || null }],
  })
  res.json({ fabric: fabric.get("ask") ?? [] })
}
