import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import DesignInventoryLink from "../links/design-inventory-link"
import { DESIGN_MODULE } from "../modules/designs"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import {
  JYT_SUPPLIER_ID,
  JYT_SUPPLIER_NAME,
  availableToAttach,
  cancelReleaseDecision,
  claimRefusal,
  cutSettlementDecision,
  cutSettlementPaymentCase,
  earmarkedKeysByRun,
  holdLapsed,
  jytPack,
  isLiveLine,
  jytMaterialConfig,
  lineHeldQuantity,
  OWED_LINE_STATUSES,
  leftoverDecision,
  leftoverQuantity,
  materialHoldsJob,
  minimumAttachQuantity,
  minimumRefusal,
  onAccountRefusal,
  planCutSettlement,
  planHoldDrawdown,
  planQualityFailure,
  producerFreightShare,
  q6,
  receiptOutcome,
  whyNotOffered,
  withdrawRefusal,
  type CutSettlementPaymentCase,
  type JytPack,
  type MaterialJobHold,
  type QualityRemedy,
} from "../modules/inventory_orders/lib/jyt-material"
import { billEffectiveTotal, billPaidSoFar, billRefundedTotal, billReleased, billSettledSoFar, billWaivedSoFar, nextBillStatus } from "../modules/inventory_orders/lib/purchase-bill"
import { CONSUMPTION_LOG_MODULE } from "../modules/consumption_log"
import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { markMetresStated, metresAfterTakeBack } from "./jyt-material-metres"
import { PARTNER_MODULE } from "../modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { moveBillTotal, withBillLock } from "./bill-total"
import { resolveCoreLocationIds } from "../workflows/consumption-logs/lib/apply-to-inventory"
import { findEarlierStage } from "../workflows/design-inquiries/earlier-stage"
// From lib/payments, NOT workflows/inventory_orders/purchase-bill: that file
// loads the send-to-partner workflow, and this file sits on the consumption path.
import { cancelOpenBillPayment } from "./payments/cancel-open-bill-payment"
import { cancelMaterialTransfer, createMaterialTransfer, receiveMaterialTransfer } from "../workflows/inventory-transfers/material-transfer"
import { resolvePartnerLocation } from "../workflows/production-runs/lib/partner-location"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { fabricBell, tellCourierCost } from "./parcel-bells"
import { openMakers } from "./maker-search"

/**
 * Loaded on first use, not at import: start-estimate-job imports this file (a
 * cycle), and it pulls in the workflow graph, which this file — on the
 * consumption path and in many unit specs — must not load.
 */
function loadStartBillJobs(): typeof import("../workflows/design-inquiries/start-estimate-job").startBillJobs {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require("../workflows/design-inquiries/start-estimate-job").startBillJobs
}

/**
 * #2990 — JYT's own material for a producer's design: what is offered, the
 * claim on the stock, the hold, the way to the maker, and what happens when
 * the maker counts it in. The arithmetic lives in
 * `modules/inventory_orders/lib/jyt-material.ts` (pure); this file is the part
 * that reads and writes.
 */

export const JYT_MATERIAL_RESERVATION_SOURCE = "jyt-material"
export const JYT_EARMARK_RESERVATION_SOURCE = "jyt-earmark"
/** Stamped on the material transfer that takes a line's fabric to the maker. */
export const JYT_MATERIAL_TRANSFER_KEY = "jyt_material_line_id"

const MATERIAL_FIELDS = [
  "id",
  "title",
  "sku",
  "thumbnail",
  "raw_materials.id",
  "raw_materials.name",
  "raw_materials.unit_of_measure",
  "raw_materials.color",
  "raw_materials.composition",
  "raw_materials.width",
  "raw_materials.unit_cost",
  "raw_materials.cost_currency",
  "raw_materials.pack_size",
  "raw_materials.pack_discount_percent",
  "raw_materials.pack_discount_from_supplier",
  "raw_materials.media",
]

const rawOf = (item: any) => (Array.isArray(item?.raw_materials) ? item.raw_materials[0] : item?.raw_materials) ?? null

const photosOf = (item: any, rm: any): string[] => {
  const files: unknown[] = Array.isArray(rm?.media?.files) ? rm.media.files : []
  return Array.from(
    new Set([...files, item?.thumbnail].filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u)))
  )
}

/** One photo for each stock item, or null. */
export async function readItemPhotos(container: any, itemIds: string[]): Promise<Map<string, string | null>> {
  if (!itemIds.length) return new Map()
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "inventory_item",
    fields: ["id", "thumbnail", "raw_materials.media"],
    filters: { id: itemIds },
  })
  return new Map(((data ?? []) as any[]).map((i) => [i.id, photosOf(i, rawOf(i))[0] ?? null]))
}

const bills = (container: any): any => container.resolve(ORDER_INVENTORY_MODULE)

/** The single warehouse a maker receives into. 0 or 2+ warehouses is refused, as for staged jobs (#2935). */
export async function resolveMakerWarehouse(container: any, makerPartnerId: string): Promise<string> {
  const resolved: any = await resolvePartnerLocation(container, makerPartnerId).catch(() => null)
  if (!resolved?.location_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This maker does not have exactly one warehouse on record, so we cannot tell where the fabric should go. Ask JYT to set the maker's warehouse."
    )
  }
  return String(resolved.location_id)
}

export type JytOffer = {
  inventory_item_id: string
  raw_material_id: string | null
  title: string
  unit: string | null
  source: "jyt_location" | "earmark"
  location_id: string
  earmark_id: string | null
  /** An earmark: whose warehouse it is at. */
  holder_partner_id: string | null
  unit_cost: number
  /** The price for whole packs; null = none. */
  pack: JytPack | null
  /** Who gives the pack discount. Staff only: never shown to a producer. */
  pack_from_supplier: boolean
  available_quantity: number
  item: any
}

/** How much of each active earmark is still free: its quantity less live lines drawn on it. */
async function earmarkRemaining(container: any, earmarks: any[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!earmarks.length) return out
  const lines: any[] = await bills(container).listPurchaseBillMaterials(
    { earmark_id: earmarks.map((e) => e.id), status: ["awaiting_payment", "active"] },
    { take: null }
  )
  for (const e of earmarks) {
    const used = lines.filter((l) => l.earmark_id === e.id).reduce((s, l) => s + Number(l.quantity ?? 0), 0)
    out.set(e.id, q6(Math.max(0, Number(e.quantity ?? 0) - used)))
  }
  return out
}

/**
 * Everything JYT offers THIS producer: raw materials with a unit cost standing
 * at a JYT-owned location, plus JYT stock at a partner's warehouse earmarked
 * for them. One offer per material × place. No unit cost = not offered.
 */
export async function listJytOffers(
  container: any,
  producerPartnerId: string,
  opts: { design_id?: string | null } = {}
): Promise<JytOffer[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { coreLocationIds } = await resolveCoreLocationIds(container)
  const core = Array.from(coreLocationIds).filter(Boolean)

  const [{ data: levels }, earmarksAll] = await Promise.all([
    core.length
      ? query.graph({
          entity: "inventory_level",
          fields: ["inventory_item_id", "location_id", "stocked_quantity", "reserved_quantity"],
          filters: { location_id: core },
        })
      : Promise.resolve({ data: [] }),
    bills(container).listMaterialEarmarks({ held_for_partner_id: producerPartnerId, status: "active" }, { take: null }),
  ])
  const earmarks = ((earmarksAll ?? []) as any[]).filter(
    (e) => !e.held_for_design_id || !opts.design_id || e.held_for_design_id === opts.design_id
  )
  const remaining = await earmarkRemaining(container, earmarks)

  const itemIds = Array.from(
    new Set([...(levels ?? []).map((l: any) => l.inventory_item_id), ...earmarks.map((e) => e.inventory_item_id)].filter(Boolean))
  ) as string[]
  if (!itemIds.length) return []
  const { data: items } = await query.graph({ entity: "inventory_item", fields: MATERIAL_FIELDS, filters: { id: itemIds } })
  const itemById = new Map<string, any>((items ?? []).map((i: any) => [i.id, i]))

  const offers: JytOffer[] = []
  const base = (item: any, rm: any) => ({
    inventory_item_id: item.id as string,
    raw_material_id: (rm?.id ?? null) as string | null,
    title: String(item.title ?? rm?.name ?? item.sku ?? item.id),
    unit: (rm?.unit_of_measure ?? null) as string | null,
    item,
  })
  for (const l of (levels ?? []) as any[]) {
    const item = itemById.get(l.inventory_item_id)
    const rm = rawOf(item)
    if (!item || whyNotOffered(rm)) continue
    const available = availableToAttach({ stocked: l.stocked_quantity, reserved: l.reserved_quantity })
    if (available <= 0) continue
    offers.push({ ...base(item, rm), source: "jyt_location", location_id: l.location_id, earmark_id: null, holder_partner_id: null, unit_cost: Number(rm.unit_cost), pack: jytPack(rm), pack_from_supplier: rm.pack_discount_from_supplier === true, available_quantity: available })
  }
  for (const e of earmarks) {
    const item = itemById.get(e.inventory_item_id)
    const rm = rawOf(item)
    if (!item) continue
    // The earmark's own cost (what JYT paid) wins over the listed one.
    const priced = e.unit_cost != null ? { unit_cost: Number(e.unit_cost), cost_currency: null } : rm
    if (whyNotOffered(priced)) continue
    const available = remaining.get(e.id) ?? 0
    if (available <= 0) continue
    // No pack price on cloth already at a maker: nobody can say those packs are still whole.
    offers.push({ ...base(item, rm), source: "earmark", location_id: e.location_id, earmark_id: e.id, holder_partner_id: e.holder_partner_id ?? null, unit_cost: Number(priced.unit_cost), pack: null, pack_from_supplier: false, available_quantity: available })
  }
  return offers.sort((a, b) => a.title.localeCompare(b.title))
}

/** The offers as "Buy materials" rows: the supplier-material shape, plus a `jyt` block. Additive only. */
export async function listJytMaterials(container: any, producerPartnerId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const offers = await listJytOffers(container, producerPartnerId)
  if (!offers.length) return []
  const cfg = jytMaterialConfig()
  const locationIds = Array.from(new Set(offers.map((o) => o.location_id)))
  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "address.city", "address.province"],
    filters: { id: locationIds },
  })
  const placeOf = new Map<string, string | null>(
    (locations ?? []).map((l: any) => [l.id, [l.address?.city, l.address?.province].filter(Boolean).join(", ") || null])
  )
  return offers.map((o) => {
    const rm = rawOf(o.item)
    return {
      id: o.inventory_item_id,
      title: o.title,
      sku: o.item.sku ?? null,
      thumbnail: o.item.thumbnail ?? null,
      photos: photosOf(o.item, rm),
      unit: o.unit,
      color: rm?.color ?? null,
      composition: rm?.composition || null,
      width: rm?.width || null,
      unit_price: o.unit_cost,
      currency_code: "inr",
      minimum_order_quantity: null,
      lead_time_days: null,
      supplier: { id: JYT_SUPPLIER_ID, name: JYT_SUPPLIER_NAME, logo: null, place: placeOf.get(o.location_id) ?? null },
      jyt: {
        source: o.source,
        location_id: o.source === "jyt_location" ? o.location_id : null,
        earmark_id: o.earmark_id,
        /** Already at a maker's warehouse, held for you. */
        at_maker: o.source === "earmark",
        available_quantity: o.available_quantity,
        /** The smallest attach allowed now (3 m, or the whole remainder when less is left); null = no minimum. */
        minimum_quantity: minimumAttachQuantity({ unit: o.unit, available: o.available_quantity }),
        fee_bps: cfg.fee_bps,
        gst_bps: cfg.gst_bps,
        /** The price for whole packs; null = none. */
        pack: o.pack,
      },
    }
  })
}

export type JytAskMaterial = {
  id: string
  title: string
  thumbnail: string | null
  photos: string[]
  unit: string | null
  color: string | null
  composition: string | null
  width: string | null
  /** Known to JYT but none free now, or no price yet. */
  why: "no_stock" | "no_price"
}

/**
 * JYT's own fabrics this producer cannot take right now: none free, or no
 * price. They can ask for one. No price, amount or place is told.
 */
export async function listJytAskMaterials(container: any, offered: Array<{ id: string }>): Promise<JytAskMaterial[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { coreLocationIds } = await resolveCoreLocationIds(container)
  const core = Array.from(coreLocationIds).filter(Boolean)
  if (!core.length) return []
  const { data: levels } = await query.graph({ entity: "inventory_level", fields: ["inventory_item_id"], filters: { location_id: core } })
  const taken = new Set(offered.map((o) => o.id))
  const ids = Array.from(new Set(((levels ?? []) as any[]).map((l) => l.inventory_item_id))).filter((id) => id && !taken.has(id))
  if (!ids.length) return []
  const { data: items } = await query.graph({ entity: "inventory_item", fields: MATERIAL_FIELDS, filters: { id: ids } })
  return ((items ?? []) as any[])
    .filter((i) => rawOf(i))
    .map((i): JytAskMaterial => {
      const rm = rawOf(i)
      return {
        id: i.id,
        title: String(i.title ?? rm.name ?? i.id),
        thumbnail: i.thumbnail ?? null,
        photos: photosOf(i, rm),
        unit: rm.unit_of_measure ?? null,
        color: rm.color ?? null,
        composition: rm.composition || null,
        width: rm.width || null,
        why: whyNotOffered(rm) ? "no_price" : "no_stock",
      }
    })
    .sort((a, b) => a.title.localeCompare(b.title))
}

/** Which of one material's offers is meant: the one named, else what is at a maker already, else the fullest JYT shelf. */
export function pickJytOffer(
  offers: JytOffer[],
  input: { location_id?: string | null; earmark_id?: string | null }
): JytOffer | undefined {
  if (input.earmark_id) return offers.find((o) => o.earmark_id === input.earmark_id)
  if (input.location_id) return offers.find((o) => o.source === "jyt_location" && o.location_id === input.location_id)
  return (
    offers.find((o) => o.source === "earmark") ??
    [...offers].sort((a, b) => b.available_quantity - a.available_quantity)[0]
  )
}

