import { MedusaError, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import { MEDIA_MODULE } from "../modules/media"
import { loadAlbumReview } from "./album-review"
import { pickTargetProfileId } from "./shipping-profile-selection"

/**
 * #2909 — turn a partner's album answers into DRAFT products: one per answered
 * piece, its photos as the images, the spinning and the partner's ₹ ranges in
 * the description and metadata. Drafts are on no sales channel, so no buyer
 * sees them until an admin edits and publishes. A piece already drafted is
 * skipped (its answers carry `metadata.product_id`), so a second run makes no
 * duplicates.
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

export type DraftPlanItem = {
  card_key: string
  piece: number
  title: string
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
  cards: Array<{ key: string; photos: { id: string; url: string }[]; answered: boolean; answer: any; product_id?: string | null }>,
  opts: { price_from: PriceFrom; title_prefix?: string | null; card_keys?: string[] | null; partner_name?: string | null }
): DraftPlanItem[] {
  const only = opts.card_keys?.length ? new Set(opts.card_keys) : null
  const prefix = (opts.title_prefix || label || "Piece").trim()
  return cards
    .map((c, i) => ({ c, piece: i + 1 }))
    .filter(({ c }) => !only || only.has(c.key))
    .map(({ c, piece }) => {
      const a = c.answer ?? {}
      const lines = [
        a.spinning ? `Spinning: ${SPIN_LABEL[a.spinning] ?? a.spinning}.` : null,
        range(a.wholesale_min, a.wholesale_max) ? `Partner's wholesale price: ${range(a.wholesale_min, a.wholesale_max)} per piece.` : null,
        range(a.retail_min, a.retail_max) ? `Partner's retail price: ${range(a.retail_min, a.retail_max)} per piece.` : null,
        a.note ? `Partner's note: ${a.note}` : null,
        opts.partner_name ? `Details from ${opts.partner_name}.` : null,
      ].filter(Boolean) as string[]
      const price = opts.price_from === "none" ? null : (a[opts.price_from] ?? null)
      const item: DraftPlanItem = {
        card_key: c.key,
        piece,
        title: `${prefix} · Piece ${piece}`,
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
  const cards = data.cards.map((c: any) => ({
    ...c,
    product_id: c.photos.map((p: any) => productByPhoto.get(p.id)).find(Boolean) ?? null,
  }))
  return { data, cards, answers: answers ?? [] }
}

export async function draftProductsFromAlbumReview(
  scope: any,
  link: any,
  opts: { price_from: PriceFrom; title_prefix?: string | null; card_keys?: string[] | null; preview: boolean; partner_name?: string | null }
) {
  const { data, cards, answers } = await cardsWithProducts(scope, link)
  const plan = planAlbumDrafts(link.label ?? data.folder.name ?? "Piece", cards, opts)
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
