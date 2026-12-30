import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import rawMaterialSupplierLink from "../links/raw-material-supplier"
import { packUnitCost, jytPack } from "../modules/inventory_orders/lib/jyt-material"
import { PARTNER_MODULE } from "../modules/partner"
import { RAW_MATERIAL_MODULE } from "../modules/raw_material"

/**
 * What staff say about where a material comes from: the partner who makes it,
 * and the price for a whole pack. Everything here is staff's; a producer is
 * told the maker's name and the pack price, never who gives the discount.
 */
export type MaterialSupplyInput = {
  /** null = nobody set; the purchase orders decide. */
  supplier_partner_id?: string | null
  /** null = no pack price. */
  pack?: { size: number; discount_percent: number; from_supplier: boolean } | null
}

/** A material as any partner may read it: who gives the pack discount is between JYT and its supplier. */
export function withoutSupplyTerms<T>(item: T): T {
  for (const rm of [(item as any)?.raw_materials].flat()) if (rm) delete rm.pack_discount_from_supplier
  return item
}

const materialOf = async (container: any, inventoryItemId: string, rawMaterialId: string) => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "inventory_item", fields: ["id", "raw_materials.*"], filters: { id: inventoryItemId } })
  const rms = [(data ?? [])[0]?.raw_materials].flat().filter(Boolean)
  const rm: any = rms.find((r: any) => r.id === rawMaterialId)
  if (!rm) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Raw material ${rawMaterialId} was not found on item ${inventoryItemId}`)
  return rm
}

const linkRows = async (container: any, rawMaterialId: string): Promise<any[]> => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: rawMaterialSupplierLink.entryPoint,
    fields: ["raw_materials_id", "partner_id", "partner.id", "partner.name"],
    filters: { raw_materials_id: rawMaterialId },
  })
  return data ?? []
}

export async function readMaterialSupply(container: any, inventoryItemId: string, rawMaterialId: string) {
  const rm = await materialOf(container, inventoryItemId, rawMaterialId)
  const row = (await linkRows(container, rawMaterialId)).find((r) => r.partner?.id)
  const pack = jytPack(rm)
  const cost = rm.unit_cost == null ? null : Number(rm.unit_cost)
  return {
    raw_material_id: rm.id as string,
    name: (rm.name ?? null) as string | null,
    unit: (rm.unit_of_measure ?? null) as string | null,
    unit_cost: cost,
    supplier: row ? { id: row.partner.id as string, name: (row.partner.name ?? null) as string | null } : null,
    pack: pack
      ? {
          ...pack,
          from_supplier: rm.pack_discount_from_supplier === true,
          /** What a unit costs a producer at the pack price, before JYT's fee and GST. */
          unit_cost: cost == null ? null : packUnitCost(cost, pack),
        }
      : null,
  }
}

export async function setMaterialSupply(container: any, inventoryItemId: string, rawMaterialId: string, input: MaterialSupplyInput) {
  await materialOf(container, inventoryItemId, rawMaterialId)
  const partnerId = input.supplier_partner_id
  if (partnerId) {
    const partner = await (container.resolve(PARTNER_MODULE) as any).retrievePartner(partnerId, { select: ["id"] }).catch(() => null)
    if (!partner) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Partner ${partnerId} was not found`)
  }
  if (input.pack !== undefined) {
    await (container.resolve(RAW_MATERIAL_MODULE) as any).updateRawMaterials({
      id: rawMaterialId,
      pack_size: input.pack?.size ?? null,
      pack_discount_percent: input.pack?.discount_percent ?? null,
      pack_discount_from_supplier: input.pack ? input.pack.from_supplier : null,
    })
  }
  if (partnerId !== undefined) {
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const pair = (id: string) => ({ [RAW_MATERIAL_MODULE]: { raw_materials_id: rawMaterialId }, [PARTNER_MODULE]: { partner_id: id } })
    const old = (await linkRows(container, rawMaterialId)).map((r) => r.partner_id).filter((id) => id && id !== partnerId)
    // One maker per material: the old one goes first, and comes back if the new one cannot be set.
    if (old.length) await link.dismiss(old.map(pair))
    if (partnerId) {
      await link.create(pair(partnerId)).catch(async (e: unknown) => {
        if (old.length) await link.create(old.map(pair))
        throw e
      })
    }
  }
  return readMaterialSupply(container, inventoryItemId, rawMaterialId)
}
