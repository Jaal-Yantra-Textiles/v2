/**
 * #3062 — maker agreements (`link_maker_item`), kept by JYT staff: which JYT
 * maker makes and ships one item for a seller on a dedicated instance, what
 * the maker is paid per piece, and who pays them.
 *
 * Each write is one row with nothing to undo, so these are plain calls, not
 * workflows. A change never touches orders already sent: an order keeps the
 * price and the payer it was placed with.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { containerMakerOrderDeps, makerOrderView, type MakerOrderRow } from "./jyt-link-maker-orders"
import { requirePartner } from "./require-partner"
import { JYT_LINK_MODULE } from "../modules/jyt_link"

export type MakerAgreementInput = {
  maker_partner_id: string
  title: string
  unit_price: number
  paid_by?: "partner" | "jyt"
  weight_grams?: number | null
  courier_estimate?: number | null
  from_location_id?: string | null
}
export type MakerAgreementPatch = Partial<Omit<MakerAgreementInput, "maker_partner_id">> & {
  status?: "active" | "paused"
}

const money = (v: unknown) => {
  const n = Number((v as any)?.value ?? v)
  return Number.isFinite(n) ? n : null
}

/** PURE — an agreement as staff read it. */
export function makerAgreementView(row: any, names: Map<string, string> = new Map()) {
  return {
    id: row.id,
    partner_id: row.partner_id,
    partner_name: names.get(row.partner_id) ?? null,
    maker_partner_id: row.maker_partner_id,
    maker_name: names.get(row.maker_partner_id) ?? null,
    title: row.title,
    /** What the maker is paid per piece, in rupees. */
    unit_price: money(row.unit_price),
    /** `partner`: the seller pays the maker directly. `jyt`: JYT pays, from the seller's deposit. */
    paid_by: row.paid_by === "jyt" ? "jyt" : "partner",
    weight_grams: row.weight_grams ?? null,
    courier_estimate: money(row.courier_estimate),
    from_location_id: row.from_location_id ?? null,
    status: row.status,
    created_at: row.created_at ?? null,
  }
}

async function partnerNames(container: MedusaContainer, ids: string[]) {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  if (!unique.length) return new Map<string, string>()
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: unique } })
  return new Map<string, string>((data || []).map((p: any) => [p.id, p.name]))
}

async function requireLocation(container: MedusaContainer, locationId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { id: locationId } })
  if (!data?.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "No stock location with that id")
}

/** A partner's agreements: as the seller (default) or as the maker. */
export async function listMakerAgreements(
  container: MedusaContainer,
  partnerId: string,
  role: "seller" | "maker" = "seller"
) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const rows = await svc.listLinkMakerItems(
    role === "maker" ? { maker_partner_id: partnerId } : { partner_id: partnerId },
    { take: 1000, order: { created_at: "DESC" } }
  )
  const names = await partnerNames(container, rows.flatMap((r: any) => [r.partner_id, r.maker_partner_id]))
  return rows.map((r: any) => makerAgreementView(r, names))
}

export async function createMakerAgreement(container: MedusaContainer, sellerPartnerId: string, input: MakerAgreementInput) {
  await requirePartner(container, sellerPartnerId)
  if (input.maker_partner_id === sellerPartnerId) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The maker and the seller are the same partner.")
  }
  await requirePartner(container, input.maker_partner_id)
  if (input.from_location_id) await requireLocation(container, input.from_location_id)
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const row = await svc.createLinkMakerItems({
    partner_id: sellerPartnerId,
    maker_partner_id: input.maker_partner_id,
    title: input.title,
    unit_price: input.unit_price,
    currency_code: "inr",
    paid_by: input.paid_by ?? "partner",
    weight_grams: input.weight_grams ?? null,
    courier_estimate: input.courier_estimate ?? null,
    from_location_id: input.from_location_id ?? null,
    status: "active",
  })
  const names = await partnerNames(container, [row.partner_id, row.maker_partner_id])
  return makerAgreementView(row, names)
}

/** Change one agreement of this seller. The maker cannot be changed: make a new agreement and pause this one. */
export async function updateMakerAgreement(
  container: MedusaContainer,
  sellerPartnerId: string,
  itemId: string,
  patch: MakerAgreementPatch
) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const [row] = await svc.listLinkMakerItems({ id: itemId, partner_id: sellerPartnerId }, { take: 1 })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No agreement with that id for this partner")
  if (patch.from_location_id) await requireLocation(container, patch.from_location_id)
  const changes: Record<string, unknown> = {}
  for (const key of ["title", "unit_price", "paid_by", "weight_grams", "courier_estimate", "from_location_id", "status"] as const) {
    if (patch[key] !== undefined) changes[key] = patch[key]
  }
  const updated = Object.keys(changes).length ? await svc.updateLinkMakerItems({ id: row.id, ...changes }) : row
  const names = await partnerNames(container, [updated.partner_id, updated.maker_partner_id])
  return makerAgreementView(updated, names)
}

/** How long an order may sit before staff should look at it. */
export const MAKER_SILENT_HOURS = 24
export const LABEL_OVERDUE_HOURS = 72

/**
 * PURE — does this order need someone at JYT to look at it, and why.
 * `maker_silent`: the maker has seen nothing or done nothing for a day.
 * `label_overdue`: accepted three days ago, still no label.
 * `return_open`: the parcel came back and nobody has settled it.
 */
export function makerOrderAttention(
  row: Pick<MakerOrderRow, "status" | "released_at" | "accepted_at" | "return_settled_at">,
  at: Date = new Date()
): "maker_silent" | "label_overdue" | "return_open" | null {
  const hoursSince = (v: unknown) => (v ? (at.getTime() - new Date(v as any).getTime()) / 3_600_000 : 0)
  if (row.status === "returned") return row.return_settled_at ? null : "return_open"
  if (row.status === "released" && hoursSince(row.released_at) >= MAKER_SILENT_HOURS) return "maker_silent"
  if (row.status === "accepted" && hoursSince(row.accepted_at) >= LABEL_OVERDUE_HOURS) return "label_overdue"
  return null
}

/** Maker orders for staff: this partner's as the seller (default) or as the maker, newest first. */
export async function listMakerOrdersForStaff(
  container: MedusaContainer,
  partnerId: string,
  opts: { role?: "seller" | "maker"; status?: string; attention?: boolean } = {}
) {
  const deps = containerMakerOrderDeps(container)
  const rows = (
    await deps.orders.list({
      ...(opts.role === "maker" ? { maker_partner_id: partnerId } : { partner_id: partnerId }),
      ...(opts.status ? { status: opts.status } : {}),
    })
  ).sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())
  const names = await partnerNames(container, rows.flatMap((r) => [r.partner_id, r.maker_partner_id]))
  return rows
    .map((r) => ({
      ...makerOrderView(r),
      partner_id: r.partner_id,
      partner_name: names.get(r.partner_id) ?? null,
      maker_name: names.get(r.maker_partner_id) ?? null,
      ship_to: { city: r.ship_to?.city ?? null, pincode: r.ship_to?.pincode ?? null },
      created_at: r.created_at ?? null,
      /** Why someone at JYT should look at it now, or null. */
      attention: makerOrderAttention(r),
      /** What staff did in the maker's place, and who. */
      staff_actions: (r.metadata?.staff_actions as any[]) ?? [],
    }))
    .filter((o) => !opts.attention || o.attention)
}