/** The one offer an attach is for. Someone else's earmark reads exactly like a missing one. */
export async function resolveJytOffer(
  container: any,
  input: { producer_partner_id: string; design_id: string; inventory_item_id: string; location_id?: string | null; earmark_id?: string | null }
): Promise<JytOffer> {
  const offers = (await listJytOffers(container, input.producer_partner_id, { design_id: input.design_id })).filter(
    (o) => o.inventory_item_id === input.inventory_item_id
  )
  const pick = pickJytOffer(offers, input)
  if (!pick) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "JYT does not have this material available for you right now.")
  }
  return pick
}

/** What a producer owes on account right now: the unpaid part of every bill carrying a live on-account line. */
export async function onAccountOutstanding(container: any, producerPartnerId: string): Promise<number> {
  const svc = bills(container)
  const lines: any[] = await svc.listPurchaseBillMaterials(
    // Closed lines are still owed for: the producer pays for what was attached.
    { producer_partner_id: producerPartnerId, terms: "on_account", status: OWED_LINE_STATUSES },
    { take: null }
  )
  const billIds = Array.from(new Set(lines.map((l) => l.bill_id).filter(Boolean)))
  if (!billIds.length) return 0
  const rows: any[] = await svc.listPurchaseBills({ id: billIds }, { relations: ["payments", "adjustments"], take: null })
  let owed = 0
  for (const b of rows) {
    if (b.status === "cancelled") continue
    // A waived step is not owed any more, though no money came in.
    const held = billPaidSoFar(b.payments ?? []) - billRefundedTotal(b.adjustments ?? []) + billWaivedSoFar(b.payments ?? [])
    owed += Math.max(0, billEffectiveTotal(b, b.adjustments ?? []) - held)
  }
  return Math.round(owed * 100) / 100
}

/**
 * Win the stock for a `claiming` line, or throw.
 *
 * 🔴 Two producers attaching the last metres at the same moment must not both
 * succeed. A read-then-write cannot promise that, so the check and the flip
 * happen in ONE transaction that first locks the row being shared: the stock
 * level (a JYT shelf) or the earmark. The second attach waits on that lock,
 * then reads with a fresh snapshot — which now includes the first one's line —
 * and is refused.
 *
 * `pending` on a JYT shelf = lines that won their claim but whose reservation
 * is not written yet; once it is, `reserved_quantity` carries them instead.
 */
export async function claimMaterialLine(
  container: any,
  input: {
    line_id: string
    next_status: "awaiting_payment" | "active"
    /**
     * On account: the producer whose limit this line counts against. The
     * limit is checked again here, under a per-producer lock, so two
     * on-account attaches at the same moment cannot both squeeze under it.
     */
    on_account_for?: string | null
  }
): Promise<void> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  await pg.transaction(async (trx: any) => {
    const found = await trx.raw(
      `select id, source, earmark_id, inventory_item_id, location_id, quantity, unit, amount, replaces_line_id, for_sample_response_id
         from inventory_purchase_bill_material where id = ? and status = 'claiming' and deleted_at is null`,
      [input.line_id]
    )
    const line = found?.rows?.[0]
    if (!line) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This material could not be set aside. Try again.")

    if (input.on_account_for) {
      // Held until this transaction ends: the attach before us has committed
      // its line (now counted in what is owed) before we read.
      await trx.raw(`select pg_advisory_xact_lock(hashtext(?))`, [`jyt-material-on-account:${input.on_account_for}`])
      const partners: any = container.resolve(PARTNER_MODULE)
      const partner = await partners.retrievePartner(input.on_account_for, {
        select: ["id", "materials_on_account", "materials_on_account_limit", "materials_on_account_unlimited"],
      })
      const refusal = onAccountRefusal({
        enabled: !!partner?.materials_on_account,
        unlimited: partner?.materials_on_account_unlimited === true,
        limit: partner?.materials_on_account_limit,
        outstanding: await onAccountOutstanding(container, input.on_account_for),
        amount: Number(line.amount),
      })
      if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)
    }

    let available = 0
    if (line.source === "earmark") {
      const locked = await trx.raw(
        `select quantity from inventory_material_earmark where id = ? and status = 'active' and deleted_at is null for update`,
        [line.earmark_id]
      )
      if (!locked?.rows?.[0]) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This fabric is no longer held for you.")
      }
      const used = await trx.raw(
        `select coalesce(sum(quantity), 0) as q from inventory_purchase_bill_material
          where earmark_id = ? and status in ('awaiting_payment', 'active') and deleted_at is null and id <> ?`,
        [line.earmark_id, line.id]
      )
      available = availableToAttach({ stocked: locked.rows[0].quantity, reserved: used?.rows?.[0]?.q ?? 0 })
    } else {
      const locked = await trx.raw(
        `select stocked_quantity, reserved_quantity from inventory_level
          where inventory_item_id = ? and location_id = ? and deleted_at is null for update`,
        [line.inventory_item_id, line.location_id]
      )
      const level = locked?.rows?.[0]
      if (!level) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "JYT no longer stocks this material there.")
      const pending = await trx.raw(
        `select coalesce(sum(quantity), 0) as q from inventory_purchase_bill_material
          where inventory_item_id = ? and location_id = ? and source = 'jyt_location' and reservation_id is null
            and status in ('awaiting_payment', 'active') and deleted_at is null and id <> ?`,
        [line.inventory_item_id, line.location_id, line.id]
      )
      available = availableToAttach({
        stocked: level.stocked_quantity,
        reserved: level.reserved_quantity,
        pending: pending?.rows?.[0]?.q ?? 0,
      })
    }

    const refusal =
      claimRefusal({ available, wanted: Number(line.quantity), unit: line.unit }) ??
      // Checked again here: what is left may have dropped under the minimum
      // since the producer looked (then only the whole remainder may go).
      // A free replacement is the failed metres, whatever they come to: no minimum.
      // Nor for a sample cut from cloth already at its maker.
      (line.replaces_line_id || (line.for_sample_response_id && line.source === "earmark") ? null : minimumRefusal({ unit: line.unit, available, wanted: Number(line.quantity) }))
    if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)

    await trx.raw(
      `update inventory_purchase_bill_material set status = ?, updated_at = now() where id = ? and status = 'claiming'`,
      [input.next_status, line.id]
    )
  })
}

/** Our hold on a JYT shelf (or, after the maker's count, on the maker's). */
export async function createLineReservation(
  container: any,
  line: { id: string; inventory_item_id: string; design_id: string; producer_partner_id: string },
  locationId: string,
  quantity: number
): Promise<string | null> {
  if (!(quantity > 0)) return null
  const inventory: any = container.resolve(Modules.INVENTORY)
  const created = await inventory.createReservationItems([
    {
      inventory_item_id: line.inventory_item_id,
      location_id: locationId,
      quantity,
      external_id: `${JYT_MATERIAL_RESERVATION_SOURCE}:${line.id}`,
      description: `JYT material set aside for design ${line.design_id}`,
      created_by: "system",
      metadata: { source: JYT_MATERIAL_RESERVATION_SOURCE, jyt_material_line_id: line.id, held_for_partner_id: line.producer_partner_id },
    },
  ])
  return (Array.isArray(created) ? created[0]?.id : created?.id) ?? null
}

async function dropReservation(container: any, reservationId: string | null | undefined) {
  if (!reservationId) return
  const inventory: any = container.resolve(Modules.INVENTORY)
  await inventory.deleteReservationItems([reservationId]).catch(() => null)
}

/**
 * Change a hold's size; returns the id that now holds it (null = none).
 *
 * 🔴 Medusa's `updateReservationItems` checks the NEW quantity against what is
 * free at the location WITHOUT giving back the old one. After a cut, stock
 * has already come off while the hold has not, so even shrinking it is
 * refused ("Not enough stock available"). A shrink is therefore drop + make
 * again, which frees the old hold first.
 */
async function resizeReservation(
  container: any,
  reservationId: string | null | undefined,
  quantity: number
): Promise<string | null> {
  if (!reservationId) return null
  const inventory: any = container.resolve(Modules.INVENTORY)
  const [old] = await inventory.listReservationItems({ id: reservationId }, { take: 1 })
  if (!old) return null
  if (Math.abs(Number(old.quantity) - quantity) < 1e-9) return old.id
  await inventory.deleteReservationItems([old.id])
  if (!(quantity > 0)) return null
  const created = await inventory.createReservationItems([
    {
      inventory_item_id: old.inventory_item_id,
      location_id: old.location_id,
      quantity,
      external_id: old.external_id ?? null,
      description: old.description ?? null,
      created_by: old.created_by ?? "system",
      metadata: old.metadata ?? null,
      // Never more than what stands there: when stock reads lower than the
      // hold (a count corrected by hand), the hold may not block the cut.
      allow_backorder: true,
    },
  ])
  return (Array.isArray(created) ? created[0]?.id : created?.id) ?? null
}

type DesignLinkRow = { planned_quantity: number | null; consumed_quantity: any; consumed_at: any; location_id: string | null; in_piece: boolean | null; metadata: Record<string, any> | null }

const designLinkDef = (designId: string, itemId: string) => ({
  [DESIGN_MODULE]: { design_id: designId },
  [Modules.INVENTORY]: { inventory_item_id: itemId },
})

async function readDesignLink(container: any, designId: string, itemId: string): Promise<DesignLinkRow | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: DesignInventoryLink.entryPoint,
    fields: ["planned_quantity", "consumed_quantity", "consumed_at", "location_id", "in_piece", "metadata"],
    filters: { design_id: designId, inventory_item_id: itemId },
    pagination: { take: 1 },
  })
  const row = data?.[0]
  if (!row) return null
  return {
    planned_quantity: row.planned_quantity == null ? null : Number(row.planned_quantity),
    consumed_quantity: row.consumed_quantity ?? null,
    consumed_at: row.consumed_at ?? null,
    location_id: row.location_id ?? null,
    in_piece: row.in_piece ?? null,
    metadata: row.metadata ?? null,
  }
}

async function writeDesignLink(container: any, designId: string, itemId: string, row: DesignLinkRow | null) {
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  const def = designLinkDef(designId, itemId)
  await link.dismiss([def]).catch(() => null)
  if (row) await link.create([{ ...def, data: row }])
}

/**
 * The design's material line for this fabric: made if the design did not list
 * it, and pointed at where the fabric is. The metres taken stay on the bill
 * line; the design's figure is for ONE piece, and changes only when the caller
 * states it. Returns what was there before, so the attach can be undone.
 */
export async function addLineToDesign(
  container: any,
  line: { id: string; design_id: string; inventory_item_id: string; per_piece_quantity?: number | null; location_id: string }
): Promise<{ previous: DesignLinkRow | null; stated_line_ids: string[] }> {
  const previous = await readDesignLink(container, line.design_id, line.inventory_item_id)
  const ids: string[] = Array.isArray(previous?.metadata?.jyt_material_line_ids) ? previous!.metadata!.jyt_material_line_ids : []
  await writeDesignLink(container, line.design_id, line.inventory_item_id, {
    planned_quantity: line.per_piece_quantity ?? previous?.planned_quantity ?? null,
    consumed_quantity: previous?.consumed_quantity ?? null,
    consumed_at: previous?.consumed_at ?? null,
    location_id: line.location_id,
    in_piece: previous?.in_piece ?? null,
    metadata: {
      ...(previous?.metadata ?? {}),
      source: previous?.metadata?.source ?? JYT_MATERIAL_RESERVATION_SOURCE,
      jyt_material_line_ids: Array.from(new Set([...ids, line.id])),
    },
  })
  const stated_line_ids =
    line.per_piece_quantity != null ? await markMetresStated(container, line.design_id, [line.inventory_item_id]) : []
  return { previous, stated_line_ids }
}

export async function restoreDesignLink(container: any, designId: string, itemId: string, previous: DesignLinkRow | null) {
  await writeDesignLink(container, designId, itemId, previous)
}

/** Take a line off the design. The row goes only if an attach made it, no other fabric is on it and nobody said what one piece needs. */
async function removeLineFromDesign(container: any, line: any) {
  const current = await readDesignLink(container, line.design_id, line.inventory_item_id)
  if (!current) return
  const ids: string[] = (Array.isArray(current.metadata?.jyt_material_line_ids) ? current.metadata!.jyt_material_line_ids : []).filter(
    (id: string) => id !== line.id
  )
  const planned = metresAfterTakeBack(current.planned_quantity, {
    quantity: Number(line.quantity),
    planned_total_added: line.planned_total_added,
  })
  const ours = current.metadata?.source === JYT_MATERIAL_RESERVATION_SOURCE
  if (ours && !ids.length && !planned) {
    await writeDesignLink(container, line.design_id, line.inventory_item_id, null)
    return
  }
  await writeDesignLink(container, line.design_id, line.inventory_item_id, {
    ...current,
    planned_quantity: planned,
    metadata: { ...(current.metadata ?? {}), jyt_material_line_ids: ids },
  })
}

async function pointDesignLinkAt(container: any, line: any, locationId: string) {
  const current = await readDesignLink(container, line.design_id, line.inventory_item_id)
  if (!current || current.location_id === locationId) return
  await writeDesignLink(container, line.design_id, line.inventory_item_id, { ...current, location_id: locationId })
}

/**
 * Send the fabric to the maker: a material transfer from where it stands to
 * the maker's single warehouse. Nothing moves on send; the stock moves when
 * the maker counts it in. Does nothing when the fabric is already there, when
 * the line is not paid for, or when a transfer is already on its way.
 */
