/**
 * @route GET /partners/incoming-materials — JYT fabric on its way to this maker (#2990)
 * @scope partner
 *
 * Fabric a producer attached to a design and JYT is sending to this partner's
 * warehouse. Deliberately NO prices: what the producer pays JYT is not the
 * maker's business. `?all=true` also lists what was already counted in.
 *
 * Success: 200 -> { incoming_materials, count }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { readTransferParcels } from "../../../lib/producer-parcels"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { getPartnerFromAuthContext } from "../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const includeAll = String((req.query as any)?.all ?? "") === "true"
  const svc: any = req.scope.resolve(ORDER_INVENTORY_MODULE)
  const lines: any[] = (
    await svc.listPurchaseBillMaterials({ maker_partner_id: partner.id, status: "active" }, { take: null, order: { created_at: "DESC" } })
  ).filter((l: any) => l.transfer_id && (includeAll || !l.received_at))

  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const designIds = Array.from(new Set(lines.map((l) => l.design_id)))
  const designNames = new Map<string, string>()
  if (designIds.length) {
    const { data } = await query.graph({ entity: "design", fields: ["id", "name"], filters: { id: designIds } })
    for (const d of data ?? []) designNames.set(d.id, d.name)
  }
  const parcels = await readTransferParcels(req.scope, lines.map((l) => l.transfer_id))
  const incoming = lines.map((l) => ({
    id: l.id,
    title: l.title ?? null,
    unit: l.unit ?? null,
    inventory_item_id: l.inventory_item_id,
    quantity: Number(l.quantity),
    design: { id: l.design_id, name: designNames.get(l.design_id) ?? null },
    transfer_id: l.transfer_id,
    /** Which courier has it, its number, and how far it is. `not_sent`: JYT is preparing it. */
    parcel: parcels.get(l.transfer_id) ?? null,
    received_at: l.received_at ?? null,
    accepted_quantity: l.accepted_quantity == null ? null : Number(l.accepted_quantity),
    created_at: l.created_at,
  }))
  res.json({ incoming_materials: incoming, count: incoming.length })
}
