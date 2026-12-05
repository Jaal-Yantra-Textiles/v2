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
import { MedusaError } from "@medusajs/framework/utils"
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

  const all = (
    await getAllInventoryWithRawMaterial(
      req.scope,
      filters,
      ["*"] as RawMaterialAllowedFields[]
    )
  ).filter((row: any) => !isOtherPartnersLocalMaterial(row, partner.id))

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
