/**
 * Partner LOCAL materials — what a partner or maker already holds on their
 * own shelf, added from the partner apps to a design or a run.
 *
 * Three rules, all founder decisions (2026-12-05):
 *  1. The partner's price is RECORDED, not counted. It lives at
 *     `raw_material.metadata.partner_price` with status "pending" and
 *     `unit_cost` stays null, because the design cost engine reads
 *     `raw_materials.unit_cost`. An admin approves it into `unit_cost`.
 *  2. A local material is seen by its partner and by admin only — never in
 *     another partner's catalog, and another partner cannot link it.
 *  3. A partner may add materials to their OWN designs and to runs ASSIGNED to
 *     them (the run's design gets the line too).
 */
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import DesignInventoryLink from "../links/design-inventory-link"
import RawMaterialInventoryLink from "../links/raw-material-data-inventory"
import { createRawMaterialWorkflow } from "../workflows/raw-materials/create-raw-material"
import { linkDesignInventoryWorkflow } from "../workflows/designs/inventory/link-inventory"
import type { PartnerLocalMaterialInput } from "../api/partners/inventory-items/raw-materials/validators"

export const LOCAL_MATERIAL_SOURCE = "partner_local"

export type PartnerPriceStatus = "pending" | "approved" | "rejected"

export type PartnerPrice = {
  amount: number
  currency: string
  unit: string | null
  status: PartnerPriceStatus
  partner_id: string
  submitted_at: string
  decided_at?: string
  approved_unit_cost?: number
}

/** The partner a local material belongs to, or null for a shared (admin) one. */
export const localMaterialOwner = (
  rawMaterialMetadata: Record<string, any> | null | undefined,
  inventoryItemMetadata?: Record<string, any> | null
): string | null => {
  const fromRm =
    rawMaterialMetadata?.source === LOCAL_MATERIAL_SOURCE
      ? rawMaterialMetadata?.partner_id
      : null
  const fromItem =
    inventoryItemMetadata?.source === LOCAL_MATERIAL_SOURCE
      ? inventoryItemMetadata?.partner_id
      : null
  return (fromRm || fromItem || null) as string | null
}

/** True when this catalog row is ANOTHER partner's local material. */
export const isOtherPartnersLocalMaterial = (
  row: { raw_materials?: any; inventory_item?: any },
  partnerId: string
): boolean => {
  const owner = localMaterialOwner(
    row?.raw_materials?.metadata,
    row?.inventory_item?.metadata
  )
  return Boolean(owner) && owner !== partnerId
}

/** Refuse to let a partner link another partner's local material. */
export const assertPartnerMayUseItem = async (
  container: MedusaContainer,
  inventoryItemId: string,
  partnerId: string
): Promise<void> => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: items } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "metadata"],
    filters: { id: inventoryItemId },
  })
  const item = items?.[0]
  if (!item) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Inventory item ${inventoryItemId} not found`
    )
  }
  const { data: rmRows } = await query.graph({
    entity: RawMaterialInventoryLink.entryPoint,
    fields: ["raw_materials.metadata"],
    filters: { inventory_item_id: inventoryItemId },
  })
  const owner = localMaterialOwner(rmRows?.[0]?.raw_materials?.metadata, item.metadata)
  if (owner && owner !== partnerId) {
    // NOT_FOUND, not NOT_ALLOWED: another partner's shelf is not ours to confirm.
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Inventory item ${inventoryItemId} not found`
    )
  }
}

/**
 * Create the inventory item + raw material for a partner's local material,
 * stocked at their warehouse. Returns the new inventory item id.
 */
export const createPartnerLocalMaterial = async (
  container: MedusaContainer,
  input: {
    partner_id: string
    location_id: string | null
    material: PartnerLocalMaterialInput
  }
): Promise<{ inventory_item_id: string; raw_material: any }> => {
  const { partner_id, location_id, material } = input
  const inventoryService: any = container.resolve(Modules.INVENTORY)
  const tag = { source: LOCAL_MATERIAL_SOURCE, partner_id }

  const item = await inventoryService.createInventoryItems({
    title: material.name,
    description: material.description,
    metadata: tag,
  })

  try {
    const partnerPrice: PartnerPrice | null =
      material.price_per_unit !== undefined
        ? {
            amount: material.price_per_unit,
            currency: material.currency ?? "inr",
            unit: material.unit_of_measure ?? null,
            status: "pending",
            partner_id,
            submitted_at: new Date().toISOString(),
          }
        : null

    const { result } = await createRawMaterialWorkflow(container).run({
      input: {
        inventoryId: item.id,
        rawMaterialData: {
          name: material.name,
          description: material.description,
          // NOT NULL column; empty is honest, an invented phrase is not.
          composition: material.composition ?? "",
          specifications: material.specifications,
          unit_of_measure: material.unit_of_measure,
          color: material.color,
          width: material.width,
          weight: material.weight,
          grade: material.grade,
          ...(material.material_type ? { material_type: material.material_type } : {}),
          ...(material.photos?.length ? { media: { files: material.photos } } : {}),
          // 🔴 unit_cost deliberately NOT set — see file header, rule 1.
          metadata: { ...tag, ...(partnerPrice ? { partner_price: partnerPrice } : {}) },
        },
      },
    })
    const rawMaterial = Array.isArray(result) ? result[0] : result

    if (location_id) {
      await inventoryService.createInventoryLevels([
        {
          inventory_item_id: item.id,
          location_id,
          stocked_quantity: material.quantity_on_hand ?? 0,
        },
      ])
    }

    return { inventory_item_id: item.id, raw_material: rawMaterial }
  } catch (e) {
    // Don't leave a titled, untagged-looking orphan item behind.
    await inventoryService.deleteInventoryItems([item.id]).catch(() => undefined)
    throw e
  }
}

/**
 * Put an item on a design's bill of materials if it is not already there.
 * An existing line is left exactly as it was (its planned quantity belongs to
 * whoever set it).
 */
export const addToDesignBom = async (
  container: MedusaContainer,
  input: {
    design_id: string
    inventory_item_id: string
    planned_quantity?: number
    location_id?: string | null
    metadata: Record<string, any>
  }
): Promise<{ added: boolean }> => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: DesignInventoryLink.entryPoint,
    fields: ["inventory_item_id"],
    filters: { design_id: input.design_id, inventory_item_id: input.inventory_item_id },
  })
  if (data?.length) return { added: false }

  const { errors } = await linkDesignInventoryWorkflow(container).run({
    input: {
      design_id: input.design_id,
      inventory_items: [
        {
          inventory_id: input.inventory_item_id,
          planned_quantity: input.planned_quantity,
          location_id: input.location_id ?? undefined,
          metadata: input.metadata,
        },
      ],
    },
    throwOnError: false,
  })
  if (errors?.length) throw errors[0].error
  return { added: true }
}