export async function ensureLineTransfer(container: any, lineId: string): Promise<{ transfer_id: string | null; reason: string }> {
  const svc = bills(container)
  const line: any = await svc.retrievePurchaseBillMaterial(lineId)
  if (line.status !== "active") return { transfer_id: null, reason: "not_active" }
  if (!line.maker_partner_id) return { transfer_id: null, reason: "no_maker" }
  if (line.transfer_id) return { transfer_id: line.transfer_id, reason: "exists" }
  const makerLocation = await resolveMakerWarehouse(container, line.maker_partner_id)
  if (line.location_id === makerLocation) {
    if (!line.received_at && line.source === "earmark") {
      // Already counted in at this maker when the supplier's delivery arrived.
      await svc.updatePurchaseBillMaterials({ id: line.id, received_at: new Date(), accepted_quantity: Number(line.quantity) })
    }
    return { transfer_id: null, reason: "already_there" }
  }
  const transfer = await createMaterialTransfer(container, {
    inventoryItemId: line.inventory_item_id,
    fromLocationId: line.location_id,
    toLocationId: makerLocation,
    quantity: Number(line.quantity),
    reason: "stock",
    notes: `JYT material for design ${line.design_id} (bill line ${line.id})`,
  })
  const transfers: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  await transfers.updateGoodsTransfers({
    id: transfer.id,
    metadata: { ...(transfer.metadata ?? {}), [JYT_MATERIAL_TRANSFER_KEY]: line.id },
  })
  await svc.updatePurchaseBillMaterials({ id: line.id, transfer_id: transfer.id })
  await createPartnerNotification(container, {
    partner_id: line.maker_partner_id,
    // No courier has it yet; a second bell says so when one does.
    ...fabricBell("preparing", line.title ?? "fabric", `${Number(line.quantity)} ${String(line.unit ?? "").toLowerCase()}`.trim(), null),
    // The partner app has no screen for these yet (#2990 follow-up); the
    // incoming list is where a maker looks for deliveries today.
    url: "/orders/incoming",
    resource_type: "purchase_bill_material",
    resource_id: line.id,
    trigger_type: "jyt_material_incoming",
    idempotency_key: `jyt_material_incoming:${line.id}:${transfer.id}`,
  } as any).catch(() => false)
  return { transfer_id: transfer.id, reason: "created" }
}

/** Name the maker a line's fabric goes to, and start it on its way if it is paid for. */
/**
 * Who a producer may send JYT fabric to: a maker on a job of this design
 * (not cancelled), or an open maker (active and taking partner work). Any
 * other partner id is refused (400): paid fabric must not go to a stranger.
 */
export async function assertMakerForDesignFabric(container: any, designId: string, makerPartnerId: string) {
  const jobs: any[] = await bills(container).listPurchaseBillJobs(
    { design_id: designId, maker_partner_id: makerPartnerId, status: ["awaiting_payment", "sent"] },
    { take: 1 }
  )
  if (jobs.length) return
  if ((await openMakers(container, [makerPartnerId])).has(makerPartnerId)) return
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    "Send JYT fabric only to a maker on this design's job, or to an open maker from the search."
  )
}

export async function assignLineMaker(container: any, lineId: string, makerPartnerId: string) {
  const svc = bills(container)
  const line: any = await svc.retrievePurchaseBillMaterial(lineId)
  if (!isLiveLine(line)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This material is no longer attached.")
  if (line.maker_partner_id && line.maker_partner_id !== makerPartnerId) {
    // A change of maker moves real fabric: a person arranges it, never this.
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This fabric is already set aside for another maker. Ask JYT to move it to the new maker."
    )
  }
  // Paid for together with a maker's job: the fabric is for that maker.
  const [job] = line.bill_id
    ? await svc.listPurchaseBillJobs({ bill_id: line.bill_id, status: ["awaiting_payment", "sent"] }, { take: 1 })
    : []
  if (job && job.maker_partner_id !== makerPartnerId) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This fabric is on one bill with another maker's job, so it goes to that maker."
    )
  }
  await resolveMakerWarehouse(container, makerPartnerId)
  if (!line.maker_partner_id) await svc.updatePurchaseBillMaterials({ id: line.id, maker_partner_id: makerPartnerId })
  return ensureLineTransfer(container, line.id)
}

/**
 * Money arrived on a bill: its JYT material lines are now the producer's.
 * Each line is flipped with ONE conditional UPDATE (PayU sends its webhook
 * twice), then started on its way to the maker when one is named.
 * Returns the designs touched, so held maker jobs can be looked at again.
 */
export async function activateBillMaterials(container: any, billId: string): Promise<string[]> {
  const svc = bills(container)
  const waiting: any[] = await svc.listPurchaseBillMaterials({ bill_id: billId, status: "awaiting_payment" }, { take: null })
  if (!waiting.length) return []
  const bill: any = await svc.retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] }).catch(() => null)
  if (!bill || !billReleased(bill, bill.payments ?? [], bill.adjustments ?? [])) return []
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const designs = new Set<string>()
  for (const line of waiting) {
    const won = await pg.raw(
      `update inventory_purchase_bill_material set status = 'active', expires_at = null, updated_at = now()
        where id = ? and status = 'awaiting_payment' and deleted_at is null returning id`,
      [line.id]
    )
    if (!(won?.rows ?? []).length) continue
    designs.add(line.design_id)
    await ensureLineTransfer(container, line.id).catch((e: any) =>
      logger?.error?.(`[jyt-material] line=${line.id} paid but its transfer to the maker could not be made: ${e?.message ?? e}`)
    )
  }
  return Array.from(designs)
}

export type MaterialReceiptInput = {
  line_id: string
  counted: number
  damaged?: number
  photos?: string[]
  notes?: string | null
  by: string | null
  by_type: "partner" | "admin"
}

/** Book (or re-book) the credit that brings a line down to what was accepted. */
async function settleLineCredit(container: any, line: any, credit: number, notes: string, by: string | null) {
  const svc = bills(container)
  const old: any[] = await svc.listPurchaseBillAdjustments({
    bill_id: line.bill_id,
    purchase_bill_material_id: line.id,
    reason: "material_short",
    status: "active",
  })
  // A row is never edited: a changed count cancels the old credit and books a new one.
  for (const a of old) await svc.updatePurchaseBillAdjustments({ id: a.id, status: "cancelled" })
  // Never more than the line was billed, together with a quality credit on it.
  const quality: any[] = await svc.listPurchaseBillAdjustments({
    bill_id: line.bill_id,
    purchase_bill_material_id: line.id,
    reason: "material_quality",
    status: "active",
  })
  const qualityCredited = quality.reduce((t, a) => t + Number(a.amount), 0)
  credit = Math.max(0, Math.min(credit, Math.round(Number(line.amount)) - Math.round(qualityCredited)))
  if (credit > 0) {
    await svc.createPurchaseBillAdjustments({
      bill_id: line.bill_id,
      kind: "credit",
      reason: "material_short",
      amount: credit,
      purchase_bill_material_id: line.id,
      notes,
      created_by: by,
    })
  }
  const bill = await svc.retrievePurchaseBill(line.bill_id, { relations: ["payments", "adjustments"] })
  await svc.updatePurchaseBills({ id: bill.id, status: nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? []) })
}

/**
 * The maker's incoming check (or an admin's override of it).
 *
 * First count: the transfer is counted in (stock moves to the maker's
 * warehouse — only a receiver's count posts stock), the hold follows it, and
 * the design's material line points at the maker's warehouse. Short or damaged
 * fabric lowers the producer's line to what was accepted by a credit on the
 * bill, and the difference is left open as a shortfall for JYT.
 *
 * An admin may state the count again later; the credit is re-booked to match.
 * Stock already moved is NOT moved again — a corrected count that changes
 * what physically stands there is a stock correction a person makes.
 */
export async function applyMaterialReceipt(container: any, input: MaterialReceiptInput) {
  // One count at a time per line: a double tap (or the courier's Delivered
  // scan landing with the maker's count) would otherwise move the stock and
  // book the short-count credit twice. The second one waits, then reads the
  // line as already counted in.
  const locking: any = container.resolve(Modules.LOCKING)
  return locking.execute(`jyt-material-receipt:${input.line_id}`, () => applyMaterialReceiptLocked(container, input))
}

/**
 * The maker's count, then any maker job that was waiting for this fabric is
 * looked at again. Every door that counts JYT fabric in goes through here
 * (maker, admin, the courier's Delivered scan).
 */
export async function receiveJytMaterial(container: any, input: MaterialReceiptInput) {
  const out = await applyMaterialReceipt(container, input)
  const started_job_ids = await recheckWaitingJobs(container, out.design_id)
  return { ...out, started_job_ids }
}

/** The producer's JYT bill line a transfer carries, when it is still to be counted in. */
export async function jytMaterialLineOfTransfer(
  container: any,
  transferId: string
): Promise<{ line_id: string; quantity: number } | null> {
  const transfers: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const [transfer] = await transfers.listGoodsTransfers({ id: transferId }, { take: 1 })
  const lineId = transfer?.metadata?.[JYT_MATERIAL_TRANSFER_KEY]
  if (!lineId || transfer.status === "delivered" || transfer.status === "cancelled") return null
  const line: any = await bills(container).retrievePurchaseBillMaterial(lineId).catch(() => null)
  if (!line || line.received_at) return null
  return { line_id: line.id, quantity: Number(transfer.quantity ?? line.quantity) }
}

async function applyMaterialReceiptLocked(container: any, input: MaterialReceiptInput) {
  const svc = bills(container)
  const line: any = await svc.retrievePurchaseBillMaterial(input.line_id)
  if (line.status !== "active") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This material is not paid for yet, so it cannot be counted in.")
  }
  const first = !line.received_at
  if (!first && input.by_type !== "admin") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This fabric has already been counted in. Ask JYT if the count was wrong.")
  }
  if (!(input.counted >= 0)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Enter what you counted.")

  const outcome = receiptOutcome(
    { quantity: Number(line.quantity), unit_cost: Number(line.unit_cost), fee_bps: line.fee_bps, gst_bps: line.gst_bps, amount: Number(line.amount) },
    input.counted,
    input.damaged ?? 0
  )

  let locationId: string = line.location_id
  let reservationId: string | null = line.reservation_id ?? null
  if (first && line.transfer_id) {
    // Everything that arrived moves, damaged or not: it is physically there.
    const moved = await receiveMaterialTransfer(container, {
      transferId: line.transfer_id,
      receivedQuantity: Math.min(Number(line.quantity), input.counted),
      notes: input.notes ?? null,
      actingUserId: input.by,
    })
    if (moved.to_location_id) locationId = moved.to_location_id
    // The hold follows the fabric: new one at the maker first, then the old one goes.
    const next = await createLineReservation(container, line, locationId, outcome.accepted_quantity).catch(() => null)
    await dropReservation(container, line.reservation_id)
    reservationId = next
    await pointDesignLinkAt(container, line, locationId)
  } else if (line.source !== "earmark") {
    reservationId = await resizeReservation(
      container,
      line.reservation_id,
      Math.max(0, outcome.accepted_quantity - Number(line.consumed_quantity ?? 0))
    ).catch(() => line.reservation_id ?? null)
  }

  const entry = {
    counted: input.counted,
    damaged: input.damaged ?? 0,
    photos: input.photos ?? [],
    notes: input.notes ?? null,
    by: input.by,
    by_type: input.by_type,
    at: new Date().toISOString(),
  }
  const history = [...(Array.isArray(line.receipt?.history) ? line.receipt.history : []), entry]
  await svc.updatePurchaseBillMaterials({
    id: line.id,
    location_id: locationId,
    reservation_id: reservationId,
    received_at: line.received_at ?? new Date(),
    accepted_quantity: outcome.accepted_quantity,
    shortfall_quantity: outcome.shortfall_quantity,
    shortfall_status: outcome.shortfall_quantity > 0 ? "open" : line.shortfall_status ? "resolved" : null,
    receipt: { ...entry, history },
  })
  await settleLineCredit(
    container,
    line,
    outcome.credit,
    `Counted in ${outcome.accepted_quantity} of ${Number(line.quantity)} ${String(line.unit ?? "").toLowerCase()}`.trim(),
    input.by
  )
  if (outcome.shortfall_quantity > 0) {
    const notifications: any = container.resolve(Modules.NOTIFICATION)
    await notifications
      .createNotifications([
        {
          to: "",
          channel: "feed",
          template: "admin-ui",
          data: {
            title: "JYT material arrived short",
            description: `Bill line ${line.id} (design ${line.design_id}): ${outcome.accepted_quantity} accepted of ${Number(line.quantity)}. ₹${outcome.credit} came off the producer's bill. The shortfall is open for JYT to resolve.`,
          },
        },
      ])
      .catch(() => null)
  }
  return { line_id: line.id, design_id: line.design_id as string, ...outcome, location_id: locationId, first_count: first }
}

/**
 * The producer takes a line back before any of it is cut. An unpaid line is
 * simply withdrawn and its bill cancelled. A paid line becomes a CREDIT on its
 * bill (never an automatic refund: refunds are recorded after a person sends
 * money). The stock goes back to JYT's pool; fabric already at a maker stays
 * there under JYT's hold until a person moves it.
 */
