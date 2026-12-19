import { ContainerRegistrationKeys, MedusaError, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import MediaTextileAnalysisLink from "../links/media-textile-analysis-link"
import { MEDIA_MODULE } from "../modules/media"
import { TEXTILE_ANALYSIS_MODULE } from "../modules/textile-analysis"
import { loadAlbumReview } from "./album-review"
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
 */

export const PRICE_FROM = ["none", "retail_min", "retail_max", "wholesale_min", "wholesale_max"] as const
export type PriceFrom = (typeof PRICE_FROM)[number]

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
  }
): DraftPlanItem[] {
  const only = opts.card_keys?.length ? new Set(opts.card_keys) : null
  const prefix = (opts.title_prefix || label || "Piece").trim()
  return cards
    .map((c, i) => ({ c, piece: i + 1 }))
    .filter(({ c }) => !only || only.has(c.key))
    .map(({ c, piece }) => {
      const a = c.answer ?? {}
      const an = opts.use_analysis === false ? null : c.analysis ?? null
      const lines = [
        an?.description?.trim() || null,
        a.spinning ? `Spinning: ${SPIN_LABEL[a.spinning] ?? a.spinning}.` : null,
        range(a.wholesale_min, a.wholesale_max) ? `Partner's wholesale price: ${range(a.wholesale_min, a.wholesale_max)} per piece.` : null,
        range(a.retail_min, a.retail_max) ? `Partner's retail price: ${range(a.retail_min, a.retail_max)} per piece.` : null,
        a.note ? `Partner's note: ${a.note}` : null,
        opts.partner_name ? `Details from ${opts.partner_name}.` : null,
      ].filter(Boolean) as string[]
      const price = opts.price_from === "none" ? null : (a[opts.price_from] ?? null)
      const title = an?.title?.trim() || `${prefix} · Piece ${piece}`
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
  }
) {
  const { data, cards, answers } = await cardsWithProducts(scope, link)
  const plan = planAlbumDrafts(link.label ?? data.folder.name ?? "Piece", cards, {
    ...opts,
    link_ref: String(link.id).slice(-6),
  })
  const todo = plan.filter((p) => !p.skipped)
  if (opts.preview || !todo.length) {
    return { preview: opts.preview, created: [], plan, to_create: todo.length }
  }

  // Same profile rule as the rest of the platform (#1983): the single default one.
  const fulfillment: any = scope.resolve(Modules.FULFILLMENT)
  const profiles = await fulfillment.listShippingProfiles({}, { take: 50 })
  const shipping_profile_id = pickTargetProfileId(profiles)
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
        options: [{ title: "Default option", values: ["Default option value"] }],
        variants: [
          {
            title: p.title,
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

  return { preview: false, created, plan, to_create: todo.length }
}
