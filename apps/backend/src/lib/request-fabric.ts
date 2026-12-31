import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { JYT_MATERIAL_LENGTH_UNITS, lineHeldQuantity, q6 } from "../modules/inventory_orders/lib/jyt-material"
import { NO_FABRIC_PICKED, pickedFabric } from "../modules/design_inquiry/lib/fabric-options"
import { type RequestMaterial } from "../modules/design_inquiry/lib/sample"
import { listJytOffers } from "./jyt-materials"

/**
 * Can JYT give the fabric of a price request now, or does it have to be woven?
 * Worked out each time it is read, for the sample and the full order apart.
 *
 * 🔴 What counts as there for THIS producer: JYT's free stock, stock held for
 * them (also when all of it is reserved, so free stock reads 0), and what this
 * design already took and has not cut. Never a date and never a promise: JYT
 * confirms the weaving time and price.
 */
export type FabricNeed = {
  metres: number | null
  /** `unknown`: no metres for one piece, not a fabric by the metre, or the stock could not be read. */
  state: "in_stock" | "woven_to_order" | "unknown"
  missing: number
}

export type FabricSupply = {
  inventory_item_id: string
  name: string
  /** Metres there for this producer and design now. */
  ready: number
  asked: FabricNeed
  /** On a sample: the same for the full order. */
  full: FabricNeed | null
  /** Of the metres that are ready, those already at a maker's, by maker id. */
  held_at: Record<string, number>
}

/** PURE */
export function fabricNeed(perPiece: unknown, pieces: number, ready: number, known: boolean): FabricNeed {
  const each = Number(perPiece)
  if (!known || !(each > 0) || !(pieces > 0)) return { metres: null, state: "unknown", missing: 0 }
  const metres = q6(each * pieces)
  const missing = q6(Math.max(0, metres - ready))
  return { metres, missing, state: missing > 0 ? "woven_to_order" : "in_stock" }
}

export type FabricAsk = {
  id: string
  materials: RequestMaterial[] | null | undefined
  pieces: number
  full_pieces?: number | null
}

/** Each ask's JYT fabrics, by ask id. One read of the stock for all of them. */
export async function readRequestFabric(
  container: any,
  input: { producer_partner_id: string; design_id: string; asks: FabricAsk[] }
): Promise<Map<string, FabricSupply[]>> {
  const out = new Map<string, FabricSupply[]>()
  const jyt = (a: FabricAsk) => (a.materials ?? []).filter((m) => m.source === "jyt" && m.inventory_item_id)
  const itemIds = Array.from(new Set(input.asks.flatMap((a) => jyt(a).map((m) => m.inventory_item_id as string))))
  if (!itemIds.length) return out

  // 🔁 The ONE place that reads the metres here. `readFabricStock` (lib/fabric-stock.ts,
  // the shipping API) takes this over once it is on main: `ready` below becomes its
  // free + taken metres. It wants `assertMakerForDesignFabric` checked first.
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const [offers, lines, { data: items }] = await Promise.all([
    // Not being able to read the stock must not take the makers' prices off the screen.
    listJytOffers(container, input.producer_partner_id, { design_id: input.design_id }).catch((e: any) => {
      container.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[request-fabric] stock not read: ${e?.message ?? e}`)
      return null
    }),
    (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillMaterials(
      {
        design_id: input.design_id,
        producer_partner_id: input.producer_partner_id,
        inventory_item_id: itemIds,
        status: ["awaiting_payment", "active"],
      },
      { take: null }
    ),
    query.graph({ entity: "inventory_item", fields: ["id", "raw_materials.unit_of_measure"], filters: { id: itemIds } }),
  ])
  const ready = new Map<string, number>()
  const add = (id: string, n: number) => ready.set(id, q6((ready.get(id) ?? 0) + Math.max(0, n)))
  const heldAt = new Map<string, Record<string, number>>()
  const hold = (id: string, maker: string | null | undefined, n: number) => {
    if (!maker || !(n > 0)) return
    const at = heldAt.get(id) ?? {}
    heldAt.set(id, { ...at, [maker]: q6((at[maker] ?? 0) + n) })
  }
  for (const o of offers ?? []) {
    add(o.inventory_item_id, o.available_quantity)
    if (o.source === "earmark") hold(o.inventory_item_id, o.holder_partner_id, o.available_quantity)
  }
  for (const l of lines as any[]) {
    add(l.inventory_item_id, lineHeldQuantity(l))
    if (l.source === "earmark" || l.received_at) hold(l.inventory_item_id, l.maker_partner_id, lineHeldQuantity(l))
  }
  const byMetre = new Set(
    ((items ?? []) as any[])
      .filter((i) => JYT_MATERIAL_LENGTH_UNITS.includes([i.raw_materials].flat().filter(Boolean)[0]?.unit_of_measure))
      .map((i) => i.id)
  )
  for (const a of input.asks) {
    const rows = jyt(a).map((m): FabricSupply => {
      const id = m.inventory_item_id as string
      const have = ready.get(id) ?? 0
      const known = !!offers && byMetre.has(id)
      return {
        inventory_item_id: id,
        name: m.name,
        ready: have,
        asked: fabricNeed(m.metres_per_piece, a.pieces, have, known),
        full: a.full_pieces ? fabricNeed(m.metres_per_piece, a.full_pieces, have, known) : null,
        held_at: heldAt.get(id) ?? {},
      }
    })
    if (rows.length) out.set(a.id, rows)
  }
  return out
}

/**
 * The fabric a sample will be made from, checked as its price is accepted: one
 * is picked, and it has not run out since. Null on a request with no choice.
 */
export async function assertPickedFabricStands(container: any, inquiry: any): Promise<RequestMaterial | null> {
  if (!inquiry.pick_one_fabric) return null
  const picked = pickedFabric(inquiry)
  if (!picked) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NO_FABRIC_PICKED)
  if (picked.source !== "jyt" || !inquiry.picked_fabric_in_stock) return picked
  const [now] =
    (
      await readRequestFabric(container, {
        producer_partner_id: inquiry.requested_by_partner_id,
        design_id: inquiry.design_id,
        asks: [{ id: inquiry.id, materials: [picked], pieces: Number(inquiry.facets?.quantity) }],
      })
    ).get(inquiry.id) ?? []
  if (now?.asked.state === "woven_to_order") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${picked.name} has run out since you picked it: ${now.ready} m left, ${now.asked.metres} m needed. Pick another fabric, or pick this one again to have it woven to order.`
    )
  }
  return picked
}

/** For the MAKER: ready or to be woven, never an amount in stock, a price or who it is bought from. */
export const fabricForMaker = (supply: FabricSupply | undefined) =>
  supply ? { fabric: supply.asked.state, full_fabric: supply.full?.state ?? null } : {}
