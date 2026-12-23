import { ContainerRegistrationKeys, MedusaError, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import MediaTextileAnalysisLink from "../links/media-textile-analysis-link"
import { MEDIA_MODULE } from "../modules/media"
import { TEXTILE_ANALYSIS_MODULE } from "../modules/textile-analysis"
import { PARTNER_MODULE } from "../modules/partner"
import { albumReviewKind, loadAlbumReview, type AlbumReviewKind } from "./album-review"
import { resolveProductShippingProfileId } from "./partner-shipping-profile"
import { pickTargetProfileId } from "./shipping-profile-selection"

/**
 * #2909 — turn a partner's album answers into DRAFT products: one per answered
 * piece, its photos as the images, the spinning and the partner's ₹ ranges in
 * the description and metadata. Drafts are on no sales channel, so no buyer
 * sees them until an admin edits and publishes. A piece already drafted is
 * skipped (its answers carry `metadata.product_id`), so a second run makes no
 * duplicates.
 *
 * When a piece's photos were run through the textile analysis (folder
 * "Extract features"), the best analysis of them gives the draft its title and
 * opening description; the partner's facts follow. Without one the title is
 * "<album> · Piece N".
 *
 * A FABRIC link drafts one product per fabric length instead: fibre, width,
 * metres available and the ₹ price for one metre in the description and, typed,
 * in `metadata.album_review.fabric`. Its one variant is "Per metre", so a price
 * copied from the partner (`price_from: "price_per_metre"`) reads as what it is.
 *
 * `to_partner_store` (off by default) puts the drafts in the link partner's own
 * store sales channel and records them as theirs. It writes the ownership row
 * itself and never emits `product.created_for_partner`: that event is the seam
 * a flow uses to message the partner, and drafting must message nobody.
 */

export const PRICE_FROM = ["none", "retail_min", "retail_max", "wholesale_min", "wholesale_max", "price_per_metre"] as const
export type PriceFrom = (typeof PRICE_FROM)[number]

const PIECE_PRICES: PriceFrom[] = ["retail_min", "retail_max", "wholesale_min", "wholesale_max"]

/**
 * PURE: a price figure that this kind of link never asked for. Returns the
 * reason, or null when the choice fits. Refused rather than drafted with no
 * price: "I asked for a price and got none" must not look like success.
 */
export function priceFromMismatch(kind: AlbumReviewKind, priceFrom: PriceFrom): string | null {
  if (priceFrom === "none") return null
  if (kind === "fabric" && PIECE_PRICES.includes(priceFrom)) {
    return `price_from '${priceFrom}' is a per-piece figure, and this is a fabric link. Use 'price_per_metre' or 'none'.`
  }
  if (kind === "piece" && priceFrom === "price_per_metre") {
    return `price_from 'price_per_metre' is for fabric links, and this is a piece link. Use retail_min, retail_max, wholesale_min, wholesale_max or 'none'.`
  }
  return null
}

/** The fabric facts a draft carries, typed. Null = the partner did not say. */
export type DraftFabric = {
  fibre: string | null
  width: number | null
  width_unit: "cm" | "inch" | null
  metres_available: number | null
  price_per_metre_inr: number | null
  min_length_m: number | null
}

const num = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 })

/** PURE: the fabric part of an answer. `null`/`undefined` stay null; 0 is never invented. */
export function fabricOfAnswer(a: any): DraftFabric {
  return {
    fibre: a?.fibre ?? null,
    width: a?.width ?? null,
    width_unit: a?.width != null ? a?.width_unit ?? null : null,
    metres_available: a?.metres_available ?? null,
    price_per_metre_inr: a?.price_per_metre ?? null,
    min_length_m: a?.min_length_m ?? null,
  }
}

