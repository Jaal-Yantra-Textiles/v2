import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import partnerOrderLink from "../links/partner-order"
import { resolveRetailPartnerId } from "../modules/partner_billing/resolve-retail-partner"

/**
 * #2732 — where an order came from, recorded once on `order.metadata.acquisition`.
 *
 * NOT `metadata.source`: other flows already write a plain string there
 * (convert-design-order writes "design-order-convert"), and the two would
 * overwrite each other.
 *
 * Founder definition (2026-12-08): a JYT-brought buyer is anything bought
 * through JYT — our store, partners selling through their JYT store, and our
 * references or referral links. So every retail order is JYT-brought; this
 * record says HOW (which store, which link or campaign, which reference),
 * for reporting and for any later fee rule. It changes no money by itself.
 *
 * The storefront already copies the buyer's first-touch cookies (utm_*, ref,
 * referrer, landing_page, gclid, fbclid) onto the cart, and Medusa copies cart
 * metadata onto the order; this folds them into one record at order.placed.
 */

export const ORDER_SOURCE_KEY = "acquisition"

/**
 * Cart metadata a staff-converted design order must carry onto the order, the
 * way a completed checkout does: the buyer's first-touch tracking and the
 * made-to-order tick.
 */
export const CARRIED_CART_METADATA_KEYS = [
  "ref",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
  "fbclid",
  "referrer",
  "landing_page",
  "made_to_order_terms",
] as const

/** PURE — the subset of cart metadata an order made from that cart keeps. */
export function carriedCartMetadata(cartMetadata: Record<string, any> | null | undefined): Record<string, any> {
  const out: Record<string, any> = {}
  for (const k of CARRIED_CART_METADATA_KEYS) {
    const v = cartMetadata?.[k]
    if (v !== undefined && v !== null && v !== "") out[k] = v
  }
  return out
}

export type OrderSourceKind = "jyt_store" | "partner_store" | "work_order"
export type OrderSourceVia = "reference" | "referral_link" | "campaign" | "referrer" | "direct"

export type OrderSource = {
  kind: OrderSourceKind
  partner_id: string | null
  via: OrderSourceVia
  /** The buyer bought through JYT (founder 2026-12-08). False only for work orders. */
  jyt_brought: boolean
  ref: string | null
  utm: { source: string | null; medium: string | null; campaign: string | null; term: string | null; content: string | null }
  ad_click: "google" | "meta" | null
  referrer: string | null
  landing_page: string | null
  /** A person we know sent this buyer, recorded by staff. */
  reference: { name: string; note: string | null; recorded_by: string | null; recorded_at: string } | null
  recorded_at: string
}

const str = (v: unknown, max = 300): string | null => {
  if (typeof v !== "string") return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}

const viaOf = (s: Pick<OrderSource, "reference" | "ref" | "utm" | "ad_click" | "referrer">): OrderSourceVia =>
  s.reference ? "reference" : s.ref ? "referral_link" : s.utm.source || s.utm.campaign || s.ad_click ? "campaign" : s.referrer ? "referrer" : "direct"

/** PURE — the source record from what the cart carried and who owns the store. */
export function buildOrderSource(input: {
  metadata: Record<string, any> | null | undefined
  partnerId: string | null
  isWorkOrder: boolean
  now: Date
}): OrderSource {
  const md = input.metadata || {}
  const kind: OrderSourceKind = input.isWorkOrder ? "work_order" : input.partnerId ? "partner_store" : "jyt_store"
  const base = {
    ref: str(md.ref, 120),
    utm: {
      source: str(md.utm_source, 120),
      medium: str(md.utm_medium, 120),
      campaign: str(md.utm_campaign, 200),
      term: str(md.utm_term, 200),
      content: str(md.utm_content, 200),
    },
    ad_click: (md.gclid ? "google" : md.fbclid ? "meta" : null) as OrderSource["ad_click"],
    referrer: str(md.referrer, 500),
    reference: null,
  }
  return {
    kind,
    partner_id: input.partnerId ?? null,
    via: viaOf(base),
    jyt_brought: kind !== "work_order",
    ...base,
    landing_page: str(md.landing_page, 500),
    recorded_at: input.now.toISOString(),
  }
}

