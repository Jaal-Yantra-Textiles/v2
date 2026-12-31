import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { listSupplierCatalog } from "../api/partners/purchases/lib/suppliers"
import designInventoryOrderLink from "../links/design-inventory-order"
import DesignInventoryLink from "../links/design-inventory-link"
import { DESIGN_MODULE } from "../modules/designs"
import { fullPriceHolds } from "../modules/design_inquiry/lib/sample"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { JYT_MATERIAL_CURRENCY, jytMaterialConfig, jytPack, whyNotOffered } from "../modules/inventory_orders/lib/jyt-material"
import { orderPayableCeiling } from "../modules/inventory_orders/lib/order-charges"
import { resolveCoreLocationIds } from "../workflows/consumption-logs/lib/apply-to-inventory"
import { resolvePartnerLocation } from "../workflows/production-runs/lib/partner-location"
import { readDesignFabric } from "./design-fabric"
import { type JytOffer, listJytOffers, pickJytOffer } from "./jyt-materials"
import { readFabricMakers } from "./material-suppliers"
import { type PlanFabricInput, type PlanMakerInput, type PlanOffer, pieceCostPlan } from "./piece-cost-plan"
import { listEstimateRequests } from "./producer-estimate-requests"

/**
 * The design's cost plan, as its OWNER reads it: the caller checks who asks.
 * Reads only. No cost price of JYT's supplier is in it: `unit_price` is what a
 * producer is asked, and the fabric's maker is a name.
 */
export async function readPieceCostPlan(
  container: any,
  input: { producer_partner_id: string; design_id: string; pieces?: number | null; maker_response_ids?: string[] }
) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const design: any = await (container.resolve(DESIGN_MODULE) as any).retrieveDesign(input.design_id, {
    select: ["id", "production_cost", "cost_breakdown", "cost_currency"],
  })
  const [{ data: links }, requests] = await Promise.all([
    query.graph({
      entity: DesignInventoryLink.entryPoint,
      fields: ["inventory_item_id", "planned_quantity", "in_piece", "inventory_item.id", "inventory_item.title", "inventory_item.thumbnail", "inventory_item.raw_materials.*"],
      filters: { design_id: input.design_id },
    }),
    listEstimateRequests(container, input.design_id, input.producer_partner_id),
  ])
  const rows = ((links ?? []) as any[]).filter((l) => l.inventory_item)
  const itemIds = rows.map((l) => l.inventory_item_id as string)
  const materials = new Map(rows.map((l) => [l.inventory_item_id, [l.inventory_item.raw_materials].flat().filter(Boolean)[0] ?? null]))

  const [offers, bought, makers] = await Promise.all([
    readFabricOffers(container, input, itemIds, materials),
    readBought(container, input, itemIds),
    readFabricMakers(query, {
      designId: input.design_id,
      materialsByItem: Object.fromEntries([...materials].filter(([, rm]) => rm).map(([id, rm]) => [id, [rm.id]])),
      producerId: input.producer_partner_id,
    }),
  ])
  const cfg = jytMaterialConfig()
  const ownWork = design.cost_breakdown?.production_cost_source === "partner_entered" ? Number(design.production_cost) : 0
  return pieceCostPlan({
    pieces: input.pieces ?? latestPieces(requests),
    fee_bps: cfg.fee_bps,
    gst_bps: cfg.gst_bps,
    fabrics: rows.map((l): PlanFabricInput => {
      const rm: any = materials.get(l.inventory_item_id)
      const files: unknown[] = Array.isArray(rm?.media?.files) ? rm.media.files : []
      return {
        inventory_item_id: l.inventory_item_id,
        name: String(l.inventory_item.title ?? rm?.name ?? l.inventory_item_id),
        photo: (files.find((f) => typeof f === "string") as string | undefined) ?? l.inventory_item.thumbnail ?? null,
        unit: rm?.unit_of_measure ?? null,
        per_piece: l.planned_quantity == null ? null : Number(l.planned_quantity),
        in_piece: l.in_piece ?? null,
        made_by: (rm && makers[rm.id]?.name) || null,
        bought: bought.get(l.inventory_item_id) ?? null,
        offer: offers.get(l.inventory_item_id) ?? null,
      }
    }),
    makers: planMakersFrom(requests, new Date()),
    chosen_makers: input.maker_response_ids,
    own_work: ownWork > 0 ? { per_piece: ownWork, currency_code: String(design.cost_currency || JYT_MATERIAL_CURRENCY).toLowerCase() } : null,
  })
}

