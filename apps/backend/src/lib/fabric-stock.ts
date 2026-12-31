/**
 * How many metres of each fabric there are for ONE producer's design, by
 * place. The single stock figure: the plan, the price requests and the
 * request form all read it here.
 *
 * Only what is free for this producer, or already taken for this design. What
 * is held for somebody else is neither counted nor hinted at: fabric held for
 * this producer at a maker who was not asked about reads as "at JYT", because
 * JYT is who can bring it, and the answer must not say which maker has it.
 */
import { MedusaError } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { lineHeldQuantity, q6 } from "../modules/inventory_orders/lib/jyt-material"
import { RAW_MATERIAL_MODULE } from "../modules/raw_material"
import { type FabricMaker, readFabricMakers } from "./fabric-makers"
import { listJytOffers } from "./jyt-materials"

export type FabricPlaces = { at_maker: number; at_jyt: number; at_weaver: number }
export type WeavingDays = { min: number; max: number } | null

export type FabricStock = {
  /** Can still be taken by this producer. */
  free: FabricPlaces
  /** Already taken for this design and not cut yet. */
  taken: FabricPlaces
  /** Days to weave it, as staff set them. Null = not known. */
  weave_days: WeavingDays
  fabric_maker: FabricMaker | null
}

export const allMetres = (s: FabricStock): FabricPlaces => ({
  at_maker: q6(s.free.at_maker + s.taken.at_maker),
  at_jyt: q6(s.free.at_jyt + s.taken.at_jyt),
  at_weaver: q6(s.free.at_weaver + s.taken.at_weaver),
})

const none = (): FabricPlaces => ({ at_maker: 0, at_jyt: 0, at_weaver: 0 })

export type FabricItem = { inventory_item_id: string; raw_material_ids: string[] }

/** PURE: which place a partner's warehouse is, to this producer. */
export const placeOfHolder = (holderId: string | null, makerId: string | null, weaverId: string | null): keyof FabricPlaces =>
  holderId && holderId === makerId ? "at_maker" : holderId && holderId === weaverId ? "at_weaver" : "at_jyt"

export async function readFabricStock(
  container: any,
  input: { producer_partner_id: string; design_id: string; items: FabricItem[]; maker_partner_id?: string | null }
): Promise<Map<string, FabricStock>> {
  const out = new Map<string, FabricStock>()
  if (!input.items.length) return out
  const itemIds = input.items.map((i) => i.inventory_item_id)
  const materialIds = Array.from(new Set(input.items.flatMap((i) => i.raw_material_ids)))
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const [offers, earmarks, lines, weaving, makers] = await Promise.all([
    listJytOffers(container, input.producer_partner_id, { design_id: input.design_id }),
    bills.listMaterialEarmarks(
      { held_for_partner_id: input.producer_partner_id, inventory_item_id: itemIds, status: "active" },
      { select: ["id", "holder_partner_id"], take: null }
    ),
    bills.listPurchaseBillMaterials(
      {
        design_id: input.design_id,
        producer_partner_id: input.producer_partner_id,
        inventory_item_id: itemIds,
        status: ["awaiting_payment", "active"],
      },
      { take: null }
    ),
    materialIds.length
      ? (container.resolve(RAW_MATERIAL_MODULE) as any).listMaterialWeavings({ raw_material_id: materialIds }, { take: null })
      : [],
    readFabricMakers(container, {
      producerId: input.producer_partner_id,
      materialsByItem: Object.fromEntries(input.items.map((i) => [i.inventory_item_id, i.raw_material_ids])),
    }),
  ])
  const holderOf = new Map<string, string | null>((earmarks as any[]).map((e) => [e.id, e.holder_partner_id ?? null]))
  const maker = input.maker_partner_id ?? null
  for (const item of input.items) {
    const said = (weaving as any[]).find((w) => item.raw_material_ids.includes(w.raw_material_id))
    const fabric_maker = item.raw_material_ids.map((m) => makers[m]).find(Boolean) ?? null
    const weaver = fabric_maker?.id ?? null
    const free = none()
    const taken = none()
    const add = (to: FabricPlaces, place: keyof FabricPlaces, n: number) => {
      to[place] = q6(to[place] + Math.max(0, n))
    }
    for (const o of offers) {
      if (o.inventory_item_id !== item.inventory_item_id) continue
      add(free, o.earmark_id ? placeOfHolder(holderOf.get(o.earmark_id) ?? null, maker, weaver) : "at_jyt", o.available_quantity)
    }
    for (const l of lines as any[]) {
      if (l.inventory_item_id !== item.inventory_item_id) continue
      const there = !!l.received_at || (l.source === "earmark" && !l.transfer_id)
      add(taken, there ? placeOfHolder(l.maker_partner_id ?? null, maker, weaver) : "at_jyt", lineHeldQuantity(l))
    }
    add(free, "at_weaver", Number(said?.ready_quantity ?? 0))
    out.set(item.inventory_item_id, {
      free,
      taken,
      weave_days: said?.days_min && said?.days_max ? { min: said.days_min, max: said.days_max } : null,
      fabric_maker,
    })
  }
  return out
}

// ─── What staff say about weaving ───────────────────────────────────────────

export type MaterialWeavingInput = { days: WeavingDays; ready_quantity: number | null }

export async function setMaterialWeaving(container: any, rawMaterialId: string, input: Partial<MaterialWeavingInput>, by: string | null) {
  const materials: any = container.resolve(RAW_MATERIAL_MODULE)
  if (!(await materials.listRawMaterials({ id: rawMaterialId }, { select: ["id"], take: 1 })).length) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Raw material ${rawMaterialId} not found`)
  }
  const change = {
    ...(input.days === undefined ? {} : { days_min: input.days?.min ?? null, days_max: input.days?.max ?? null }),
    ...(input.ready_quantity === undefined ? {} : { ready_quantity: input.ready_quantity }),
    updated_by: by,
  }
  const read = async () => (await materials.listMaterialWeavings({ raw_material_id: rawMaterialId }, { take: 1 }))[0]
  let row = await read()
  if (!row) {
    // Two at once: the second meets the unique index and edits the first's row.
    await materials.createMaterialWeavings({ raw_material_id: rawMaterialId, ...change }).catch(async (e: unknown) => {
      if (!(await read())) throw e
    })
    row = await read()
  }
  await materials.updateMaterialWeavings({ id: row.id, ...change })
  return weavingView(await read())
}

export async function getMaterialWeaving(container: any, rawMaterialId: string) {
  const [row] = await (container.resolve(RAW_MATERIAL_MODULE) as any).listMaterialWeavings({ raw_material_id: rawMaterialId }, { take: 1 })
  return weavingView(row)
}

const weavingView = (row: any) => ({
  days: row?.days_min && row?.days_max ? { min: row.days_min as number, max: row.days_max as number } : null,
  ready_quantity: (row?.ready_quantity ?? null) as number | null,
  updated_at: row?.updated_at ?? null,
})