/** PURE — add (or replace) a staff-recorded reference; `via` becomes "reference". */
export function withReference(
  source: OrderSource,
  reference: { name: string; note?: string | null; recorded_by?: string | null },
  now: Date
): OrderSource {
  const next: OrderSource = {
    ...source,
    reference: {
      name: reference.name.trim().slice(0, 200),
      note: str(reference.note ?? null, 1000),
      recorded_by: reference.recorded_by ?? null,
      recorded_at: now.toISOString(),
    },
  }
  return { ...next, via: viaOf(next) }
}

/**
 * Merge `source` into order.metadata in ONE statement, so it cannot clobber a
 * key another order.placed subscriber writes at the same moment.
 */
async function writeSource(container: any, orderId: string, source: OrderSource) {
  const knex: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  await knex.raw(
    `update "order" set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(?::text, ?::jsonb), updated_at = now() where id = ?`,
    [ORDER_SOURCE_KEY, JSON.stringify(source), orderId]
  )
}

async function loadOrder(container: any, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "sales_channel_id", "metadata"],
    filters: { id: orderId },
  })
  return data?.[0] ?? null
}

async function isWorkOrder(container: any, orderId: string): Promise<boolean> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: partnerOrderLink.entryPoint,
    fields: ["partner_id"],
    filters: { order_id: orderId },
    pagination: { skip: 0, take: 1 },
  })
  return Boolean(data?.[0]?.partner_id)
}

async function deriveSource(container: any, order: any, now: Date): Promise<OrderSource> {
  const work = await isWorkOrder(container, order.id)
  const partnerId = work ? null : await resolveRetailPartnerId(container, order.sales_channel_id)
  return buildOrderSource({ metadata: order.metadata, partnerId: partnerId ?? null, isWorkOrder: work, now })
}

/** order.placed: record the source once. Re-fires keep the first record. */
export async function recordOrderSource(container: any, orderId: string, now = new Date()) {
  const order = await loadOrder(container, orderId)
  if (!order) return null
  if (order.metadata?.[ORDER_SOURCE_KEY]?.kind) return order.metadata[ORDER_SOURCE_KEY] as OrderSource
  const source = await deriveSource(container, order, now)
  await writeSource(container, orderId, source)
  return source
}

/** READ ONLY: the stored record, or (for an order placed before this existed) what it would be. */
export async function readOrderSource(container: any, orderId: string, now = new Date()) {
  const order = await loadOrder(container, orderId)
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
  const stored = order.metadata?.[ORDER_SOURCE_KEY]
  if (stored?.kind) return { source: stored as OrderSource, recorded: true }
  return { source: await deriveSource(container, order, now), recorded: false }
}

/** Admin: record who referred this buyer. Builds the record first if the order has none. */
export async function recordOrderReference(
  container: any,
  input: { order_id: string; name: unknown; note?: unknown; actor?: string | null; now?: Date }
) {
  const now = input.now ?? new Date()
  const name = typeof input.name === "string" ? input.name.trim() : ""
  if (!name) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say who referred this buyer (name).")
  const order = await loadOrder(container, input.order_id)
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
  const current: OrderSource =
    order.metadata?.[ORDER_SOURCE_KEY]?.kind
      ? order.metadata[ORDER_SOURCE_KEY]
      : (await recordOrderSource(container, input.order_id, now))!
  const next = withReference(
    current,
    { name, note: typeof input.note === "string" ? input.note : null, recorded_by: input.actor ?? null },
    now
  )
  await writeSource(container, input.order_id, next)
  return next
}
