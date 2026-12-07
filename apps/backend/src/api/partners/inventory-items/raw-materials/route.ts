/**
 * GET /partners/inventory-items/raw-materials
 *
 * Lists raw-material inventory items (admin-maintained, shared) so a
 * partner can pick them into a design's bill-of-materials. Unlike
 * `GET /partners/inventory-items` — which is scoped to stock levels at
 * the partner's own location and therefore hides admin raw materials —
 * this returns the global raw-material catalog with media, mirroring
 * `GET /admin/inventory-items/raw-materials`.
 *
 * Query: limit?, offset?, q? (search across raw material name / item
 * title / sku).
 *
 * Response: { inventory_items, count, offset, limit }
 *
 * Another partner's LOCAL materials are left out (founder 2026-12-05: a local
 * material is seen by its partner and admin only). The caller's own are kept.
 *
 * POST creates one of the caller's local materials — see
 * `lib/partner-local-materials.ts`.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { getPartnerFromAuthContext } from "../../helpers"
import { resolvePartnerHomeLocation } from "../../lib/partner-home-location"
import {
  createPartnerLocalMaterial,
  isOtherPartnersLocalMaterial,
} from "../../../../lib/partner-local-materials"
import { PartnerPostLocalMaterialReq } from "./validators"
import {
  getAllInventoryWithRawMaterial,
  RawMaterialAllowedFields,
} from "../../../admin/inventory-items/[id]/rawmaterials/helpers"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  const qv = (req.validatedQuery ?? req.query ?? {}) as Record<string, any>
  const limit = Number(qv.limit ?? 20)
  const offset = Number(qv.offset ?? 0)
  const filters = {
    ...(qv.q ? { q: qv.q } : {}),
  } as Record<string, unknown>

  const catalog = (
    await getAllInventoryWithRawMaterial(
      req.scope,
      filters,
      ["*"] as RawMaterialAllowedFields[]
    )
  ).filter((row: any) => !isOtherPartnersLocalMaterial(row, partner.id))

  // The caller's own stock first: material they bought from another partner
  // (#2732) lands at their warehouse as a plain inventory item with no
  // raw-material record, and must still be pickable for their design.
  const own = await listOwnStockRows(
    req,
    new Set(catalog.map((r: any) => r.inventory_item_id ?? r.inventory_item?.id)),
    typeof qv.q === "string" ? qv.q : undefined
  )
  const all = [...own, ...catalog]

  const count = all.length
  const paginated = all.slice(offset, offset + limit)

  res.status(200).json({
    inventory_items: paginated,
    count,
    offset,
    limit,
  })
}

/**
 * Create a local material on the caller's shelf (stocked at their warehouse).
 * The price, if sent, is recorded as pending and does NOT count toward cost
 * until an admin approves it.
 * @route POST /partners/inventory-items/raw-materials
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerPostLocalMaterialReq>,
  res: MedusaResponse
) => {
  const { partner, location_id } = await resolvePartnerHomeLocation(
    req.auth_context,
    req.scope
  )
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }
  const created = await createPartnerLocalMaterial(req.scope, {
    partner_id: partner.id,
    location_id,
    material: req.validatedBody,
  })
  res.status(201).json({
    inventory_item_id: created.inventory_item_id,
    raw_material: created.raw_material,
    location_id,
  })
}

/**
 * Items stocked at the caller's own warehouse that are not already in the
 * raw-material catalogue, shaped like catalogue rows (`raw_materials: null`).
 */
async function listOwnStockRows(
  req: AuthenticatedMedusaRequest,
  alreadyListed: Set<string>,
  q?: string
) {
  const { location_id } = await resolvePartnerHomeLocation(req.auth_context, req.scope).catch(
    () => ({ location_id: null as string | null })
  )
  if (!location_id) return []
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: levels } = await query.graph({
    entity: "inventory_level",
    fields: ["inventory_item_id"],
    filters: { location_id },
  })
  const ids = Array.from(
    new Set((levels ?? []).map((l: any) => l.inventory_item_id).filter(Boolean))
  ).filter((id) => !alreadyListed.has(id as string)) as string[]
  if (!ids.length) return []
  const { data: items } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "title", "sku", "thumbnail", "metadata"],
    filters: { id: ids },
  })
  const needle = q?.trim().toLowerCase()
  return (items ?? [])
    .filter(
      (i: any) =>
        !needle ||
        [i.title, i.sku].some((t: any) => typeof t === "string" && t.toLowerCase().includes(needle))
    )
    .map((i: any) => ({
      id: `own_${i.id}`,
      inventory_item_id: i.id,
      raw_materials_id: null,
      raw_materials: null,
      inventory_item: i,
      own_stock: true,
    }))
}