const SPIN_LABEL: Record<string, string> = {
  hand_spun: "Hand-spun",
  mill_spun: "Mill-spun",
  not_sure: "Spinning not confirmed",
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`
const range = (lo: number | null | undefined, hi: number | null | undefined) =>
  lo != null && hi != null ? (lo === hi ? inr(lo) : `${inr(lo)}–${inr(hi)}`) : lo != null ? `from ${inr(lo)}` : hi != null ? `up to ${inr(hi)}` : null

/** The parts of a textile analysis a draft uses. */
export type PieceAnalysis = {
  id: string
  title: string | null
  description: string | null
  confidence: number | null
  cloth_type?: string | null
  primary_color?: string | null
}

const slug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "piece"

export type DraftPlanItem = {
  card_key: string
  piece: number
  title: string
  /** Unique per link + piece: two pieces with the same analysed title never clash. */
  handle: string
  textile_analysis_id: string | null
  description: string
  images: string[]
  price_inr: number | null
  spinning: string | null
  /** What the link asked about. Absent on plans made before fabric links. */
  kind?: AlbumReviewKind
  /** What `price_inr` is for. */
  price_unit?: "piece" | "metre"
  /** Fabric links only. */
  fabric?: DraftFabric | null
  skipped?: "already_drafted" | "not_answered"
  product_id?: string
}

/** PURE: what each answered piece would become. */
export function planAlbumDrafts(
  label: string,
  cards: Array<{
    key: string
    photos: { id: string; url: string }[]
    answered: boolean
    answer: any
    product_id?: string | null
    analysis?: PieceAnalysis | null
  }>,
  opts: {
    price_from: PriceFrom
    title_prefix?: string | null
    card_keys?: string[] | null
    partner_name?: string | null
    /** Short, stable id of the link, for unique handles. */
    link_ref?: string
    /** Default true: use the photo analysis for title/description when there is one. */
    use_analysis?: boolean
    /** Default `piece`. */
    kind?: AlbumReviewKind
  }
): DraftPlanItem[] {
  const only = opts.card_keys?.length ? new Set(opts.card_keys) : null
  const isFabric = opts.kind === "fabric"
  const prefix = (opts.title_prefix || label || (isFabric ? "Fabric" : "Piece")).trim()
  return cards
    .map((c, i) => ({ c, piece: i + 1 }))
    .filter(({ c }) => !only || only.has(c.key))
    .map(({ c, piece }) => {
      const a = c.answer ?? {}
      const an = opts.use_analysis === false ? null : c.analysis ?? null
      const fabric = isFabric ? fabricOfAnswer(a) : null
      const lines = (fabric
        ? [
            an?.description?.trim() || null,
            fabric.fibre ? `Made of: ${fabric.fibre}.` : null,
            fabric.width != null ? `Width: ${num(fabric.width)} ${fabric.width_unit ?? ""}`.trim() + "." : null,
            fabric.metres_available != null ? `Available: ${num(fabric.metres_available)} m.` : null,
            fabric.price_per_metre_inr != null ? `Partner's price: ${inr(fabric.price_per_metre_inr)} per metre.` : null,
            fabric.min_length_m != null ? `Smallest length sold: ${num(fabric.min_length_m)} m.` : null,
            a.note ? `Partner's note: ${a.note}` : null,
            opts.partner_name ? `Details from ${opts.partner_name}.` : null,
          ]
        : [
        an?.description?.trim() || null,
        a.spinning ? `Spinning: ${SPIN_LABEL[a.spinning] ?? a.spinning}.` : null,
        range(a.wholesale_min, a.wholesale_max) ? `Partner's wholesale price: ${range(a.wholesale_min, a.wholesale_max)} per piece.` : null,
        range(a.retail_min, a.retail_max) ? `Partner's retail price: ${range(a.retail_min, a.retail_max)} per piece.` : null,
        a.note ? `Partner's note: ${a.note}` : null,
        opts.partner_name ? `Details from ${opts.partner_name}.` : null,
      ]).filter(Boolean) as string[]
      // Only the figure asked for, and only one this kind of link collects.
      const price =
        opts.price_from === "none" || priceFromMismatch(isFabric ? "fabric" : "piece", opts.price_from)
          ? null
          : (a[opts.price_from] ?? null)
      const title = an?.title?.trim() || `${prefix} · ${isFabric ? "Fabric" : "Piece"} ${piece}`
      const item: DraftPlanItem = {
        card_key: c.key,
        piece,
        title,
        handle: `${slug(title)}-${(opts.link_ref || "album").toLowerCase()}-${piece}`,
        textile_analysis_id: an?.id ?? null,
        description: lines.join("\n"),
        images: c.photos.map((p) => p.url),
        price_inr: price != null ? Number(price) : null,
        spinning: a.spinning ?? null,
      }
      if (isFabric) {
        item.kind = "fabric"
        item.price_unit = "metre"
        item.fabric = fabric
      }
      if (!c.answered) item.skipped = "not_answered"
      else if (c.product_id) {
        item.skipped = "already_drafted"
        item.product_id = c.product_id
      }
      return item
    })
}

/** PURE: of a piece's analyses, the one with a title and the highest confidence. */
export function pickPieceAnalysis(list: PieceAnalysis[]): PieceAnalysis | null {
  const usable = list.filter((a) => a.title || a.description)
  if (!usable.length) return null
  return [...usable].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))[0]
}