const isLive = (r: any) => !r.cancelled_at

/** The pieces to start from: the job already given, else the newest request; a sample stands for its full order. */
export function latestPieces(requests: any[]): number | null {
  const of = (r: any) => Number(r.purpose === "sample" ? r.full_quantity : r.facets?.quantity) || null
  const newest = [...requests].filter(isLive).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
  const accepted = newest.find((r) => r.purpose !== "sample" && r.estimates.some((e: any) => e.accepted_at))
  const first = accepted ?? newest[0]
  return first ? of(first) : null
}

/**
 * PURE: every maker's price that can stand in the plan. A sample's own price is
 * never one: a sample counts with the full-order price given beside it, while
 * that holds and until its full order exists.
 */
export function planMakersFrom(requests: any[], now: Date): PlanMakerInput[] {
  const byId = new Map(requests.map((r) => [r.id, r]))
  // The same work twice in one chain is two jobs; asked twice apart it is one.
  const slotOf = (r: any) => {
    let nth = 0
    const seen = new Set([r.id])
    for (let p = byId.get(r.after_request_id); p && !seen.has(p.id); p = byId.get(p.after_request_id)) {
      seen.add(p.id)
      if (p.facets?.technique === r.facets?.technique) nth++
    }
    return `${r.facets?.technique}#${nth}`
  }
  const out: PlanMakerInput[] = []
  for (const r of requests.filter(isLive)) {
    const sample = r.purpose === "sample"
    if (sample && (r.sample?.full_request_id || r.sample?.decision?.decision === "stop")) continue
    for (const e of r.estimates as any[]) {
      const base = {
        response_id: e.response_id,
        request_id: r.id,
        slot: slotOf(r),
        technique: String(r.facets?.technique ?? ""),
        maker: e.maker,
      }
      const priced = (kind: PlanMakerInput["kind"], p: any) => {
        if (!(Number(p.unit_price) > 0)) return
        out.push({
          ...base,
          kind,
          unit_price: Number(p.unit_price),
          setup_fee: Number(p.setup_fee) || 0,
          currency_code: String(p.currency_code || e.currency_code || JYT_MATERIAL_CURRENCY).toLowerCase(),
          for_quantity: Number(p.quantity) || null,
          lead_time_days: p.lead_time_days ?? null,
          firm_until: p.firm_until ?? null,
        })
      }
      if (sample) {
        if (e.full_order && fullPriceHolds(e.full_order, now)) priced("firm", e.full_order)
      } else if (e.state === "accepted" || e.state === "firm") {
        if (["piece", "set"].includes(e.unit ?? "piece")) priced(e.state, e)
      } else if (e.state === "waiting_sample") {
        // Their earlier price until they confirm or change it with the sample.
        if (["piece", "set"].includes(e.unit ?? "piece")) priced("estimate", e)
      } else if (e.state === "awaiting" && e.from_rate_card?.fits_quantity && e.from_rate_card.total != null) {
        const card = e.from_rate_card
        priced("estimate", { ...card, quantity: r.facets?.quantity, lead_time_days: card.lead_days })
      }
    }
  }
  return out
}

