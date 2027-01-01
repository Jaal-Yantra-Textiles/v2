/**
 * What JYT's inspection of a request costs, read for the screens and again
 * when a price is accepted. The fee itself is pure, in
 * modules/inventory_orders/lib/inspection-fee.ts; this file says what "the
 * order" is worth.
 *
 * 🔴 A figure that is not known is said, never counted as 0: the fee would be
 * short without a word. The producer's own fabric is not counted, nor what a
 * maker brings inside their price. A maker's own fabric with its own price is.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { type FabricOffer, replacedItems, withoutReplaced } from "../modules/design_inquiry/lib/own-fabric-offer"
import type { RequestMaterial } from "../modules/design_inquiry/lib/sample"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { INSPECTION_RULE, type InspectionPrice, priceInspection } from "../modules/inventory_orders/lib/inspection-fee"
import {
  jytMaterialConfig,
  lineHeldQuantity,
  minimumAttachQuantity,
  priceJytMaterial,
  q6,
  unitCostFor,
} from "../modules/inventory_orders/lib/jyt-material"
import { paise } from "../modules/inventory_orders/lib/paise"
import { readDesignFabric } from "./design-fabric"
import { ownFabricFor, readFabricOffers as readMakerFabrics } from "./maker-fabric-offer"
import { type PlanOffer } from "./piece-cost-plan"
import { readFabricOffers } from "./read-piece-cost-plan"

export type InspectionQuote =
  | { price: InspectionPrice; why: null }
  /** Why the amount cannot be said yet, in the producer's words. */
  | { price: null; why: string }

/** One fabric of the order: what is taken or bought already, at what it cost, and today's price for the rest. */
export type OrderFabric = {
  name: string
  unit: string | null
  /** For the whole order; null when nobody said how much a piece takes. */
  needed: number | null
  taken: { quantity: number; value: number }
  offer: Pick<PlanOffer, "from" | "unit_price" | "currency_code" | "available" | "pack"> | null
}

/** JYT's fee on its fabric, as far as the order's value holds it. */
export const countedFee = (fee: unknown) => (INSPECTION_RULE.counts_jyt_fabric_fee ? Number(fee) : 0)

/** PURE: the fabric of an order before GST and courier, or the first one whose price is not known. */
export function orderFabricValue(fabrics: OrderFabric[], feeBps: number): { value: number } | { unknown: string; missing: "metres" | "price" } {
  let total = 0
  for (const f of fabrics) {
    total += paise(f.taken.value)
    if (f.needed === null) {
      if (f.taken.quantity > 0) continue
      return { unknown: f.name, missing: "metres" }
    }
    const missing = q6(f.needed - f.taken.quantity)
    if (missing <= 0) continue
    if (f.offer?.from === "own") continue
    if (!f.offer || f.offer.currency_code !== "inr" || !(f.offer.unit_price > 0)) return { unknown: f.name, missing: "price" }
    if (f.offer.from === "partner") {
      total += paise(f.offer.unit_price * missing)
      continue
    }
    // As the fabric is billed: JYT's smallest amount, its price for whole rolls, and its fee.
    const available = f.offer.from === "jyt" && f.offer.available !== null && f.offer.available >= missing ? f.offer.available : missing + 1000
    const quantity = Math.max(missing, minimumAttachQuantity({ unit: f.unit, available }) ?? 0)
    const { unit_cost } = unitCostFor({ unit_cost: f.offer.unit_price, quantity, pack: f.offer.pack, available })
    const p = priceJytMaterial({ unit_cost, quantity, fee_bps: feeBps, gst_bps: 0 })
    total += paise(p.cost_amount) + paise(countedFee(p.fee_amount))
  }
  return { value: total / 100 }
}

const MAX_STAGES = 20
const live = (rows: any[] | null | undefined) => (rows ?? []).filter((r) => r && !r.deleted_at)
const bought = (m: RequestMaterial) => m.source === "jyt" || m.source === "partner"