/** Each photo's best textile analysis, via the media ↔ analysis link. Never throws: no analysis just means a plain draft. */
async function bestAnalysisByPhoto(scope: any, photoIds: string[]): Promise<Map<string, PieceAnalysis>> {
  const out = new Map<string, PieceAnalysis>()
  if (!photoIds.length) return out
  try {
    const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: links } = await query.graph({
      entity: MediaTextileAnalysisLink.entryPoint,
      fields: ["media_file_id", "textile_analysis_id"],
      filters: { media_file_id: photoIds },
    })
    const ids = [...new Set((links ?? []).map((l: any) => l.textile_analysis_id).filter(Boolean))]
    if (!ids.length) return out
    const svc: any = scope.resolve(TEXTILE_ANALYSIS_MODULE)
    const rows = await svc.listTextileAnalyses({ id: ids }, { take: ids.length })
    const byId = new Map<string, any>((rows ?? []).map((r: any) => [r.id, r]))
    for (const l of links ?? []) {
      const r = byId.get(l.textile_analysis_id)
      if (!r) continue
      const cand: PieceAnalysis = {
        id: r.id,
        title: r.title ?? null,
        description: r.description ?? null,
        confidence: r.confidence ?? null,
        cloth_type: r.cloth_type ?? null,
        primary_color: r.primary_color ?? null,
      }
      const prev = out.get(l.media_file_id)
      out.set(l.media_file_id, prev ? pickPieceAnalysis([prev, cand])! : cand)
    }
  } catch (e: any) {
    scope.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[album-review] textile analysis lookup failed: ${e?.message}`)
  }
  return out
}

/** Cards of a link, each marked with the product it was already drafted into. */
async function cardsWithProducts(scope: any, link: any) {
  const media: any = scope.resolve(MEDIA_MODULE)
  const data = await loadAlbumReview(scope, link)
  const answers = await media.listAlbumReviewAnswers({ link_id: link.id }, { take: 5000 })
  const productByPhoto = new Map<string, string>()
  for (const a of answers ?? []) {
    const pid = a?.metadata?.product_id
    if (pid) productByPhoto.set(a.media_file_id, pid)
  }
  const analysisByPhoto = await bestAnalysisByPhoto(
    scope,
    data.cards.flatMap((c: any) => c.photos.map((p: any) => p.id))
  )
  const cards = data.cards.map((c: any) => ({
    ...c,
    product_id: c.photos.map((p: any) => productByPhoto.get(p.id)).find(Boolean) ?? null,
    analysis: pickPieceAnalysis(c.photos.map((p: any) => analysisByPhoto.get(p.id)).filter(Boolean) as PieceAnalysis[]),
  }))
  return { data, cards, answers: answers ?? [] }
}

export type PartnerStoreTarget = {
  partner_id: string
  store_id: string
  store_name: string | null
  sales_channel_id: string
}

/**
 * PURE: the one store of a partner a draft can go into. A partner with no
 * store, or a store with no sales channel, is refused (the product would exist
 * and be in nobody's shop). Several stores with different channels are refused
 * too rather than taking the first: which shop it lands in is not ours to guess.
 */
export function pickPartnerStoreTarget(
  partner: { id: string; name?: string | null; status?: string | null; stores?: any[] | null } | null | undefined
): PartnerStoreTarget {
  if (!partner?.id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This review link has no partner, so there is no partner store to put the drafts in")
  }
  const who = partner.name || partner.id
  if (partner.status === "inactive") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${who} is inactive. Re-enable the partner before adding products to their store`)
  }
  const stores = (partner.stores ?? []).filter((s: any) => s?.id && s.default_sales_channel_id)
  if (!stores.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${who} has no store with a sales channel yet, so the drafts cannot go into their store. Set up their store first, or run without to_partner_store`
    )
  }
  if (new Set(stores.map((s: any) => s.default_sales_channel_id)).size > 1) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${who} has ${stores.length} stores on different sales channels; which one the drafts belong in was not picked. Run without to_partner_store and add them to the right store by hand`
    )
  }
  return {
    partner_id: partner.id,
    store_id: stores[0].id,
    store_name: stores[0].name ?? null,
    sales_channel_id: stores[0].default_sales_channel_id,
  }
}

async function resolvePartnerStoreTarget(scope: any, partnerId: string | null | undefined): Promise<PartnerStoreTarget> {
  if (!partnerId) return pickPartnerStoreTarget(null)
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "status", "stores.id", "stores.name", "stores.default_sales_channel_id"],
    filters: { id: partnerId },
  })
  return pickPartnerStoreTarget(data?.[0])
}