export async function withdrawMaterialLine(
  container: any,
  input: {
    line_id: string
    by: string | null
    reason?: string | null
    lapsed?: boolean
    /**
     * A cancel already decided this line may go (`cancelReleaseDecision`, or a
     * cut settlement that found nothing cut). The producer's own withdraw
     * never sets it.
     */
    cancel_release?: boolean
  }
) {
  const svc = bills(container)
  const line: any = await svc.retrievePurchaseBillMaterial(input.line_id)
  // A hold lapses only while it is still unpaid: money that landed between
  // the sweep's read and now makes the line the producer's.
  if (input.lapsed && line.status !== "awaiting_payment") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This material was paid for meanwhile, so its hold does not lapse.")
  }
  if (!input.cancel_release) {
    const openRuns = line.received_at && line.maker_partner_id ? await openRunsAtMaker(container, line.design_id, line.maker_partner_id) : 0
    const refusal = withdrawRefusal(line, { open_runs_at_maker: openRuns })
    if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)
  } else if (!isLiveLine(line) || Number(line.consumed_quantity ?? 0) > 0) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, withdrawRefusal(line) ?? "This material was just changed.")
  }

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const next = input.lapsed ? "lapsed" : "cancelled"
  const won = await pg.raw(
    `update inventory_purchase_bill_material set status = ?, updated_at = now()
      where id = ? and status = ? and deleted_at is null returning id, bill_id`,
    [next, line.id, input.lapsed ? "awaiting_payment" : line.status]
  )
  if (!(won?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This material was just changed. Reload and try again.")
  // Its bill may have changed since the read above (clubbed with the making, or put back).
  line.bill_id = won.rows[0].bill_id
  if (input.lapsed) {
    // The webhook may have recorded money while we flipped: put the line back
    // and let the payment make it the producer's.
    const payments: any[] = await svc.listPurchaseBillPayments({ bill_id: line.bill_id })
    if (billSettledSoFar(payments) > 0) {
      await pg.raw(
        `update inventory_purchase_bill_material set status = 'awaiting_payment', updated_at = now()
          where id = ? and status = 'lapsed' and deleted_at is null`,
        [line.id]
      )
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This material was paid for meanwhile, so its hold does not lapse.")
    }
  }

  // Fabric still on a JYT shelf goes back to JYT's pool. Fabric already counted
  // in at a maker stays under our hold there (it must not read as the maker's
  // own) until a person moves it or earmarks it again.
  const atMaker = !!line.received_at && line.source !== "earmark"
  if (line.source !== "earmark" && !atMaker) await dropReservation(container, line.reservation_id)
  if (atMaker) {
    const notifications: any = container.resolve(Modules.NOTIFICATION)
    await notifications
      .createNotifications([
        {
          to: "",
          channel: "feed",
          template: "admin-ui",
          data: {
            title: "Withdrawn JYT material is still at a maker",
            description: `Bill line ${line.id} (design ${line.design_id}) was withdrawn after the fabric reached the maker. It stays held there for JYT (reservation ${line.reservation_id ?? "none"}). Move it back, or earmark it for a producer.`,
          },
        },
      ])
      .catch(() => null)
  }
  if (line.transfer_id && !line.received_at) {
    await cancelMaterialTransfer(container, { transferId: line.transfer_id, reason: "JYT material withdrawn", actingUserId: input.by }).catch(() => null)
  }
  await removeLineFromDesign(container, line).catch(() => null)

  const bill = await svc.retrievePurchaseBill(line.bill_id, { relations: ["payments", "adjustments", "materials", "jobs", "orders"] })
  const paid = billSettledSoFar(bill.payments ?? []) > 0
  const alone =
    (bill.materials ?? []).filter((m: any) => m.id !== line.id && isLiveLine(m)).length === 0 &&
    !(bill.jobs ?? []).length &&
    !(bill.orders ?? []).length
  let credited = 0
  // Freight already spent stays billed: the fabric really travelled.
  const freight = Number(line.freight_amount ?? 0) > 0
  if (!paid && alone && !freight) {
    await cancelOpenBillPayment(container, bill.id, "JYT material withdrawn").catch(() => null)
    await svc.updatePurchaseBills({ id: bill.id, status: "cancelled" })
  } else {
    // What the line's material still puts on the bill: its amount less any
    // short-count credit. Freight is not credited back (see above).
    const already = (bill.adjustments ?? [])
      .filter((a: any) => a.purchase_bill_material_id === line.id && a.kind === "credit" && a.status !== "cancelled")
      .reduce((s: number, a: any) => s + Number(a.amount), 0)
    credited = Math.max(0, Math.round(Number(line.amount) - already))
    if (credited > 0) {
      await svc.createPurchaseBillAdjustments({
        bill_id: bill.id,
        kind: "credit",
        reason: "material_withdrawn",
        amount: credited,
        purchase_bill_material_id: line.id,
        notes: input.reason ?? (input.lapsed ? "Unpaid hold lapsed" : "Withdrawn before the fabric was cut"),
        created_by: input.by,
      })
      // An open link still asks for this fabric: off, so the next one asks for what is left.
      await cancelOpenBillPayment(container, bill.id, "JYT material withdrawn").catch(() => null)
    }
    const fresh = await svc.retrievePurchaseBill(bill.id, { relations: ["payments", "adjustments"] })
    await svc.updatePurchaseBills({ id: bill.id, status: nextBillStatus(fresh, fresh.payments ?? [], fresh.adjustments ?? []) })
  }
  // A maker job held only by this line may go now (it used to wait forever).
  await recheckWaitingJobs(container, line.design_id)
  return { line_id: line.id, status: next, credited, bill_id: bill.id as string, design_id: line.design_id as string }
}

/** Runs of this design at this maker that are neither completed nor cancelled. */
async function openRunsAtMaker(container: any, designId: string, makerPartnerId: string): Promise<number> {
  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const runs: any[] = await runService.listProductionRuns(
    { design_id: designId, partner_id: makerPartnerId },
    { select: ["id", "status"], take: null }
  )
  return runs.filter(OPEN_RUN).length
}

/**
 * Look again at paid maker jobs on this design that are waiting on JYT
 * material: after a line lapses, is withdrawn, released on a cancel, or is
 * counted in. Best-effort: the caller's write already stands.
 */
export async function recheckWaitingJobs(container: any, designId: string): Promise<string[]> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const started: string[] = []
  try {
    const startBillJobs = loadStartBillJobs()
    for (const billId of await billsWithWaitingJobs(container, designId)) {
      started.push(...(await startBillJobs(container, billId)))
    }
  } catch (e: any) {
    logger?.error?.(`[jyt-material] design=${designId}: waiting maker jobs could not be looked at again: ${e?.message ?? e}`)
  }
  return started
}

/**
 * Freight to the maker: the producer is billed the share agreed on the line
 * (all of it on new ones, see lib/courier-terms.ts), else HALF the cost (founder
 * 2026-12-21, `JYT_FREIGHT_PRODUCER_SHARE`), rounded down to the paisa; JYT
 * absorbs the rest. No fee on freight. Both figures are kept on the line so
 * the absorbed half is visible. Stating it again replaces the earlier figure.
 */
export async function setMaterialFreight(
  container: any,
  input: { line_id: string; amount: number; notes?: string | null; by: string | null }
) {
  const svc = bills(container)
  const line: any = await svc.retrievePurchaseBillMaterial(input.line_id)
  if (!isLiveLine(line)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This material is no longer attached, so freight cannot be billed on it.")
  // An unpaid line has a pay link open for the material alone; changing the
  // bill under it would make the link and the bill disagree.
  if (line.status !== "active") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Freight is billed once the material is paid for (or on account) and on its way.")
  }
  const actual = Math.round(Number(input.amount) * 100) / 100
  // The share agreed when the fabric was attached; lines from before that keep half.
  const agreed = line.freight_producer_share == null ? null : Number(line.freight_producer_share)
  const billed = producerFreightShare(actual, agreed ?? undefined)
  // The line keeps the share to the paisa. Bills are paid in whole rupees
  // (PayU, and every bill total rounds), so the bill carries it rounded DOWN
  // to the rupee: a rounding never goes against the producer.
  // One transaction, the line row locked: two people stating it at once bill it once.
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { total, billId } = await withBillLock<{ total: number; billId: string }>(container, line.bill_id, () => pg.transaction(async (trx: any) => {
    const row = (
      await trx.raw(`select bill_id, freight_amount from inventory_purchase_bill_material where id = ? and status = 'active' for update`, [line.id])
    ).rows[0]
    if (!row) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This material was just changed. Reload and try again.")
    const raw = (n: number) => JSON.stringify({ value: String(n), precision: 20 })
    await trx.raw(
      `update inventory_purchase_bill_material
          set freight_amount = ?, raw_freight_amount = ?::jsonb, freight_actual_amount = ?, raw_freight_actual_amount = ?::jsonb,
              metadata = coalesce(metadata, '{}'::jsonb) || ?::jsonb, updated_at = now()
        where id = ?`,
      [billed, raw(billed), actual, raw(actual), JSON.stringify({ freight: { notes: input.notes ?? null, by: input.by, at: new Date().toISOString() } }), line.id]
    )
    const diff = Math.floor(billed) - Math.floor(Number(row.freight_amount ?? 0))
    return { total: await moveBillTotal(trx, row.bill_id, diff, agreed !== null), billId: row.bill_id as string }
  }))
  // Only where all of it is theirs: "the courier cost" is then what they pay.
  if (agreed === 1) {
    await tellCourierCost(container, {
      producer_partner_id: line.producer_partner_id,
      design_id: line.design_id ?? null,
      bill_id: billId,
      about: `${line.id}:${line.transfer_id ?? ""}`,
      rupees: Math.floor(billed),
    })
  }
  return {
    line_id: line.id as string,
    bill_id: billId,
    freight_actual_amount: actual,
    freight_amount: billed,
    freight_absorbed_by_jyt: Math.round((actual - billed) * 100) / 100,
    bill_total: total,
  }
}

/** Unpaid holds past their date: the line lapses and the stock is free again. */
export async function lapseExpiredMaterialHolds(container: any, now: Date = new Date()): Promise<string[]> {
  const svc = bills(container)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const waiting: any[] = await svc.listPurchaseBillMaterials({ status: "awaiting_payment" }, { take: null })
  const lapsed: string[] = []
  for (const line of waiting.filter((l) => holdLapsed(l, now))) {
    try {
      // Flagged as cut on cancelled work: never let go on a guess. An admin settles it.
      if (line.metadata?.cancel_review) continue
      // Money on the bill means the webhook is late, not that the hold lapsed.
      const payments: any[] = await svc.listPurchaseBillPayments({ bill_id: line.bill_id })
      if (billSettledSoFar(payments) > 0) {
        // Same door as the webhook: the lines become the producer's AND a
        // maker job waiting on them is looked at again.
        const designs = await activateBillMaterials(container, line.bill_id)
        for (const designId of designs) await recheckWaitingJobs(container, designId)
        continue
      }
      await withdrawMaterialLine(container, { line_id: line.id, by: "system", lapsed: true })
      lapsed.push(line.id)
    } catch (e: any) {
      logger?.error?.(`[jyt-material] could not lapse line=${line.id}: ${e?.message ?? e}`)
    }
  }
  return lapsed
}

/**
 * Why a maker's job may not go out yet because of JYT material on its design,
 * or null. A paid line with no maker named yet is given this job's maker here
 * (first stage only) and started on its way — the job then waits for the count.
 */
export async function materialHoldForJob(
  container: any,
  job: { design_id: string; maker_partner_id: string; design_inquiry_id?: string | null },
  /** `assign: false` only reads (for showing a bill); nothing is assigned or sent. */
  opts: { assign?: boolean } = {}
): Promise<MaterialJobHold> {
  const svc = bills(container)
  let lines: any[] = await svc.listPurchaseBillMaterials(
    { design_id: job.design_id, status: ["awaiting_payment", "active"] },
    { take: null }
  )
  if (!lines.length) return null
  const laterStage = job.design_inquiry_id ? !!(await findEarlierStage(container, job.design_inquiry_id).catch(() => null)) : false
  const makerLocation: string | null = await resolveMakerWarehouse(container, job.maker_partner_id).catch(() => null)
  if (opts.assign === false) {
    return materialHoldsJob(lines, { maker_partner_id: job.maker_partner_id, maker_location_id: makerLocation, later_stage: laterStage })
  }
  if (!laterStage && makerLocation) {
    let changed = false
    for (const l of lines) {
      if (l.status !== "active" || (l.maker_partner_id && l.maker_partner_id !== job.maker_partner_id)) continue
      if (l.location_id === makerLocation && l.received_at) continue
      await assignLineMaker(container, l.id, job.maker_partner_id).catch(() => null)
      changed = true
    }
    if (changed) {
      lines = await svc.listPurchaseBillMaterials({ design_id: job.design_id, status: ["awaiting_payment", "active"] }, { take: null })
    }
  }
  const elsewhere = laterStage
    ? []
    : lines.filter((l) => l.status === "active" && l.maker_partner_id && l.maker_partner_id !== job.maker_partner_id)
  if (elsewhere.length) {
    // The maker changed (or another maker joined): fabric is never moved by
    // itself. A person is told, and proposes the transfer.
    const notifications: any = container.resolve(Modules.NOTIFICATION)
    await notifications
      .createNotifications([
        {
          to: "",
          channel: "feed",
          template: "admin-ui",
          data: {
            title: "JYT fabric is with a different maker",
            description: `Design ${job.design_id}: a job is going to maker ${job.maker_partner_id}, but ${elsewhere.length} JYT material line(s) are set aside for another maker. If the maker changed, move the fabric with a material transfer.`,
          },
        },
      ])
      .catch(() => null)
  }
  return materialHoldsJob(lines, { maker_partner_id: job.maker_partner_id, maker_location_id: makerLocation, later_stage: laterStage })
}

/** Bills carrying a paid-for maker job on this design that has not gone out: look at them again. */
export async function billsWithWaitingJobs(container: any, designId: string): Promise<string[]> {
  const jobs: any[] = await bills(container).listPurchaseBillJobs({ design_id: designId, status: "awaiting_payment" }, { take: null })
  return Array.from(new Set(jobs.map((j) => j.bill_id).filter(Boolean)))
}

// ───────────────────────── earmarks ─────────────────────────

/**
 * Mark stock at a partner's warehouse as JYT's, held for one producer. The
 * stock must already be counted in there; it is reserved at once so it is in
 * nobody's "available".
 */