/** What each fabric costs, and what of it this design already has. */
async function readFabric(container: any, input: { producer_partner_id: string; design_id: string }, itemIds: string[]) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const { data: items } = itemIds.length
    ? await query.graph({ entity: "inventory_item", fields: ["id", "raw_materials.*"], filters: { id: itemIds } })
    : { data: [] }
  const materials = new Map<string, any>((items ?? []).map((i: any) => [i.id, [i.raw_materials].flat().filter(Boolean)[0] ?? null]))
  const [offers, lines, jobs, fabric] = await Promise.all([
    readFabricOffers(container, input, itemIds, materials),
    svc.listPurchaseBillMaterials(
      { design_id: input.design_id, producer_partner_id: input.producer_partner_id, status: ["awaiting_payment", "active"] },
      { take: null }
    ),
    svc.listPurchaseBillJobs({ design_id: input.design_id }, { take: null }),
    readDesignFabric(container, input),
  ])
  return { materials, offers, lines: lines as any[], jobs: jobs as any[], purchase_ids: fabric.filter((f) => f.for_this_design).flatMap((f) => f.purchase_ids) }
}

/** Goods bought from other partners, per fabric: the goods alone, without courier or GST. */
async function readPurchased(container: any, input: { producer_partner_id: string }, ids: string[], billIds: string[]) {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const bills: any[] = billIds.length ? await svc.listPurchaseBills({ id: billIds }, { relations: ["orders"], take: null }) : []
  const orderIds = Array.from(new Set([...ids, ...bills.flatMap((b) => live(b.orders).map((o: any) => o.id as string))]))
  const out: Array<{ item_id: string | null; name: string; quantity: number; value: number }> = []
  if (!orderIds.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "currency_code", "orderlines.*", "orderlines.inventory_items.id", "orderlines.inventory_items.title"],
    filters: { id: orderIds, buyer_partner_id: input.producer_partner_id, status: { $ne: "Cancelled" } },
  })
  for (const o of (data ?? []) as any[]) {
    if (String(o.currency_code || "inr").toLowerCase() !== "inr") continue
    for (const l of live(o.orderlines)) {
      const item = [l.inventory_items].flat().filter(Boolean)[0]
      out.push({
        item_id: item?.id ?? null,
        name: String(l.material_name ?? item?.title ?? "Fabric"),
        quantity: Number(l.quantity) || 0,
        value: (Number(l.price) || 0) * (Number(l.quantity) || 0),
      })
    }
  }
  return out
}

/**
 * Each answer's inspection, by response id. A sample has one price. For an
 * order it needs the maker's price; a later stage counts the earlier makers'
 * accepted prices and the first stage's fabric.
 *
 * `own_fabrics`: by response id, the maker's own fabric the producer takes with
 * that answer, in place of the one on the request.
 *
 * `inquiries` come with their `responses`. Throws when a record cannot be read:
 * the caller that agrees a price must not go on without it.
 */