export async function draftProductsFromAlbumReview(
  scope: any,
  link: any,
  opts: {
    price_from: PriceFrom
    title_prefix?: string | null
    card_keys?: string[] | null
    preview: boolean
    partner_name?: string | null
    use_analysis?: boolean
    /** Default false: no sales channel. True: the link partner's own store channel. */
    to_partner_store?: boolean
    /** The admin doing it, for the ownership record. */
    actor_id?: string | null
  }
) {
  const kind = albumReviewKind(link)
  const mismatch = priceFromMismatch(kind, opts.price_from)
  if (mismatch) throw new MedusaError(MedusaError.Types.INVALID_DATA, mismatch)

  // Resolved before the preview too, so a preview never promises a store the
  // create would then refuse.
  const store = opts.to_partner_store ? await resolvePartnerStoreTarget(scope, link.partner_id) : null

  const { data, cards, answers } = await cardsWithProducts(scope, link)
  const plan = planAlbumDrafts(link.label ?? data.folder.name ?? (kind === "fabric" ? "Fabric" : "Piece"), cards, {
    ...opts,
    kind,
    link_ref: String(link.id).slice(-6),
  })
  const todo = plan.filter((p) => !p.skipped)
  if (opts.preview || !todo.length) {
    return { preview: opts.preview, kind, store, created: [], plan, to_create: todo.length }
  }

  let shipping_profile_id: string | null
  if (store) {
    // Sold from the partner's channel, so shipped on the partner's profile (#1983).
    shipping_profile_id = await resolveProductShippingProfileId(scope, [store.sales_channel_id])
  } else {
    // Same profile rule as the rest of the platform (#1983): the single default one.
    const fulfillment: any = scope.resolve(Modules.FULFILLMENT)
    const profiles = await fulfillment.listShippingProfiles({}, { take: 50 })
    shipping_profile_id = pickTargetProfileId(profiles)
  }
  if (!shipping_profile_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "More than one shipping profile could fit; none was picked")
  }

  const { result } = await createProductsWorkflow(scope).run({
    input: {
      products: todo.map((p) => ({
        title: p.title,
        handle: p.handle,
        description: p.description || undefined,
        status: ProductStatus.DRAFT,
        thumbnail: p.images[0],
        images: p.images.map((url) => ({ url })),
        shipping_profile_id,
        ...(store ? { sales_channels: [{ id: store.sales_channel_id }] } : {}),
        options: [{ title: "Default option", values: ["Default option value"] }],
        variants: [
          {
            title: p.kind === "fabric" ? "Per metre" : p.title,
            options: { "Default option": "Default option value" },
            manage_inventory: false,
            prices: p.price_inr != null ? [{ amount: p.price_inr, currency_code: "inr" }] : [],
          },
        ],
        metadata: {
          source: "album_review",
          album_review: {
            link_id: link.id,
            partner_id: link.partner_id,
            card_key: p.card_key,
            piece: p.piece,
            kind,
            ...(p.kind === "fabric" ? { fabric: p.fabric, price_unit: "metre" } : {}),
            spinning: p.spinning,
            textile_analysis_id: p.textile_analysis_id,
            answer: cards.find((c: any) => c.key === p.card_key)?.answer ?? null,
          },
        },
      })) as any,
    },
  })

  // Mark the answers so a second run skips these pieces.
  const media: any = scope.resolve(MEDIA_MODULE)
  const created = (result as any[]).map((prod, i) => ({ ...todo[i], product_id: prod.id }))
  const updates: any[] = []
  for (const c of created) {
    const card = cards.find((x: any) => x.key === c.card_key)
    const ids = new Set((card?.photos ?? []).map((p: any) => p.id))
    for (const a of answers) {
      if (ids.has(a.media_file_id)) {
        updates.push({ id: a.id, metadata: { ...(a.metadata ?? {}), product_id: c.product_id } })
      }
    }
  }
  if (updates.length) await media.updateAlbumReviewAnswers(updates)

  // The drafts are the partner's: write the ownership row (who made it, for
  // whom, into which store) on the partner ↔ product link. Written directly,
  // NOT through `recordProductProvenance`, which also announces
  // `product.created_for_partner` to the partner. Never throws: the drafts
  // exist by now, so a failed row is reported, not unwound.
  let owned = 0
  if (store) {
    const remoteLink: any = scope.resolve(ContainerRegistrationKeys.LINK)
    const logger: any = scope.resolve(ContainerRegistrationKeys.LOGGER)
    for (const c of created) {
      try {
        await remoteLink.create({
          [PARTNER_MODULE]: { partner_id: store.partner_id },
          [Modules.PRODUCT]: { product_id: c.product_id },
          data: {
            created_by_actor_type: "admin",
            created_by_actor_id: opts.actor_id ?? null,
            created_on_behalf: true,
            store_id: store.store_id,
            source: "album_review",
          },
        })
        owned++
      } catch (e: any) {
        logger?.warn?.(`[album-review] could not record ${c.product_id} as partner ${store.partner_id}'s: ${e?.message ?? e}`)
      }
    }
  }

  return { preview: false, kind, store, owned, created, plan, to_create: todo.length }
}
