import { MedusaError } from "@medusajs/framework/utils"

import { MEDIA_MODULE } from "../modules/media"
import { hashInviteToken } from "../modules/designer-invite/lib/token"

/**
 * Album review links (#2909): a partner is sent one media folder and, per
 * piece, says mill-spun or hand-spun and the wholesale and retail ₹ price
 * range. Shared by the admin routes (mint, read answers) and the public token
 * routes (the partner's page), so both read the folder the same way.
 */

export const PARTNER_PORTAL_URL =
  process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com"

export const albumReviewUrl = (rawToken: string): string =>
  `${PARTNER_PORTAL_URL.replace(/\/$/, "")}/album-review/${rawToken}`

export const SPINNING = ["mill_spun", "hand_spun", "not_sure"] as const
export type Spinning = (typeof SPINNING)[number]

/** PURE: not revoked and, if dated, not yet expired. */
export const isAlbumReviewUsable = (
  link: { revoked_at?: Date | string | null; expires_at?: Date | string | null },
  now: Date
): boolean => {
  if (link.revoked_at) return false
  if (link.expires_at && new Date(link.expires_at).getTime() <= now.getTime()) return false
  return true
}

/** Public fields for a link: never `token_hash`. */
export function presentAlbumReviewLink(link: any) {
  return {
    id: link.id,
    folder_id: link.folder_id,
    partner_id: link.partner_id,
    label: link.label,
    expires_at: link.expires_at,
    revoked_at: link.revoked_at,
    sent_at: link.sent_at,
    usable: isAlbumReviewUsable(link, new Date()),
    created_by: link.created_by,
    created_at: link.created_at,
  }
}

export type CardInput = {
  media_file_ids: string[]
  spinning?: Spinning | null
  /** Rupees. The portal sends what was typed, so text is accepted too. */
  wholesale_min?: number | string | null
  wholesale_max?: number | string | null
  retail_min?: number | string | null
  retail_max?: number | string | null
  note?: string | null
}

const price = (v: unknown, field: string): number | null => {
  if (v === null || v === undefined || v === "") return null
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `${field} must be a positive number of rupees`)
  }
  return Math.round(n)
}

/**
 * PURE: check one card and return the row values every photo in it gets.
 * A range written backwards (max below min) is swapped rather than refused:
 * a partner typing on a phone means the range, not the order.
 */