export async function readInspectionQuotes(
  container: any,
  input: { producer_partner_id: string; design_id: string; inquiries: any[]; own_fabrics?: ReadonlyMap<string, FabricOffer> }
): Promise<Map<string, InspectionQuote>> {
  const out = new Map<string, InspectionQuote>()
  const orders: any[] = []
  for (const i of input.inquiries) {
    if (i.purpose !== "sample") orders.push(i)
    else for (const r of i.responses ?? []) out.set(r.id, { price: priceInspection(null), why: null })
  }
  if (!orders.length) return out

  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const chains = new Map<string, any[]>()
  for (const i of orders) {
    const chain = [i]
    while (chain[0].after_inquiry_id && chain.length < MAX_STAGES) {
      const [before] = await service.listDesignInquiries({ id: chain[0].after_inquiry_id }, { relations: ["responses"], take: 1 })
      if (!before || chain.some((c) => c.id === before.id)) break
      chain.unshift(before)
    }
    chains.set(i.id, chain)
  }
  const materialsOf = (chain: any[], own?: FabricOffer | null): RequestMaterial[] =>
    ((own ? withoutReplaced(chain[0], own) : chain[0]).facets?.materials ?? []).filter(bought)
  const itemIds = Array.from(new Set([...chains.values()].flatMap((c) => materialsOf(c).map((m) => m.inventory_item_id)).filter(Boolean))) as string[]
  const read = await readFabric(container, input, itemIds)
  const cfg = jytMaterialConfig()
  // An earlier maker already on the job in their own fabric: it is part of this order too.
  const inOwn = read.jobs.filter((j) => j.own_fabric && j.status !== "cancelled").map((j) => j.design_inquiry_response_id as string)
  const owns = new Map([...(await readMakerFabrics(container, inOwn)), ...(input.own_fabrics ?? [])])

  for (const i of orders) {
    const chain = chains.get(i.id)!
    const before = chain.slice(0, -1).map((c) => (c.responses ?? []).find((r: any) => r.accepted_at))
    for (const r of i.responses ?? []) {
      const answered = r.verdict && r.verdict !== "cannot_make" && Number(r.indicative_price) > 0
      if (!answered) {
        out.set(r.id, { price: null, why: "The amount shows when this maker has given their price." })
        continue
      }
      if (before.some((b) => !b)) {
        out.set(r.id, { price: null, why: "The amount shows when you have accepted the price of the maker before this one." })
        continue
      }
      const makers = [...before, r]
      const making = makers.reduce((sum, m) => sum + paise(Number(m.indicative_price)), 0)
      const firstMaker = makers[0].partner_id as string
      const own = owns.get(makers[0].id) ?? null
      const ownPrice = own ? ownFabricFor(own, Number(makers[0].quantity ?? chain[0].facets?.quantity ?? 1)) : null
      /** Fabric theirs stands in for: whatever was taken of it is not cut for this order. */
      const unneeded = own ? replacedItems(chain[0], own) : []
      const ofThis = new Set(makers.map((m) => m.id))
      const mine = new Set(read.jobs.filter((j) => ofThis.has(j.design_inquiry_response_id) && j.status !== "cancelled").map((j) => j.bill_id))
      const others = new Set(read.jobs.filter((j) => !ofThis.has(j.design_inquiry_response_id) && j.status !== "cancelled").map((j) => j.bill_id))

      const taken = new Map<string, { name: string; quantity: number; value: number }>()
      const add = (key: string, name: string, quantity: number, value: number) => {
        const had = taken.get(key) ?? { name, quantity: 0, value: 0 }
        taken.set(key, { name: had.name, quantity: q6(had.quantity + quantity), value: had.value + value })
      }
      for (const l of read.lines) {
        // Taken for a sample, a free replacement, at another maker, or on another job's bill: not this order's.
        if (l.for_sample_response_id || l.replaces_line_id || others.has(l.bill_id)) continue
        if (l.maker_partner_id && l.maker_partner_id !== firstMaker) continue
        if (unneeded.includes(l.inventory_item_id)) continue
        const all = Number(l.quantity)
        // On this order's own bill it is this order's; anywhere else only what is not cut yet.
        const metres = mine.has(l.bill_id) ? all : Math.min(all, lineHeldQuantity(l))
        if (!(metres > 0) || !(all > 0)) continue
        add(l.inventory_item_id, l.title ?? "Fabric", metres, ((Number(l.cost_amount) + countedFee(l.fee_amount)) * metres) / all)
      }
      const purchased = await readPurchased(container, input, read.purchase_ids, [...mine].filter(Boolean))
      for (const p of purchased) if (!p.item_id || !unneeded.includes(p.item_id)) add(p.item_id ?? `name:${p.name}`, p.name, p.quantity, p.value)

      const pieces = Number(r.quantity ?? i.facets?.quantity ?? 1)
      const fabrics: OrderFabric[] = materialsOf(chain, own).map((m) => {
        const key = m.inventory_item_id ?? `name:${m.name}`
        const have = taken.get(key) ?? { quantity: 0, value: 0 }
        taken.delete(key)
        return {
          name: m.name,
          unit: read.materials.get(key)?.unit_of_measure ?? null,
          needed: Number(m.metres_per_piece) > 0 ? q6(Number(m.metres_per_piece) * pieces) : null,
          taken: have,
          offer: read.offers.get(key) ?? null,
        }
      })
      // Fabric the design has that the request did not name is paid for all the same.
      for (const t of taken.values()) fabrics.push({ name: t.name, unit: null, needed: null, taken: t, offer: null })

      const worth = orderFabricValue(fabrics, cfg.fee_bps)
      out.set(
        r.id,
        "unknown" in worth
          ? {
              price: null,
              why:
                worth.missing === "metres"
                  ? `Say how much ${worth.unknown} one piece needs. The inspection is a share of the whole order, fabric included.`
                  : `There is no price for ${worth.unknown} now. The inspection is a share of the whole order, fabric included. Ask JYT for it, or go on without the inspection.`,
            }
          : { price: priceInspection((making + paise(worth.value) + paise(ownPrice ? ownPrice.cost + ownPrice.fee : 0)) / 100), why: null }
      )
    }
  }
  return out
}