export async function createMaterialEarmark(
  container: any,
  input: {
    inventory_item_id: string
    /** The partner whose warehouse the stock stands in (their single warehouse). */
    holder_partner_id: string
    /** Null = JYT's own, held for nobody (leftover after a run). */
    held_for_partner_id: string | null
    held_for_design_id?: string | null
    quantity: number
    unit_cost?: number | null
    source_inventory_order_id?: string | null
    note?: string | null
    created_by?: string | null
  }
) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const svc = bills(container)
  if (!(input.quantity > 0)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Quantity must be above zero.")
  if (input.held_for_partner_id && input.holder_partner_id === input.held_for_partner_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The producer and the warehouse's partner are the same. Stock in a producer's own warehouse needs no earmark.")
  }
  const locationId = await resolveMakerWarehouse(container, input.holder_partner_id)
  const { coreLocationIds } = await resolveCoreLocationIds(container)
  if (coreLocationIds.has(locationId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "That is a JYT warehouse. Stock there is already JYT's; an earmark is for stock at a partner's warehouse.")
  }
  const { data: levels } = await query.graph({
    entity: "inventory_level",
    fields: ["stocked_quantity", "reserved_quantity"],
    filters: { inventory_item_id: input.inventory_item_id, location_id: locationId },
  })
  const level = levels?.[0]
  const free = level ? availableToAttach({ stocked: level.stocked_quantity, reserved: level.reserved_quantity }) : 0
  const refusal = level ? claimRefusal({ available: free, wanted: input.quantity }) : "That material has no stock counted in at that warehouse yet."
  if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)

  const earmark = await svc.createMaterialEarmarks({
    inventory_item_id: input.inventory_item_id,
    location_id: locationId,
    holder_partner_id: input.holder_partner_id,
    held_for_partner_id: input.held_for_partner_id ?? null,
    held_for_design_id: input.held_for_design_id ?? null,
    quantity: input.quantity,
    unit_cost: input.unit_cost ?? null,
    source_inventory_order_id: input.source_inventory_order_id ?? null,
    note: input.note ?? null,
    created_by: input.created_by ?? null,
  })
  try {
    const inventory: any = container.resolve(Modules.INVENTORY)
    const created = await inventory.createReservationItems([
      {
        inventory_item_id: input.inventory_item_id,
        location_id: locationId,
        quantity: input.quantity,
        external_id: `${JYT_EARMARK_RESERVATION_SOURCE}:${earmark.id}`,
        description: input.held_for_partner_id ? "JYT stock held for a producer" : "JYT stock at a partner's warehouse",
        created_by: "system",
        metadata: { source: JYT_EARMARK_RESERVATION_SOURCE, earmark_id: earmark.id, held_for_partner_id: input.held_for_partner_id },
      },
    ])
    const reservationId = Array.isArray(created) ? created[0]?.id : created?.id
    return await svc.updateMaterialEarmarks({ id: earmark.id, reservation_id: reservationId ?? null })
  } catch (e) {
    await svc.deleteMaterialEarmarks(earmark.id).catch(() => null)
    throw e
  }
}

/** Give earmarked stock back: the hold goes and the row is closed. Refused while a producer's line still draws on it. */
export async function releaseMaterialEarmark(container: any, earmarkId: string, by: string | null) {
  const svc = bills(container)
  const earmark: any = await svc.retrieveMaterialEarmark(earmarkId)
  if (earmark.status !== "active") return earmark
  const live: any[] = await svc.listPurchaseBillMaterials({ earmark_id: earmarkId, status: ["awaiting_payment", "active"] }, { take: 1 })
  if (live.length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A producer has attached this fabric to a design. Withdraw that line first.")
  }
  await dropReservation(container, earmark.reservation_id)
  return svc.updateMaterialEarmarks({
    id: earmarkId,
    status: "released",
    reservation_id: null,
    released_at: new Date(),
    metadata: { ...(earmark.metadata ?? {}), released_by: by },
  })
}

// ───────────────────────── consumption ─────────────────────────

/**
 * `item@location` keys each run may deduct because a paid JYT material line
 * for the run's design stands at the run's partner's warehouse.
 *
 * Consumption at a partner's warehouse is skipped unless something WE wrote
 * says the cloth there is ours for that run. Until now that was the run's
 * material allocation or a delivered transfer; fabric JYT bought straight into
 * the maker's warehouse and billed to a producer had neither, so it never came
 * off stock. Never throws: a failed read only costs deductions, as before.
 */
export async function readJytMaterialKeysByRun(
  container: any,
  runIds: string[],
  inventoryItemIds: string[]
): Promise<Record<string, Set<string>>> {
  if (!runIds.length || !inventoryItemIds.length) return {}
  try {
    const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const runs: any[] = await runService.listProductionRuns({ id: runIds }, { select: ["id", "design_id", "partner_id"], take: null })
    const locationOf = new Map<string, string | null>()
    for (const partnerId of new Set(runs.map((r) => r.partner_id).filter(Boolean))) {
      const resolved: any = await resolvePartnerLocation(container, partnerId as string).catch(() => null)
      locationOf.set(partnerId as string, resolved?.location_id ?? null)
    }
    const designIds = Array.from(new Set(runs.map((r) => r.design_id).filter(Boolean)))
    if (!designIds.length) return {}
    const lines: any[] = await bills(container).listPurchaseBillMaterials(
      { design_id: designIds, inventory_item_id: inventoryItemIds, status: "active" },
      { take: null }
    )
    return earmarkedKeysByRun(
      runs.map((r) => ({ id: r.id, design_id: r.design_id, location_id: r.partner_id ? locationOf.get(r.partner_id) ?? null : null })),
      lines
    )
  } catch (e: any) {
    const logger: any = container.resolve?.(ContainerRegistrationKeys.LOGGER)
    logger?.warn?.(`[jyt-material] could not read material lines for runs ${runIds.join(", ")}: ${e?.message ?? e}`)
    return {}
  }
}

/**
 * Consumption came off stock at `item@location` for a run: shrink the holds of
 * the design's lines standing there by what was cut, oldest line first, so the
 * hold never outlives the cloth. Best-effort; never throws.
 */
export async function drawDownJytMaterialHolds(
  container: any,
  applied: Array<{ production_run_id: string | null | undefined; inventory_item_id: string; location_id: string; quantity: number }>
): Promise<void> {
  const logger: any = container.resolve?.(ContainerRegistrationKeys.LOGGER)
  try {
    const withRun = applied.filter((a) => a.production_run_id && a.quantity > 0)
    if (!withRun.length) return
    const svc = bills(container)
    const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const runs: any[] = await runService.listProductionRuns(
      { id: Array.from(new Set(withRun.map((a) => a.production_run_id))) },
      { select: ["id", "design_id"], take: null }
    )
    const designOf = new Map<string, string | null>(runs.map((r) => [r.id, r.design_id ?? null]))
    for (const a of withRun) {
      const designId = designOf.get(a.production_run_id as string)
      if (!designId) continue
      const lines: any[] = await svc.listPurchaseBillMaterials(
        { design_id: designId, inventory_item_id: a.inventory_item_id, location_id: a.location_id, status: "active" },
        { take: null, order: { created_at: "ASC" } }
      )
      for (const step of planHoldDrawdown(lines, a.quantity)) {
        const line = lines.find((l) => l.id === step.line_id)
        await svc.updatePurchaseBillMaterials({ id: step.line_id, consumed_quantity: step.consumed_after })
        if (line.source === "earmark" && line.earmark_id) {
          // The earmark's one hold covers every line drawn on it: it shrinks by the cut.
          const earmark: any = await svc.retrieveMaterialEarmark(line.earmark_id).catch(() => null)
          if (earmark?.reservation_id) {
            const inventory: any = container.resolve(Modules.INVENTORY)
            const [res] = await inventory.listReservationItems({ id: earmark.reservation_id }, { take: 1 })
            if (res) {
              const next = await resizeReservation(container, res.id, q6(Math.max(0, Number(res.quantity ?? 0) - step.take)))
              await svc.updateMaterialEarmarks({ id: earmark.id, reservation_id: next })
            }
          }
        } else {
          const next = await resizeReservation(container, line.reservation_id, step.held_after)
          await svc.updatePurchaseBillMaterials({ id: step.line_id, reservation_id: next })
        }
      }
    }
  } catch (e: any) {
    logger?.warn?.(`[jyt-material] could not draw down holds after consumption: ${e?.message ?? e}`)
  }
}

/** A line as the producer's portal shows it. */
export function toMaterialLineView(line: any, extra: { bill?: any; maker_name?: string | null } = {}) {
  return {
    id: line.id,
    design_id: line.design_id,
    bill_id: line.bill_id ?? line.bill?.id ?? null,
    inventory_item_id: line.inventory_item_id,
    title: line.title ?? null,
    unit: line.unit ?? null,
    status: line.status,
    terms: line.terms,
    quantity: Number(line.quantity),
    accepted_quantity: line.accepted_quantity == null ? null : Number(line.accepted_quantity),
    held_quantity: isLiveLine(line) ? lineHeldQuantity(line) : 0,
    unit_cost: Number(line.unit_cost),
    /** Sold as whole packs: the pack, and the normal price per unit. */
    pack: line.pack_size
      ? { size: Number(line.pack_size), discount_percent: Number(line.pack_discount_percent), list_unit_cost: Number(line.list_unit_cost) }
      : null,
    fee_bps: line.fee_bps,
    gst_bps: line.gst_bps,
    cost_amount: Number(line.cost_amount),
    fee_amount: Number(line.fee_amount),
    gst_amount: Number(line.gst_amount),
    freight_amount: line.freight_amount == null ? null : Number(line.freight_amount),
    freight_producer_share: line.freight_producer_share == null ? null : Number(line.freight_producer_share),
    amount: Number(line.amount),
    expires_at: line.expires_at ?? null,
    maker: line.maker_partner_id ? { id: line.maker_partner_id, name: extra.maker_name ?? null } : null,
    /** `at_jyt` → `on_the_way` → `at_maker`. */
    where: line.received_at ? "at_maker" : line.transfer_id ? "on_the_way" : line.source === "earmark" ? "at_maker" : "at_jyt",
    received_at: line.received_at ?? null,
    shortfall_quantity: line.shortfall_quantity == null ? null : Number(line.shortfall_quantity),
    shortfall_status: line.shortfall_status ?? null,
    /** After the run: what went back to JYT (no credit for it). */
    leftover_quantity: line.leftover_quantity == null ? null : Number(line.leftover_quantity),
    /** A free replacement of fabric that failed JYT's check: the line it replaces. */
    replaces_line_id: line.replaces_line_id ?? null,
    /** Work was cancelled after some fabric was cut: what was cut, what is paid for it, what went back. */
    cut_settlement: cutSettlementView(line),
    created_at: line.created_at,
  }
}

/** The settled figures of a part-cut line, without who did it. Null when the line was never settled this way. */
export function cutSettlementView(line: any) {
  const s = line?.metadata?.cut_settlement
  if (!s) return null
  return {
    cut_quantity: Number(s.cut_quantity ?? 0),
    released_quantity: Number(s.released_quantity ?? 0),
    old_amount: Number(s.old_amount ?? 0),
    new_amount: Number(s.new_amount ?? 0),
    credit: Number(s.credit ?? 0),
    payment_case: (s.payment_case ?? "paid") as CutSettlementPaymentCase,
    source: (s.source ?? "admin") as "logged" | "admin",
    at: (s.at ?? null) as string | null,
  }
}

// ───────────────────────── leftover after the run ─────────────────────────

export type LeftoverLineOutcome = {
  line_id: string
  inventory_item_id: string
  action: "close" | "wait" | "flag"
  reason: string | null
  /** What goes (or went) back to JYT. */
  leftover_quantity: number | null
  earmark_id: string | null
}

async function feedNote(container: any, title: string, description: string) {
  const notifications: any = container.resolve(Modules.NOTIFICATION)
  await notifications
    .createNotifications([{ to: "", channel: "feed", template: "admin-ui", data: { title, description } }])
    .catch(() => null)
}

/**
 * Founder 2026-12-21: JYT owns the fabric. After the run, what was not cut goes
 * back to JYT; the producer pays for what was attached, with NO credit for
 * unused metres or offcuts.
 *
 * "Back to JYT" for cloth standing at the maker's warehouse: the producer's
 * hold ends and the leftover becomes a JYT earmark held for NOBODY there. It
 * stays reserved (never the maker's own stock to sell, offered to no
 * producer) until an admin moves it or releases it.
 *
 * Decided per line, only when it is safe:
 *  - the run must be completed, with no other open run of this design at this maker;
 *  - every committed consumption log must already be off stock (else "wait":
 *    the consumption handler calls this again once it is);
 *  - NOTHING logged as used → "flag" for an admin, never returned blindly.
 *    The admin closes it with `admin_confirmed` after looking.
 */