/** Where each fabric can come from, and what a producer is asked for it. */
export async function readFabricOffers(
  container: any,
  input: { producer_partner_id: string; design_id: string },
  itemIds: string[],
  materials: Map<string, any>
): Promise<Map<string, PlanOffer>> {
  const out = new Map<string, PlanOffer>()
  if (!itemIds.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const [jyt, { data: levels }, { coreLocationIds }, own] = await Promise.all([
    listJytOffers(container, input.producer_partner_id, { design_id: input.design_id }),
    query.graph({ entity: "inventory_level", fields: ["inventory_item_id", "location_id"], filters: { inventory_item_id: itemIds } }),
    resolveCoreLocationIds(container),
    resolvePartnerLocation(container, input.producer_partner_id).catch(() => null),
  ])
  const places = (id: string) => ((levels ?? []) as any[]).filter((l) => l.inventory_item_id === id).map((l) => l.location_id as string)
  const sold: any[] = itemIds.some((id) => !jyt.some((o) => o.inventory_item_id === id) && places(id).some((p) => !coreLocationIds.has(p)))
    ? await listSupplierCatalog(container, [input.producer_partner_id])
    : []
  for (const id of itemIds) {
    const rm = materials.get(id)
    const offer: JytOffer | undefined = pickJytOffer(jyt.filter((o) => o.inventory_item_id === id), {})
    if (offer) {
      out.set(id, {
        from: "jyt",
        seller: "JYT",
        unit_price: offer.unit_cost,
        currency_code: JYT_MATERIAL_CURRENCY,
        available: offer.available_quantity,
        pack: offer.pack,
        location_id: offer.source === "jyt_location" ? offer.location_id : null,
        earmark_id: offer.earmark_id,
      })
      continue
    }
    if (!rm) continue
    const at = places(id)
    const listed = Number(rm.unit_cost) > 0 && rm.cost_currency
      ? { unit_price: Number(rm.unit_cost), currency_code: String(rm.cost_currency).toLowerCase() }
      : null
    if (own?.location_id && at.includes(own.location_id)) {
      if (listed) out.set(id, { from: "own", seller: null, available: null, ...listed })
      continue
    }
    const seller = sold
      .filter((s) => s.id === id && s.unit_price > 0 && s.currency_code)
      .sort((a, b) => a.unit_price - b.unit_price)[0]
    if (seller) {
      out.set(id, { from: "partner", seller: seller.supplier?.name ?? null, unit_price: seller.unit_price, currency_code: seller.currency_code, available: null })
      continue
    }
    // On nobody's shelf, or on JYT's with none free: JYT is asked for it.
    if (at.every((p) => coreLocationIds.has(p)) && !whyNotOffered(rm)) {
      out.set(id, { from: "jyt_ask", seller: "JYT", unit_price: Number(rm.unit_cost), currency_code: JYT_MATERIAL_CURRENCY, available: 0, pack: jytPack(rm) })
    }
  }
  return out
}

/** Fabric already taken from JYT or bought from a partner for this design, per item, at what was asked for it. */
async function readBought(container: any, input: { producer_partner_id: string; design_id: string }, itemIds: string[]) {
  const out = new Map<string, { quantity: number; amount: number }>()
  const add = (id: string, quantity: number, amount: number) => {
    if (!itemIds.includes(id)) return
    const had = out.get(id) ?? { quantity: 0, amount: 0 }
    out.set(id, { quantity: had.quantity + quantity, amount: Math.round((had.amount + amount) * 100) / 100 })
  }
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const [lines, fabric, { data: linked }] = await Promise.all([
    svc.listPurchaseBillMaterials(
      { design_id: input.design_id, producer_partner_id: input.producer_partner_id, status: ["awaiting_payment", "active"] },
      { take: null }
    ),
    readDesignFabric(container, input),
    query.graph({ entity: designInventoryOrderLink.entryPoint, fields: ["inventory_orders_id"], filters: { design_id: input.design_id } }),
  ])
  // A free replacement stands in for fabric already counted.
  for (const l of lines as any[]) if (!l.replaces_line_id) add(l.inventory_item_id, Number(l.quantity), Number(l.amount))

  const orderIds = Array.from(
    new Set([
      ...fabric.filter((f) => f.for_this_design).flatMap((f) => f.purchase_ids),
      ...((linked ?? []) as any[]).map((l) => l.inventory_orders_id as string),
    ])
  )
  if (!orderIds.length) return out
  const { data: orders } = await query.graph({
    entity: "inventory_orders",
    fields: ["*", "orderlines.*", "orderlines.inventory_items.id", "charges.*"],
    filters: { id: orderIds, buyer_partner_id: input.producer_partner_id, status: { $ne: "Cancelled" } },
  })
  for (const o of (orders ?? []) as any[]) {
    if (String(o.currency_code || "inr").toLowerCase() !== "inr") continue
    const live = (o.orderlines ?? []).filter((l: any) => l && !l.deleted_at)
    const value = (l: any) => Number(l.price) * Number(l.quantity)
    const goods = live.reduce((s: number, l: any) => s + value(l), 0)
    const asked = orderPayableCeiling(o, (o.charges ?? []).filter((c: any) => c && !c.deleted_at))
    for (const l of live) {
      const id = [l.inventory_items].flat().filter(Boolean)[0]?.id
      if (id && goods > 0) add(id, Number(l.quantity), (asked * value(l)) / goods)
    }
  }
  return out
}