export function normalizeCard(input: CardInput, folderPhotoIds: Set<string>) {
  const ids = [...new Set((input.media_file_ids ?? []).map((s) => String(s).trim()).filter(Boolean))]
  if (!ids.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "A card needs at least one photo")
  }
  const stranger = ids.find((id) => !folderPhotoIds.has(id))
  if (stranger) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Photo ${stranger} is not in this album`)
  }
  if (input.spinning != null && !SPINNING.includes(input.spinning)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `spinning must be one of ${SPINNING.join(", ")}`)
  }

  const range = (lo: unknown, hi: unknown, name: string): [number | null, number | null] => {
    const a = price(lo, `${name}_min`)
    const b = price(hi, `${name}_max`)
    return a != null && b != null && b < a ? [b, a] : [a, b]
  }
  const [wholesale_min, wholesale_max] = range(input.wholesale_min, input.wholesale_max, "wholesale")
  const [retail_min, retail_max] = range(input.retail_min, input.retail_max, "retail")

  const note = input.note?.toString().trim().slice(0, 1000) || null

  return {
    ids,
    group_key: ids[0],
    values: {
      spinning: input.spinning ?? null,
      wholesale_min,
      wholesale_max,
      retail_min,
      retail_max,
      currency_code: "inr",
      note,
    },
  }
}

export type AlbumPhoto = { id: string; url: string; name: string | null; created_at: string | null }

/** The link behind a raw token, or 404. */
export async function findAlbumReviewLink(scope: any, rawToken: string) {
  const media: any = scope.resolve(MEDIA_MODULE)
  const [link] = await media.listAlbumReviewLinks(
    { token_hash: hashInviteToken(rawToken) },
    { take: 1 }
  )
  if (!link) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Review link not found")
  }
  return link
}

/** The folder's photos, oldest first (the order the shoot was uploaded in). */
export async function loadAlbumPhotos(scope: any, folderId: string): Promise<AlbumPhoto[]> {
  const media: any = scope.resolve(MEDIA_MODULE)
  const files = await media.listMediaFiles(
    { folder_id: folderId, file_type: "image" },
    { order: { created_at: "ASC" }, take: 2000 }
  )
  return (files ?? [])
    .filter((f: any) => f?.file_path)
    .map((f: any) => ({
      id: f.id,
      url: f.file_path,
      name: f.original_name || f.file_name || null,
      created_at: f.created_at ? new Date(f.created_at).toISOString() : null,
    }))
}

/**
 * PURE: photos + answers → cards. A card is one group: its photos in album
 * order, and the answer they share. Unanswered photos are a card of one.
 * Cards follow the album order of their first photo.
 */
export function buildCards(photos: AlbumPhoto[], answers: any[]) {
  const byPhoto = new Map(answers.map((a) => [a.media_file_id, a]))
  const groups = new Map<string, { key: string; photos: AlbumPhoto[]; answer: any | null }>()
  for (const p of photos) {
    const a = byPhoto.get(p.id)
    const key = a?.group_key ?? p.id
    const g = groups.get(key) ?? { key, photos: [] as AlbumPhoto[], answer: null as any }
    g.photos.push(p)
    if (a && !g.answer) g.answer = a
    groups.set(key, g)
  }
  return [...groups.values()].map((g) => ({
    key: g.key,
    photos: g.photos,
    answered: !!g.answer && hasAnyAnswer(g.answer),
    answer: g.answer
      ? {
          spinning: g.answer.spinning ?? null,
          wholesale_min: g.answer.wholesale_min ?? null,
          wholesale_max: g.answer.wholesale_max ?? null,
          retail_min: g.answer.retail_min ?? null,
          retail_max: g.answer.retail_max ?? null,
          currency_code: g.answer.currency_code ?? "inr",
          note: g.answer.note ?? null,
          updated_at: g.answer.updated_at ?? null,
        }
      : null,
  }))
}

export function hasAnyAnswer(a: any): boolean {
  return !!(
    a?.spinning ||
    a?.wholesale_min != null ||
    a?.wholesale_max != null ||
    a?.retail_min != null ||
    a?.retail_max != null ||
    a?.note
  )
}

/** A link's photos and cards. */
export async function loadAlbumReview(scope: any, link: any) {
  const media: any = scope.resolve(MEDIA_MODULE)
  const [photos, answers, folder] = await Promise.all([
    loadAlbumPhotos(scope, link.folder_id),
    media.listAlbumReviewAnswers({ link_id: link.id }, { take: 5000 }),
    media.retrieveFolder(link.folder_id).catch(() => null),
  ])
  const cards = buildCards(photos, answers ?? [])
  return {
    folder: folder ? { id: folder.id, name: folder.name } : { id: link.folder_id, name: null },
    photo_count: photos.length,
    cards,
    answered_cards: cards.filter((c) => c.answered).length,
  }
}

/**
 * Write one card: every photo in it gets the same answer and `group_key`.
 * Photos that were in the same group before but are not in this card keep
 * their answer under their own key (they become their own cards), so
 * un-clubbing never loses what was typed.
 */
export async function saveAlbumReviewCard(scope: any, link: any, input: CardInput) {
  const media: any = scope.resolve(MEDIA_MODULE)
  const photos = await loadAlbumPhotos(scope, link.folder_id)
  const { ids, group_key, values } = normalizeCard(input, new Set(photos.map((p) => p.id)))

  const existing: any[] = await media.listAlbumReviewAnswers({ link_id: link.id }, { take: 5000 })
  const byPhoto = new Map(existing.map((a) => [a.media_file_id, a]))

  // Members of the groups these photos came from that are NOT in this card.
  const oldKeys = new Set(ids.map((id) => byPhoto.get(id)?.group_key).filter(Boolean))
  const leftBehind = existing.filter(
    (a) => oldKeys.has(a.group_key) && !ids.includes(a.media_file_id)
  )
  // Regroup what was left behind under its own first photo, in album order.
  const order = new Map(photos.map((p, i) => [p.id, i]))
  const byOldKey = new Map<string, any[]>()
  for (const a of leftBehind) {
    const list = byOldKey.get(a.group_key) ?? []
    list.push(a)
    byOldKey.set(a.group_key, list)
  }
  const regroup: any[] = []
  for (const list of byOldKey.values()) {
    list.sort((x, y) => (order.get(x.media_file_id) ?? 0) - (order.get(y.media_file_id) ?? 0))
    const key = list[0].media_file_id
    for (const a of list) if (a.group_key !== key) regroup.push({ id: a.id, group_key: key })
  }
  if (regroup.length) await media.updateAlbumReviewAnswers(regroup)

  const updates = ids
    .filter((id) => byPhoto.has(id))
    .map((id) => ({ id: byPhoto.get(id).id, group_key, ...values }))
  const creates = ids
    .filter((id) => !byPhoto.has(id))
    .map((id) => ({ link_id: link.id, media_file_id: id, group_key, ...values }))
  if (updates.length) await media.updateAlbumReviewAnswers(updates)
  if (creates.length) await media.createAlbumReviewAnswers(creates)

  return loadAlbumReview(scope, link)
}

/**
 * The partner apps (#2909 S2) open the same review signed in, without the raw
 * token: a link is found by id and must belong to the signed-in partner.
 * Someone else's link answers 404, not 403, so ids can't be probed.
 */
export async function findPartnerAlbumReviewLink(scope: any, partnerId: string, linkId: string) {
  const media: any = scope.resolve(MEDIA_MODULE)
  const [link] = await media.listAlbumReviewLinks({ id: linkId, partner_id: partnerId }, { take: 1 })
  if (!link) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Review not found")
  }
  return link
}

/** Same header the token page sends, plus the link id for the apps. */
export function albumReviewHeader(link: any, folderName: string | null) {
  return {
    id: link.id,
    label: link.label,
    usable: isAlbumReviewUsable(link, new Date()),
    expires_at: link.expires_at,
    folder_name: folderName,
  }
}