export async function closeRunLeftovers(
  container: any,
  runId: string,
  opts: { preview?: boolean; admin_confirmed?: boolean; by?: string | null } = {}
): Promise<{ run_id: string; status: string; lines: LeftoverLineOutcome[] }> {
  const svc = bills(container)
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const [run] = await runs.listProductionRuns({ id: runId }, { select: ["id", "design_id", "partner_id", "status"], take: 1 })
  if (!run) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${runId} not found`)
  if (run.status !== "completed") return { run_id: runId, status: "run_not_completed", lines: [] }
  if (!run.design_id || !run.partner_id) return { run_id: runId, status: "no_design_or_maker", lines: [] }
  const siblings: any[] = await runs.listProductionRuns(
    { design_id: run.design_id, partner_id: run.partner_id },
    { select: ["id", "status"], take: null }
  )
  if (siblings.some((r) => r.id !== runId && r.status !== "completed" && r.status !== "cancelled")) {
    return { run_id: runId, status: "another_run_open_at_this_maker", lines: [] }
  }
  const lines: any[] = await svc.listPurchaseBillMaterials(
    { design_id: run.design_id, maker_partner_id: run.partner_id, status: "active" },
    { take: null, order: { created_at: "ASC" } }
  )
  if (!lines.length) return { run_id: runId, status: "no_jyt_material", lines: [] }

  const logService: any = container.resolve(CONSUMPTION_LOG_MODULE)
  const logs: any[] = await logService.listConsumptionLogs(
    { production_run_id: runId, inventory_item_id: Array.from(new Set(lines.map((l) => l.inventory_item_id))), is_committed: true },
    { take: null }
  )
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const out: LeftoverLineOutcome[] = []

  for (const line of lines) {
    const mine = logs.filter((l) => l.inventory_item_id === line.inventory_item_id)
    let decision = leftoverDecision({
      logged: mine.length,
      unapplied: mine.filter((l) => !l.inventory_applied_at).length,
      admin_confirmed: opts.admin_confirmed,
    })
    if (decision.action === "close" && !line.received_at) {
      decision = { action: "flag", reason: "the fabric was never counted in at the maker" }
    }
    const base = { line_id: line.id as string, inventory_item_id: line.inventory_item_id as string, earmark_id: null as string | null }
    if (decision.action !== "close") {
      out.push({ ...base, action: decision.action, reason: decision.reason, leftover_quantity: null })
      if (decision.action === "flag" && !opts.preview && !line.metadata?.leftover_review) {
        await svc.updatePurchaseBillMaterials({
          id: line.id,
          metadata: { ...(line.metadata ?? {}), leftover_review: { run_id: runId, reason: decision.reason, at: new Date().toISOString() } },
        })
        await feedNote(
          container,
          "JYT fabric after a run needs a look",
          `Run ${runId} (design ${run.design_id}) finished, but ${decision.reason} for bill line ${line.id}. Nothing was returned to JYT. Check what is left at the maker, then close it with "close leftover" (admin confirmed).`
        )
      }
      continue
    }

    const { data: levels } = await query.graph({
      entity: "inventory_level",
      fields: ["stocked_quantity"],
      filters: { inventory_item_id: line.inventory_item_id, location_id: line.location_id },
    })
    const quantity = leftoverQuantity(line, Number(levels?.[0]?.stocked_quantity ?? 0))
    if (opts.preview) {
      out.push({ ...base, action: "close", reason: null, leftover_quantity: quantity })
      continue
    }

    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const won = await pg.raw(
      `update inventory_purchase_bill_material set status = 'closed', closed_at = now(), leftover_quantity = ?, raw_leftover_quantity = ?, updated_at = now()
        where id = ? and status = 'active' and deleted_at is null returning id`,
      [quantity, JSON.stringify({ value: String(quantity), precision: 20 }), line.id]
    )
    if (!(won?.rows ?? []).length) continue

    // The producer's hold ends.
    if (line.source === "earmark" && line.earmark_id) {
      const earmark: any = await svc.retrieveMaterialEarmark(line.earmark_id).catch(() => null)
      if (earmark) {
        // The whole attached quantity leaves the producer's earmark: what was cut is gone, the rest moves to JYT's.
        const left = q6(Math.max(0, Number(earmark.quantity) - Number(line.quantity)))
        let reservationId: string | null = earmark.reservation_id ?? null
        if (reservationId) {
          const inventory: any = container.resolve(Modules.INVENTORY)
          const [res] = await inventory.listReservationItems({ id: reservationId }, { take: 1 })
          reservationId = res ? await resizeReservation(container, res.id, left > 0 ? q6(Math.max(0, Number(res.quantity) - quantity)) : 0) : null
        }
        await svc.updateMaterialEarmarks({
          id: earmark.id,
          quantity: left,
          reservation_id: reservationId,
          ...(left > 0 ? {} : { status: "released", released_at: new Date() }),
        })
      }
    } else {
      await dropReservation(container, line.reservation_id)
      await svc.updatePurchaseBillMaterials({ id: line.id, reservation_id: null })
    }

    let earmarkId: string | null = null
    if (quantity > 0) {
      try {
        const earmark: any = await createMaterialEarmark(container, {
          inventory_item_id: line.inventory_item_id,
          holder_partner_id: run.partner_id,
          held_for_partner_id: null,
          quantity,
          unit_cost: Number(line.list_unit_cost ?? line.unit_cost),
          note: `Left over after run ${runId} (design ${run.design_id}): JYT's again.`,
          created_by: opts.by ?? "system",
        })
        earmarkId = earmark.id
        await svc.updatePurchaseBillMaterials({ id: line.id, leftover_earmark_id: earmarkId })
      } catch (e: any) {
        await feedNote(
          container,
          "JYT leftover could not be held",
          `Bill line ${line.id}: ${quantity} left at the maker after run ${runId}, but it could not be held as JYT's (${e?.message ?? e}). It may read as the maker's own stock until someone earmarks it.`
        )
      }
    }
    out.push({ ...base, action: "close", reason: null, leftover_quantity: quantity, earmark_id: earmarkId })
  }
  return { run_id: runId, status: opts.preview ? "preview" : "done", lines: out }
}

/** Never throws: the run's leftover is a follow-up, not part of completing it. */
export async function closeRunLeftoversSafely(container: any, runId: string, source: string) {
  try {
    const out = await closeRunLeftovers(container, runId)
    const closed = out.lines.filter((l) => l.action === "close")
    if (closed.length) {
      container.resolve(ContainerRegistrationKeys.LOGGER)?.info?.(
        `[jyt-material] run=${runId} (${source}) leftover back to JYT: ${closed.map((l) => `${l.line_id}=${l.leftover_quantity}`).join(", ")}`
      )
    }
  } catch (e: any) {
    container.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[jyt-material] run=${runId} leftover not closed: ${e?.message ?? e}`)
  }
}

// ───────────────────────── the design or the run is called off ─────────────────────────

export type CancelReleaseOutcome = {
  line_id: string
  /** `settle`: some of it was cut and what was cut is known, so the producer pays for the cut metres only. */
  action: "release" | "settle" | "flag" | "skip"
  reason: string | null
  /** What the release did to the line: `cancelled` (or `closed` when settled to the cut metres), with any credit booked on its bill. */
  status: string | null
  credited: number
  bill_id: string | null
}

const OPEN_RUN = (r: any) => r.status !== "completed" && r.status !== "cancelled"

/**
 * A design's live JYT lines are let go because the work was called off
 * (founder 2026-12-21: cancel before cutting releases the hold).
 *
 * Per line, see `cancelReleaseDecision`. A released line goes through
 * `withdrawMaterialLine`, the same door the producer uses: an unpaid line is
 * withdrawn and its bill cancelled; a PAID line becomes a credit on its bill,
 * never a refund; freight already spent stays billed. Fabric that already
 * stands at a maker stays under JYT's hold there (that function tells an
 * admin). A line some of which was cut is settled to the cut metres
 * (`settleCutMaterialLine`) when the consumption logs say plainly what was
 * cut; otherwise it is flagged (`metadata.cancel_review` + a feed note) and an
 * admin states the cut metres.
 *
 * `maker_partner_id` narrows to one maker's lines (a cancelled run); lines
 * with no maker named yet belong to whichever run is called off. Omitted =
 * every line of the design (the design itself is gone).
 */
export async function releaseDesignMaterialsOnCancel(
  container: any,
  input: {
    design_id: string
    why: string
    maker_partner_id?: string | null
    /** The run being cancelled, never counted as "another open run". */
    run_id?: string | null
    /** The design is gone: no run of it can still want the fabric. */
    design_removed?: boolean
    by?: string | null
  }
): Promise<CancelReleaseOutcome[]> {
  const svc = bills(container)
  const all: any[] = await svc.listPurchaseBillMaterials(
    { design_id: input.design_id, status: ["awaiting_payment", "active"] },
    { take: null, order: { created_at: "ASC" } }
  )
  const lines = all.filter(
    (l) => input.design_removed || !l.maker_partner_id || !input.maker_partner_id || l.maker_partner_id === input.maker_partner_id
  )
  if (!lines.length) return []

  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const runs: any[] = await runService.listProductionRuns(
    { design_id: input.design_id },
    { select: ["id", "status", "partner_id"], take: null }
  )
  const others = runs.filter((r) => r.id !== input.run_id && OPEN_RUN(r))
  const logService: any = container.resolve(CONSUMPTION_LOG_MODULE)
  const logs: any[] = runs.length
    ? await logService.listConsumptionLogs(
        { production_run_id: runs.map((r) => r.id), inventory_item_id: Array.from(new Set(lines.map((l) => l.inventory_item_id))) },
        { take: null }
      )
    : []
  const makerOfRun = new Map<string, string | null>(runs.map((r) => [r.id, r.partner_id ?? null]))
  // Every line of these materials, whatever its status: what was cut from the design in all.
  const everyLine: any[] = await svc.listPurchaseBillMaterials(
    { design_id: input.design_id, inventory_item_id: Array.from(new Set(lines.map((l) => l.inventory_item_id))) },
    { take: null }
  )

  const out: CancelReleaseOutcome[] = []
  for (const line of lines) {
    const sameMaker = (partnerId: string | null | undefined) => !line.maker_partner_id || !partnerId || partnerId === line.maker_partner_id
    const decision = cancelReleaseDecision({
      line,
      logged: logs.filter((l) => l.inventory_item_id === line.inventory_item_id && sameMaker(makerOfRun.get(l.production_run_id))).length,
      other_open_runs: input.design_removed ? 0 : others.filter((r) => sameMaker(r.partner_id)).length,
    })
    const base = { line_id: line.id as string, bill_id: (line.bill_id ?? null) as string | null }
    if (decision.action === "skip") {
      out.push({ ...base, action: "skip", reason: decision.reason, status: null, credited: 0 })
      continue
    }
    if (decision.action === "flag") {
      // Founder 2026-12-21: the producer pays for the cut metres only. Done by
      // itself when the consumption logs and the line agree on what was cut.
      const auto = cutSettlementDecision({
        line,
        logs: logs.filter((l) => l.inventory_item_id === line.inventory_item_id && sameMaker(makerOfRun.get(l.production_run_id))),
        consumed_on_design: everyLine
          .filter((l) => l.inventory_item_id === line.inventory_item_id && l.location_id === line.location_id)
          .reduce((t, l) => t + Number(l.consumed_quantity ?? 0), 0),
      })
      let settleFailure: string | null = null
      if (auto.action === "settle") {
        try {
          const done = await settleCutMaterialLine(container, {
            line_id: line.id,
            cut_quantity: auto.cut_quantity,
            by: input.by ?? "system",
            auto: { why: input.why },
          })
          out.push({ ...base, action: "settle", reason: null, status: "closed", credited: done.credit, bill_id: done.bill_id })
          continue
        } catch (e: any) {
          // Never forced: a person looks instead.
          settleFailure = e?.message ?? String(e)
        }
      }
      const settleReason = settleFailure ?? (auto.action === "flag" ? auto.reason : null)
      // Read again: the line may have been settled or taken back while we looked
      // (the cancel and a late consumption log can both land here), and the
      // flag below must never be written over someone else's settlement.
      const current: any = settleFailure ? await svc.retrievePurchaseBillMaterial(line.id) : line
      if (!isLiveLine(current)) {
        out.push({ ...base, action: "skip", reason: "the material was settled or taken back meanwhile", status: null, credited: 0 })
        continue
      }
      out.push({ ...base, action: "flag", reason: decision.reason, status: null, credited: 0 })
      if (!current.metadata?.cancel_review) {
        await svc.updatePurchaseBillMaterials({
          id: line.id,
          metadata: {
            ...(current.metadata ?? {}),
            cancel_review: {
              why: input.why,
              reason: decision.reason,
              settle_reason: settleReason,
              design_removed: input.design_removed === true,
              at: new Date().toISOString(),
            },
          },
        })
        await feedNote(
          container,
          "JYT fabric on cancelled work needs a look",
          `${input.why} (design ${input.design_id}), but ${decision.reason} for bill line ${line.id}${settleReason ? ` (${settleReason})` : ""}. The hold and the bill were left as they are. Check with the maker how much was cut, then use "Settle cut fabric" on the JYT materials page: the producer pays for the cut metres only and the rest goes back to JYT.`
        )
      }
      continue
    }
    try {
      const done = await withdrawMaterialLine(container, { line_id: line.id, by: input.by ?? "system", reason: input.why, cancel_release: true })
      out.push({ ...base, action: "release", reason: null, status: done.status, credited: done.credited, bill_id: done.bill_id })
    } catch (e: any) {
      // Lost a race (just cut, just withdrawn): never forced.
      out.push({ ...base, action: "flag", reason: e?.message ?? String(e), status: null, credited: 0 })
    }
  }

  // A settled line tells the admin itself (see `settleCutMaterialLine`).
  const credited = out.filter((o) => o.action === "release" && o.credited > 0)
  if (credited.length) {
    await feedNote(
      container,
      "JYT material credited after a cancel",
      `${input.why} (design ${input.design_id}). Paid JYT material was released and credited on the producer's bill, not refunded: ${credited
        .map((o) => `line ${o.line_id} ₹${o.credited} on bill ${o.bill_id}`)
        .join("; ")}. Send money back by hand only if the producer asks.`
    )
  }
  return out
}

/** A run was cancelled: let go of its design's JYT fabric at that maker, if no other run still wants it. */
export async function releaseRunMaterialsOnCancel(container: any, runId: string, by?: string | null): Promise<CancelReleaseOutcome[]> {
  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const [run] = await runService.listProductionRuns({ id: runId }, { select: ["id", "design_id", "partner_id", "status"], take: 1 })
  // Only a run that really is cancelled: the event alone proves nothing.
  if (!run || run.status !== "cancelled" || !run.design_id) return []
  return releaseDesignMaterialsOnCancel(container, {
    design_id: run.design_id,
    maker_partner_id: run.partner_id ?? null,
    run_id: run.id,
    why: `Run ${run.id} was cancelled`,
    by,
  })
}

/** Never throws: letting fabric go is a follow-up to the cancel, not part of it. */
export async function releaseOnCancelSafely(
  container: any,
  target: { run_id: string } | { design_id: string },
  source: string
): Promise<CancelReleaseOutcome[]> {
  const logger: any = container.resolve?.(ContainerRegistrationKeys.LOGGER)
  const label = "run_id" in target ? `run=${target.run_id}` : `design=${target.design_id}`
  try {
    const out =
      "run_id" in target
        ? await releaseRunMaterialsOnCancel(container, target.run_id)
        : await releaseDesignMaterialsOnCancel(container, {
            design_id: target.design_id,
            design_removed: true,
            why: `Design ${target.design_id} was removed`,
          })
    const acted = out.filter((o) => o.action !== "skip")
    if (acted.length) {
      logger?.info?.(
        `[jyt-material] ${label} (${source}) cancel: ${acted
          .map((o) => `${o.line_id}=${o.action}${o.credited ? `(credit ${o.credited})` : ""}`)
          .join(", ")}`
      )
    }
    return out
  } catch (e: any) {
    logger?.warn?.(`[jyt-material] ${label} (${source}) JYT material not released after cancel: ${e?.message ?? e}`)
    return []
  }
}

// ───────────────────────── part-cut fabric on cancelled work ─────────────────────────

export type CutSettlementResult = {
  preview: boolean
  /** True when the line was settled before: nothing was written this time. */
  already_settled: boolean
  line_id: string
  bill_id: string
  design_id: string
  payment_case: CutSettlementPaymentCase
  /** `logged`: taken from consumption. `admin`: a person stated the cut metres. */
  source: "logged" | "admin"
  cut_quantity: number
  /** Of the cut, what consumption had already taken off stock. */
  logged_cut_quantity: number
  /** Of the cut, what was never logged: taken off the maker's stock count now. */
  unlogged_cut_quantity: number
  /** What was not cut: the producer does not pay for it and it goes back to JYT. */
  released_quantity: number
  /** Of that, what really became JYT's hold at the maker (never more than stands there). */
  returned_quantity: number
  old_amount: number
  new_amount: number
  credit: number
  /** Freight already billed on the line. It stays. */
  freight_amount: number
  stock_before: number | null
  stock_after: number | null
  /** Consumption logs for this material not yet off stock: they will no longer draw on this line. */
  pending_logs: number
  /** The JYT hold made at the maker for the released fabric. */
  released_earmark_id: string | null
}

const unitOf = (line: any) => String(line.unit ?? "").toLowerCase()
const rupees = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`

/** What the producer is told, in their words, for each way of paying. */
export function cutSettlementProducerText(
  line: { title?: string | null; unit?: string | null },
  s: { cut_quantity: number; released_quantity: number; old_amount: number; new_amount: number; credit: number; payment_case: CutSettlementPaymentCase }
): string {
  const unit = unitOf(line)
  const q = (n: number) => `${n} ${unit}`.trim()
  const money =
    s.credit <= 0
      ? "Nothing more comes off your bill."
      : s.payment_case === "paid"
      ? `${rupees(s.credit)} is now a credit on your bill, not money back.`
      : s.payment_case === "on_account"
      ? `${rupees(s.credit)} came off what you owe JYT.`
      : `Your bill for it dropped from ${rupees(s.old_amount)} to ${rupees(s.new_amount)}.`
  return `The work was cancelled after ${q(s.cut_quantity)} of ${line.title ?? "the fabric"} was cut. You pay for the ${q(s.cut_quantity)} that was cut: ${rupees(s.new_amount)}. The other ${q(s.released_quantity)} went back to JYT. ${money}`
}

const numericJson = (v: number) => JSON.stringify({ value: String(v), precision: 20 })

/**
 * Founder 2026-12-21: work was cancelled and some of the JYT fabric was
 * already cut. The producer pays for the CUT metres only, at the line's own
 * unit cost, fee and GST; the uncut rest goes back to JYT as on an untouched
 * cancel. Freight already billed stays.
 *
 * - unpaid line: a credit lowers the bill to the cut metres and the open pay
 *   link is switched off (the next link asks for the new amount);
 * - paid line: the difference is a CREDIT on the bill, never a refund;
 * - on account: the same credit lowers what is owed.
 *
 * The fabric: the producer's hold ends and what was not cut becomes a JYT
 * hold at the maker, for nobody (as a finished run's leftover does). Cut the
 * admin states beyond what consumption logged comes off the maker's stock
 * count, never below zero. The line, the stock and the figures are fixed in
 * ONE transaction that first locks the stock level (the lock an attach takes),
 * so a cut landing at the same moment cannot be lost.
 *
 * Runs by itself from the cancel path when the logs say what was cut
 * (`auto`); otherwise an admin calls it on a flagged line, preview first.
 * Settling twice changes nothing. `cut_quantity` 0 = nothing was cut after
 * all: the line is released like any untouched cancel.
 */
export async function settleCutMaterialLine(
  container: any,
  input: {
    line_id: string
    /** Omitted = what consumption took off this line. */
    cut_quantity?: number | null
    notes?: string | null
    by: string | null
    preview?: boolean
    /** The cancel path decided this itself: the line needs no flag. */
    auto?: { why: string }
  }
): Promise<CutSettlementResult> {
  const svc = bills(container)
  const line: any = await svc.retrievePurchaseBillMaterial(input.line_id)
  const recorded = line.metadata?.cut_settlement
  if (recorded) {
    // Settled before. A crash half-way is finished here; nothing is done twice.
    const earmarkId = input.preview || recorded.completed_at ? line.leftover_earmark_id ?? null : await finishCutSettlement(container, line.id)
    return {
      preview: input.preview === true,
      already_settled: true,
      line_id: line.id,
      bill_id: line.bill_id,
      design_id: line.design_id,
      payment_case: recorded.payment_case,
      source: recorded.source,
      cut_quantity: Number(recorded.cut_quantity),
      logged_cut_quantity: Number(recorded.logged_cut_quantity ?? 0),
      unlogged_cut_quantity: Number(recorded.unlogged_cut_quantity ?? 0),
      released_quantity: Number(recorded.released_quantity),
      returned_quantity: Number(recorded.returned_quantity ?? recorded.released_quantity),
      old_amount: Number(recorded.old_amount),
      new_amount: Number(recorded.new_amount),
      credit: Number(recorded.credit),
      freight_amount: Number(line.freight_amount ?? 0),
      stock_before: recorded.stock_before ?? null,
      stock_after: recorded.stock_after ?? null,
      pending_logs: 0,
      released_earmark_id: earmarkId,
    }
  }

  const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
  if (!isLiveLine(line)) throw refuse("This material is no longer attached, so there is nothing to settle.")
  const review = line.metadata?.cancel_review
  if (!input.auto && !review) {
    throw refuse("The work on this material has not been called off. Cut fabric is settled only on cancelled work; after a finished run, close the leftover instead.")
  }
  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const runs: any[] = await runService.listProductionRuns({ design_id: line.design_id }, { select: ["id", "status", "partner_id"], take: null })
  const ofThisMaker = (partnerId: string | null | undefined) => !line.maker_partner_id || !partnerId || partnerId === line.maker_partner_id
  if (!input.auto && !review?.design_removed && runs.some((r) => OPEN_RUN(r) && ofThisMaker(r.partner_id))) {
    throw refuse("Another run of this design is open at this maker, so the fabric is still wanted. There is nothing to settle.")
  }

  const consumedBefore = q6(Math.max(0, Number(line.consumed_quantity ?? 0)))
  if ((input.cut_quantity === null || input.cut_quantity === undefined) && !(consumedBefore > 0)) {
    throw refuse("Nothing came off stock as cut on this line. Enter how much was cut (0 if none).")
  }
  const wanted = input.cut_quantity === null || input.cut_quantity === undefined ? consumedBefore : Number(input.cut_quantity)
  const atMaker = !!line.received_at || line.source === "earmark"
  if (wanted > 0 && !atMaker) {
    throw refuse("This fabric has not been counted in at the maker, so none of it can have been cut. Enter 0 to release it, or count it in first.")
  }

  const bill = await svc.retrievePurchaseBill(line.bill_id, { relations: ["payments", "adjustments"] })
  if (bill.status === "cancelled") throw refuse("This bill is cancelled.")
  const creditedSoFar = (bill.adjustments ?? [])
    .filter((a: any) => a.purchase_bill_material_id === line.id && a.kind === "credit" && a.status !== "cancelled")
    .reduce((t: number, a: any) => t + Number(a.amount), 0)
  const plan = planCutSettlement({ line, cut_quantity: wanted, credited_so_far: creditedSoFar })
  if (plan.refusal !== null) throw refuse(plan.refusal)
  const paymentCase = cutSettlementPaymentCase(line, billSettledSoFar(bill.payments ?? []))
  const source: "logged" | "admin" = input.auto ? "logged" : "admin"

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: levels } = await query.graph({
    entity: "inventory_level",
    fields: ["stocked_quantity"],
    filters: { inventory_item_id: line.inventory_item_id, location_id: line.location_id },
  })
  const stockBefore = levels?.[0] ? q6(Number(levels[0].stocked_quantity ?? 0)) : null
  const figures = (stocked: number | null) => {
    const deduct = q6(Math.min(plan.unlogged_cut_quantity, Math.max(0, stocked ?? 0)))
    const after = stocked === null ? null : q6(Math.max(0, stocked - deduct))
    // Never more than stands there. Fabric still on a JYT shelf (cut 0) is simply released.
    const released = plan.cut_quantity > 0 ? q6(Math.min(plan.released_quantity, after ?? 0)) : plan.released_quantity
    return { deduct, after, released }
  }

  const logService: any = container.resolve(CONSUMPTION_LOG_MODULE)
  const logs: any[] = runs.length
    ? await logService.listConsumptionLogs(
        { production_run_id: runs.filter((r) => ofThisMaker(r.partner_id)).map((r) => r.id), inventory_item_id: line.inventory_item_id },
        { take: null }
      )
    : []
  const base = {
    line_id: line.id as string,
    bill_id: line.bill_id as string,
    design_id: line.design_id as string,
    payment_case: paymentCase,
    source,
    cut_quantity: plan.cut_quantity,
    logged_cut_quantity: consumedBefore,
    unlogged_cut_quantity: plan.unlogged_cut_quantity,
    old_amount: plan.old_amount,
    new_amount: plan.new_amount,
    credit: plan.credit,
    freight_amount: Number(line.freight_amount ?? 0),
    stock_before: stockBefore,
    pending_logs: logs.filter((l) => !l.is_committed || !l.inventory_applied_at).length,
  }
  if (input.preview) {
    const f = figures(stockBefore)
    return { preview: true, already_settled: false, ...base, released_quantity: plan.released_quantity, returned_quantity: f.released, stock_after: f.after, released_earmark_id: null }
  }

  const why = input.auto?.why ?? review?.why ?? "The work was called off"
  const stamp = { why, notes: input.notes ?? null, by: input.by, at: new Date().toISOString() }

  // Nothing was cut after all: the same door as an untouched cancel.
  if (!(plan.cut_quantity > 0)) {
    const done = await withdrawMaterialLine(container, { line_id: line.id, by: input.by, reason: `${why}: nothing was cut`, cancel_release: true })
    const fresh: any = await svc.retrievePurchaseBillMaterial(line.id)
    const record = {
      ...stamp,
      cut_quantity: 0,
      logged_cut_quantity: 0,
      unlogged_cut_quantity: 0,
      released_quantity: plan.released_quantity,
      returned_quantity: plan.released_quantity,
      old_amount: plan.old_amount,
      new_amount: 0,
      credit: done.credited,
      payment_case: paymentCase,
      source,
      stock_before: stockBefore,
      stock_after: stockBefore,
      completed_at: new Date().toISOString(),
    }
    await svc.updatePurchaseBillMaterials({ id: line.id, metadata: { ...(fresh.metadata ?? {}), cut_settlement: record } })
    return {
      preview: false,
      already_settled: false,
      ...base,
      new_amount: 0,
      credit: done.credited,
      released_quantity: plan.released_quantity,
      returned_quantity: plan.released_quantity,
      stock_after: stockBefore,
      released_earmark_id: null,
    }
  }

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const changed = "This material was just changed. Reload and try again."
  const fixed = await pg.transaction(async (trx: any) => {
    // The stock level first: the row an attach locks, so nothing can be
    // claimed or cut from under the numbers below.
    const lockedLevel = await trx.raw(
      `select id, stocked_quantity from inventory_level
        where inventory_item_id = ? and location_id = ? and deleted_at is null for update`,
      [line.inventory_item_id, line.location_id]
    )
    const level = lockedLevel?.rows?.[0]
    if (!level) throw refuse("This material has no stock on record at the maker's warehouse, so the cut cannot be settled. Correct the stock first.")
    if (line.source === "earmark" && line.earmark_id) {
      await trx.raw(`select id from inventory_material_earmark where id = ? and deleted_at is null for update`, [line.earmark_id])
    }
    const lockedLine = await trx.raw(
      `select status, consumed_quantity, metadata from inventory_purchase_bill_material where id = ? and deleted_at is null for update`,
      [line.id]
    )
    const now = lockedLine?.rows?.[0]
    if (!now || !isLiveLine(now) || now.metadata?.cut_settlement) throw refuse(changed)
    // More was cut since we read the line: the figures are stale.
    if (Math.abs(Number(now.consumed_quantity ?? 0) - consumedBefore) > 1e-9) throw refuse(changed)

    const stocked = q6(Number(level.stocked_quantity ?? 0))
    const f = figures(stocked)
    if (f.deduct > 0) {
      await trx.raw(`update inventory_level set stocked_quantity = ?, raw_stocked_quantity = ?::jsonb, updated_at = now() where id = ?`, [
        f.after,
        numericJson(f.after as number),
        level.id,
      ])
    }
    const record = {
      ...stamp,
      cut_quantity: plan.cut_quantity,
      logged_cut_quantity: consumedBefore,
      unlogged_cut_quantity: plan.unlogged_cut_quantity,
      stock_deducted: f.deduct,
      released_quantity: plan.released_quantity,
      returned_quantity: f.released,
      held_before: lineHeldQuantity(line),
      old_amount: plan.old_amount,
      new_amount: plan.new_amount,
      credit: plan.credit,
      payment_case: paymentCase,
      source,
      stock_before: stocked,
      stock_after: f.after,
      completed_at: null,
    }
    const won = await trx.raw(
      `update inventory_purchase_bill_material
          set status = 'closed', closed_at = now(), expires_at = null,
              consumed_quantity = ?, raw_consumed_quantity = ?::jsonb,
              leftover_quantity = ?, raw_leftover_quantity = ?::jsonb,
              metadata = coalesce(metadata, '{}'::jsonb) || ?::jsonb, updated_at = now()
        where id = ? and status in ('awaiting_payment', 'active') and deleted_at is null returning id`,
      [
        plan.cut_quantity,
        numericJson(plan.cut_quantity),
        f.released,
        numericJson(f.released),
        JSON.stringify({ cut_settlement: record }),
        line.id,
      ]
    )
    if (!(won?.rows ?? []).length) throw refuse(changed)
    return { stock_before: stocked, stock_after: f.after, released: f.released }
  })

  const earmarkId = await finishCutSettlement(container, line.id)
  return {
    preview: false,
    already_settled: false,
    ...base,
    stock_before: fixed.stock_before,
    stock_after: fixed.stock_after,
    released_quantity: plan.released_quantity,
    returned_quantity: fixed.released,
    released_earmark_id: earmarkId,
  }
}

/**
 * The second half of a cut settlement, after the line and the stock are
 * fixed: the hold, JYT's hold on what was released, the credit, the pay link
 * and the notes. Every step checks what is already there, so running it again
 * (after a crash half-way) does nothing twice.
 */
async function finishCutSettlement(container: any, lineId: string): Promise<string | null> {
  const svc = bills(container)
  const line: any = await svc.retrievePurchaseBillMaterial(lineId)
  const record = line.metadata?.cut_settlement
  if (!record || line.status !== "closed") return line.leftover_earmark_id ?? null
  const released = q6(Number(record.returned_quantity ?? record.released_quantity ?? 0))
  let holderPartnerId: string | null = line.maker_partner_id ?? null

  // The producer's hold ends.
  if (line.source === "earmark" && line.earmark_id) {
    const earmark: any = await svc.retrieveMaterialEarmark(line.earmark_id).catch(() => null)
    holderPartnerId = holderPartnerId ?? earmark?.holder_partner_id ?? null
    if (earmark && !record.earmark_drawn_down) {
      // As when a run finishes: the whole attached quantity leaves the producer's earmark.
      const left = q6(Math.max(0, Number(earmark.quantity) - Number(line.quantity)))
      let reservationId: string | null = earmark.reservation_id ?? null
      if (reservationId) {
        const inventory: any = container.resolve(Modules.INVENTORY)
        const [res] = await inventory.listReservationItems({ id: reservationId }, { take: 1 })
        reservationId = res
          ? await resizeReservation(container, res.id, left > 0 ? q6(Math.max(0, Number(res.quantity) - Number(record.held_before ?? 0))) : 0)
          : null
      }
      await svc.updateMaterialEarmarks({
        id: earmark.id,
        quantity: left,
        reservation_id: reservationId,
        ...(left > 0 ? {} : { status: "released", released_at: new Date() }),
      })
      await svc.updatePurchaseBillMaterials({
        id: line.id,
        metadata: { ...(line.metadata ?? {}), cut_settlement: { ...record, earmark_drawn_down: true } },
      })
      record.earmark_drawn_down = true
    }
  } else if (line.reservation_id) {
    await dropReservation(container, line.reservation_id)
    await svc.updatePurchaseBillMaterials({ id: line.id, reservation_id: null })
  }

  // What was not cut is JYT's again, held at the maker for nobody.
  let earmarkId: string | null = line.leftover_earmark_id ?? null
  if (released > 0 && !earmarkId) {
    try {
      if (!holderPartnerId) throw new Error("no maker is named on the line")
      const earmark: any = await createMaterialEarmark(container, {
        inventory_item_id: line.inventory_item_id,
        holder_partner_id: holderPartnerId,
        held_for_partner_id: null,
        quantity: released,
        unit_cost: Number(line.list_unit_cost ?? line.unit_cost),
        note: `Not cut when the work on design ${line.design_id} was cancelled: JYT's again.`,
        created_by: record.by ?? "system",
      })
      earmarkId = earmark.id
      await svc.updatePurchaseBillMaterials({ id: line.id, leftover_earmark_id: earmarkId })
    } catch (e: any) {
      await feedNote(
        container,
        "Uncut JYT fabric could not be held",
        `Bill line ${line.id}: ${released} was not cut when the work was cancelled, but it could not be held as JYT's at the maker (${e?.message ?? e}). It may read as the maker's own stock until someone earmarks it.`
      )
    }
  }

  // The money: the bill comes down to the cut metres. A credit, never a refund.
  const credit = Math.round(Number(record.credit ?? 0))
  const adjustments: any[] = await svc.listPurchaseBillAdjustments({ bill_id: line.bill_id, purchase_bill_material_id: line.id })
  const booked = adjustments.some((a) => a.status !== "cancelled" && a.metadata?.cut_settlement === true)
  const unit = unitOf(line)
  if (credit > 0 && !booked) {
    await svc.createPurchaseBillAdjustments({
      bill_id: line.bill_id,
      kind: "credit",
      reason: "material_withdrawn",
      amount: credit,
      purchase_bill_material_id: line.id,
      notes: `Work cancelled: ${Number(record.cut_quantity)} ${unit} cut and paid for, ${Number(record.released_quantity ?? 0)} ${unit} not cut and credited`.replace(/  +/g, " "),
      created_by: record.by ?? null,
      metadata: { cut_settlement: true },
    })
  }
  const bill = await svc.retrievePurchaseBill(line.bill_id, { relations: ["payments", "adjustments"] })
  if (bill.status !== "cancelled") {
    await svc.updatePurchaseBills({ id: bill.id, status: nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? []) })
  }
  // An open pay link still asks for the old amount: switched off, so the next one asks for what is due now.
  if (credit > 0) await cancelOpenBillPayment(container, bill.id, "JYT material settled to the cut metres").catch(() => null)

  const text = cutSettlementProducerText(line, {
    cut_quantity: Number(record.cut_quantity),
    released_quantity: Number(record.released_quantity ?? 0),
    old_amount: Number(record.old_amount),
    new_amount: Number(record.new_amount),
    credit,
    payment_case: record.payment_case,
  })
  await feedNote(
    container,
    record.source === "logged" ? "Cut JYT fabric settled by itself" : "Cut JYT fabric settled",
    `${record.why} (design ${line.design_id}), bill line ${line.id}: ${Number(record.cut_quantity)} ${unit} cut, ${released} ${unit} back to JYT at the maker. The producer's line went from ${rupees(record.old_amount)} to ${rupees(record.new_amount)}${credit > 0 ? ` (credit ${rupees(credit)} on bill ${line.bill_id}, not a refund)` : ""}.${
      Number(record.stock_deducted ?? 0) > 0 ? ` ${Number(record.stock_deducted)} ${unit} cut but never logged came off the maker's stock count.` : ""
    }`.replace(/  +/g, " ")
  )
  await createPartnerNotification(container, {
    partner_id: line.producer_partner_id,
    title: "Cancelled work: you pay only for the fabric that was cut",
    description: text,
    url: `/designs/${line.design_id}`,
    resource_type: "purchase_bill_material",
    resource_id: line.id,
    trigger_type: "jyt_material_cut_settled",
    idempotency_key: `jyt_material_cut_settled:${line.id}`,
  } as any).catch(() => false)

  const fresh: any = await svc.retrievePurchaseBillMaterial(line.id)
  await svc.updatePurchaseBillMaterials({
    id: line.id,
    metadata: { ...(fresh.metadata ?? {}), cut_settlement: { ...(fresh.metadata?.cut_settlement ?? record), completed_at: new Date().toISOString() } },
  })
  return earmarkId
}

// ───────────────────────── bad fabric after the incoming check ─────────────────────────

/** A JYT shelf that can give `quantity` of this item now, or null. */
async function jytShelfFor(container: any, itemId: string, quantity: number, preferred?: string | null) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { coreLocationIds } = await resolveCoreLocationIds(container)
  const core = Array.from(coreLocationIds).filter(Boolean)
  if (!core.length) return null
  const { data } = await query.graph({
    entity: "inventory_level",
    fields: ["location_id", "stocked_quantity", "reserved_quantity"],
    filters: { inventory_item_id: itemId, location_id: core },
  })
  const shelves = (data ?? [])
    .map((l: any) => ({ location_id: l.location_id as string, available: availableToAttach({ stocked: l.stocked_quantity, reserved: l.reserved_quantity }) }))
    .filter((l: any) => l.available + 1e-9 >= quantity && (!preferred || l.location_id === preferred))
    .sort((a: any, b: any) => b.available - a.available)
  return shelves[0] ?? null
}

/**
 * JYT's quality check found fabric bad AFTER the maker counted it in. Admin
 * only; preview first. One free replacement of the failed metres (a new hold,
 * a zero-priced line marked as a replacement), or a credit for them in full on
 * the producer's bill (cost + fee + GST in proportion) — never a money refund,
 * never more than the line was billed, never anything for the maker's labour.
 */
export async function recordMaterialQualityFailure(
  container: any,
  input: {
    line_id: string
    failed_quantity: number
    remedy: QualityRemedy
    notes: string
    photos?: string[]
    location_id?: string | null
    by: string | null
    preview?: boolean
  }
) {
  const svc = bills(container)
  const line: any = await svc.retrievePurchaseBillMaterial(input.line_id)
  const credits: any[] = await svc.listPurchaseBillAdjustments({
    bill_id: line.bill_id,
    purchase_bill_material_id: line.id,
    kind: "credit",
    status: "active",
  })
  const plan = planQualityFailure({
    line: { ...line, quality_failure_recorded: !!line.metadata?.quality_failure },
    failed_quantity: input.failed_quantity,
    remedy: input.remedy,
    credited_so_far: credits.reduce((t, a) => t + Number(a.amount), 0),
  })
  if (plan.refusal !== null) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, plan.refusal)

  let shelf: { location_id: string; available: number } | null = null
  if (plan.remedy === "replace") {
    shelf = await jytShelfFor(container, line.inventory_item_id, plan.replacement_quantity, input.location_id)
    if (!shelf) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `JYT has no ${plan.replacement_quantity} ${String(line.unit ?? "").toLowerCase()} of this material free on a JYT shelf to replace it. Give a credit instead, or restock first.`.replace("  ", " ")
      )
    }
  }
  const summary = {
    line_id: line.id as string,
    bill_id: line.bill_id as string,
    remedy: plan.remedy,
    failed_quantity: plan.failed_quantity,
    credit: plan.credit,
    replacement_quantity: plan.replacement_quantity,
    replacement_location_id: shelf?.location_id ?? null,
  }
  if (input.preview) return { preview: true, ...summary, replacement_line_id: null as string | null }

  // Recorded first: a replacement or credit is given once per line.
  const record = {
    failed_quantity: plan.failed_quantity,
    remedy: plan.remedy,
    credit: plan.credit,
    notes: input.notes,
    photos: input.photos ?? [],
    by: input.by,
    at: new Date().toISOString(),
  }
  await svc.updatePurchaseBillMaterials({ id: line.id, metadata: { ...(line.metadata ?? {}), quality_failure: record } })

  let replacementId: string | null = null
  if (plan.remedy === "credit") {
    await svc.createPurchaseBillAdjustments({
      bill_id: line.bill_id,
      kind: "credit",
      reason: "material_quality",
      amount: plan.credit,
      purchase_bill_material_id: line.id,
      notes: `Failed JYT's quality check: ${plan.failed_quantity} ${String(line.unit ?? "").toLowerCase()}. ${input.notes}`.replace("  ", " "),
      created_by: input.by,
    })
    const bill = await svc.retrievePurchaseBill(line.bill_id, { relations: ["payments", "adjustments"] })
    await svc.updatePurchaseBills({ id: bill.id, status: nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? []) })
  } else {
    const created: any = await svc.createPurchaseBillMaterials({
      bill_id: line.bill_id,
      design_id: line.design_id,
      producer_partner_id: line.producer_partner_id,
      inventory_item_id: line.inventory_item_id,
      raw_material_id: line.raw_material_id ?? null,
      title: line.title ?? null,
      unit: line.unit ?? null,
      source: "jyt_location",
      earmark_id: null,
      location_id: shelf!.location_id,
      maker_partner_id: line.maker_partner_id ?? null,
      quantity: plan.replacement_quantity,
      planned_total_added: false,
      unit_cost: Number(line.unit_cost),
      fee_bps: line.fee_bps,
      gst_bps: line.gst_bps,
      // Free: nothing more on the bill.
      cost_amount: 0,
      fee_amount: 0,
      gst_amount: 0,
      amount: 0,
      terms: line.terms,
      status: "claiming",
      replaces_line_id: line.id,
      // Fabric we got wrong travels again at our cost.
      freight_producer_share: line.freight_producer_share == null ? null : 0,
      metadata: { replacement: { of_line_id: line.id, reason: "quality_check" } },
    })
    replacementId = created.id
    try {
      await claimMaterialLine(container, { line_id: created.id, next_status: "active" })
      const reservationId = await createLineReservation(container, created, shelf!.location_id, plan.replacement_quantity)
      await svc.updatePurchaseBillMaterials({ id: created.id, reservation_id: reservationId })
      await addLineToDesign(container, {
        id: created.id,
        design_id: line.design_id,
        inventory_item_id: line.inventory_item_id,
        location_id: shelf!.location_id,
      })
    } catch (e) {
      await svc.deletePurchaseBillMaterials(created.id).catch(() => null)
      await svc.updatePurchaseBillMaterials({ id: line.id, metadata: line.metadata ?? null })
      throw e
    }
    await svc.updatePurchaseBillMaterials({
      id: line.id,
      metadata: { ...(line.metadata ?? {}), quality_failure: { ...record, replacement_line_id: replacementId } },
    })
    await ensureLineTransfer(container, created.id).catch(() => null)
  }
  return { preview: false, ...summary, replacement_line_id: replacementId }
}
