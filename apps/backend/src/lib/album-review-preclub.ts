import { MedusaError } from "@medusajs/framework/utils"

import { MEDIA_MODULE } from "../modules/media"
import {
  AlbumReviewKind,
  CardInput,
  FABRIC_FIELDS,
  PIECE_FIELDS,
  albumReviewKind,
  buildCards,
  hasAnyAnswer,
  isStaffPrefill,
  loadAlbumPhotos,
  normalizeCard,
} from "./album-review"

/**
 * Staff pre-club and prefill (#2909), before the partner answers.
 *
 * PRE-CLUB: staff put photos of the same fabric / piece together so the
 * partner sees one card and answers once. In the data that is answer rows that
 * share a `group_key` and carry no values: `buildCards` shows one unanswered
 * card, and the partner's own save / separate work on it like any other card.
 *
 * PREFILL: staff also write the answer (from numbers written on the photos)
 * for the partner to check. Those rows carry the values plus `prefilled_at`;
 * the card shows the values but is NOT answered until the partner saves it,
 * which clears `prefilled_at` (`saveAlbumReviewCard`).
 *
 * Only the partner's own answers are untouchable: a row with values and no
 * `prefilled_at` (or one in a group that has such a row, or one a product was
 * drafted from) refuses the whole request by id. Blank rows and staff prefills
 * may be re-grouped, overwritten or cleared by staff.
 */

export type PreclubRow = {
  id: string
  media_file_id: string
  group_key: string
  prefilled_at?: Date | string | null
  metadata?: Record<string, any> | null
  [k: string]: any
}

export type PreclubAnswer = Omit<CardInput, "media_file_ids">

/** A group as sent: plain ids, or ids with an answer to prefill. */
export type PreclubGroupInput = string[] | { media_ids: string[]; answer?: PreclubAnswer | null }

export type PreclubPlan = {
  /** New rows: blank, or carrying a prefill. */
  create: Array<{ media_file_id: string; group_key: string; prefilled_at: Date | null; [k: string]: any }>
  /** Existing rows that change group and / or values. */
  update: Array<{ id: string; group_key: string; [k: string]: any }>
  /** Blank rows that are no longer needed (a card of one needs no row). */
  remove: string[]
  /** The groups as they will be stored: key first, photos in album order. */
  groups: { group_key: string; media_file_ids: string[]; prefilled: boolean }[]
  /** Groups written, including a single photo that only gets a prefill. */
  groups_written: number
  /** Photos in the groups of two or more. */
  photos_clubbed: number
  cards_before: number
  cards_after: number
  /** Cards the partner himself answered (a prefill is not one). */
  answered_cards: number
  /** Cards staff filled in that wait for the partner to check and save. */
  cards_prefilled: number
}

/** The partner's own answer, or a row a product was drafted from: staff must not touch it. */
const isLocked = (a: any): boolean => (hasAnyAnswer(a) && !isStaffPrefill(a)) || !!a?.metadata?.product_id

const refuse = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
}

const list = (ids: string[]) => {
  const shown = ids.slice(0, 20).join(", ")
  return ids.length > 20 ? `${shown} and ${ids.length - 20} more` : shown
}

const filled = (v: unknown) => !(v === null || v === undefined || (typeof v === "string" && v.trim() === ""))

/**
 * PURE: what a pre-club / prefill request would write.
 *
 * - `groups`: media file ids per group, each optionally with an `answer`.
 *   Every id must be a photo of the album and may sit in one group only. A
 *   group of one with no answer is left out (one photo is already its own
 *   card); a group of one WITH an answer is a prefill without clubbing.
 * - `answer` goes through the partner's own `normalizeCard` for the link's
 *   `kind`, so the same limits apply and the other kind's fields are refused.
 *   An answer with every field empty is no answer.
 * - A group with no answer is written BLANK: re-grouping photos that carried a
 *   staff prefill drops that prefill unless the answer is sent again.
 * - `clear`: first undo every club and prefill the partner has not answered
 *   (photos not named in `groups` go back to plain cards of one). With
 *   `groups` too, this REPLACES them with the ones given.
 * - A re-clubbed photo moves to its new group. What is left of its old group
 *   regroups under its own first photo in album order (as
 *   `saveAlbumReviewCard`) and keeps any prefill; a BLANK leftover of one
 *   loses its row, so it reads as a plain never-touched photo.
 * - `group_key` is the group's first photo in album order (as `normalizeCard`).
 */
export function planAlbumPreclub(input: {
  photos: { id: string }[]
  answers: PreclubRow[]
  groups: PreclubGroupInput[]
  clear?: boolean
  kind?: AlbumReviewKind
  now?: Date
}): PreclubPlan {
  const { photos, answers } = input
  const kind: AlbumReviewKind = input.kind ?? "piece"
  const now = input.now ?? new Date()
  const order = new Map(photos.map((p, i) => [p.id, i]))
  const folderIds = new Set(order.keys())
  const byPhoto = new Map(answers.map((a) => [a.media_file_id, a]))
  const membersOf = new Map<string, PreclubRow[]>()
  for (const a of answers) {
    const l = membersOf.get(a.group_key) ?? []
    l.push(a)
    membersOf.set(a.group_key, l)
  }
  const lockedKeys = new Set(
    [...membersOf.entries()].filter(([, rows]) => rows.some(isLocked)).map(([key]) => key)
  )

  // 1. The request: clean ids, strangers, an id in two groups.
  const wanted = (input.groups ?? []).map((g) => {
    const raw = Array.isArray(g) ? g : g?.media_ids
    const answer = Array.isArray(g) ? null : g?.answer ?? null
    return { ids: [...new Set((raw ?? []).map((s) => String(s ?? "").trim()).filter(Boolean))], answer }
  })
  const strangers = [...new Set(wanted.flatMap((w) => w.ids).filter((id) => !order.has(id)))]
  if (strangers.length) {
    refuse(`Not photos of this album: ${list(strangers)}. Nothing was changed.`)
  }
  const seen = new Set<string>()
  const twice = new Set<string>()
  for (const w of wanted) for (const id of w.ids) (seen.has(id) ? twice : seen).add(id)
  if (twice.size) {
    refuse(`A photo can be in one group only. In more than one: ${list([...twice])}. Nothing was changed.`)
  }

  // 2. Each group's key and, if staff sent an answer, the values every photo gets.
  const blank = photos.length ? normalizeCard({ media_file_ids: [photos[0].id] }, folderIds, kind).values : null
  const groups = wanted
    .filter((w) => w.ids.length)
    .map((w) => {
      const ids = [...w.ids].sort((a, b) => order.get(a)! - order.get(b)!)
      let values: Record<string, any> | null = null
      if (w.answer) {
        const wrong = (kind === "fabric" ? PIECE_FIELDS : FABRIC_FIELDS).find((f) => filled((w.answer as any)[f]))
        if (wrong) {
          refuse(
            `This is a ${kind} album: \`${wrong}\` is not one of its questions (group starting ${ids[0]}). ` +
              `A ${kind} answer takes ${(kind === "fabric" ? FABRIC_FIELDS : PIECE_FIELDS).join(", ")}, note. Nothing was changed.`
          )
        }
        let normal: ReturnType<typeof normalizeCard>
        try {
          normal = normalizeCard({ ...w.answer, media_file_ids: ids }, folderIds, kind)
        } catch (e: any) {
          return refuse(`${e?.message ?? "Invalid answer"} (group starting ${ids[0]}). Nothing was changed.`)
        }
        if (hasAnyAnswer(normal.values)) values = normal.values
      }
      return { group_key: ids[0], media_file_ids: ids, values }
    })
    .filter((g) => g.media_file_ids.length >= 2 || g.values)
    .sort((a, b) => order.get(a.group_key)! - order.get(b.group_key)!)
  const target = new Map<string, (typeof groups)[number]>()
  for (const g of groups) for (const id of g.media_file_ids) target.set(id, g)

  // 3. Never touch the partner's own answer, or a photo in a group that has one.
  const answered = [...target.keys()].filter((id) => {
    const row = byPhoto.get(id)
    return !!row && (isLocked(row) || lockedKeys.has(row.group_key))
  })
  if (answered.length) {
    refuse(
      `Already answered by the partner (or in a group he answered), so they cannot be changed: ${list(answered)}. ` +
        `Nothing was changed. Leave these photos out and send the rest again.`
    )
  }

  // 4. Writes for the photos named.
  const create: PreclubPlan["create"] = []
  const update: PreclubPlan["update"] = []
  const remove: string[] = []
  const touchedOldKeys = new Set<string>()
  for (const [id, g] of target) {
    const row = byPhoto.get(id)
    const cells = g.values ? { ...g.values, prefilled_at: now } : { ...(blank ?? {}), prefilled_at: null }
    if (!row) {
      create.push({ media_file_id: id, group_key: g.group_key, ...cells })
      continue
    }
    touchedOldKeys.add(row.group_key)
    // A blank row already in place is left alone, so the same request twice writes nothing.
    if (g.values || row.group_key !== g.group_key || hasAnyAnswer(row) || isStaffPrefill(row)) {
      update.push({ id: row.id, group_key: g.group_key, ...cells })
    }
  }

  // 5. What is left behind: the rest of the old groups those photos came from,
  //    or with `clear` every group the partner has not answered.
  const leftoverKeys = input.clear
    ? [...membersOf.keys()].filter((k) => !lockedKeys.has(k))
    : [...touchedOldKeys]
  for (const key of leftoverKeys) {
    const rest = (membersOf.get(key) ?? []).filter((a) => !target.has(a.media_file_id))
    // A row for a photo that has left the album says nothing: drop it.
    const gone = rest.filter((a) => !order.has(a.media_file_id))
    const here = rest
      .filter((a) => order.has(a.media_file_id))
      .sort((x, y) => order.get(x.media_file_id)! - order.get(y.media_file_id)!)
    for (const a of gone) remove.push(a.id)
    if (input.clear || (here.length === 1 && !hasAnyAnswer(here[0]))) {
      for (const a of here) remove.push(a.id)
      continue
    }
    if (!here.length) continue
    const newKey = here[0].media_file_id
    for (const a of here) if (a.group_key !== newKey) update.push({ id: a.id, group_key: newKey })
  }

  // 6. Before / after, through the same reader the pages use.
  const removed = new Set(remove)
  const changed = new Map(update.map((u) => [u.id, u]))
  const after = [
    ...answers.filter((a) => !removed.has(a.id)).map((a) => ({ ...a, ...(changed.get(a.id) ?? {}) })),
    ...create,
  ]
  const before = buildCards(photos as any, answers)
  const cardsAfter = buildCards(photos as any, after)

  return {
    create,
    update,
    remove,
    groups: groups.map((g) => ({ group_key: g.group_key, media_file_ids: g.media_file_ids, prefilled: !!g.values })),
    groups_written: groups.length,
    photos_clubbed: groups.filter((g) => g.media_file_ids.length >= 2).reduce((n, g) => n + g.media_file_ids.length, 0),
    cards_before: before.length,
    cards_after: cardsAfter.length,
    answered_cards: cardsAfter.filter((c) => c.answered).length,
    cards_prefilled: cardsAfter.filter((c) => c.prefilled).length,
  }
}

/**
 * Plan a pre-club / prefill for a link and, unless `preview`, write it.
 */
export async function clubAlbumReviewPhotos(
  scope: any,
  link: { id: string; folder_id: string; kind?: string | null },
  input: { groups: PreclubGroupInput[]; clear?: boolean; preview?: boolean }
) {
  const media: any = scope.resolve(MEDIA_MODULE)
  const [photos, answers] = await Promise.all([
    loadAlbumPhotos(scope, link.folder_id),
    media.listAlbumReviewAnswers({ link_id: link.id }, { take: 5000 }),
  ])
  const plan = planAlbumPreclub({
    photos,
    answers: answers ?? [],
    groups: input.groups,
    clear: input.clear,
    kind: albumReviewKind(link),
  })
  if (!input.preview) {
    // Leftovers first, then moves, then new rows: no moment where a photo sits
    // in two groups.
    if (plan.remove.length) await media.deleteAlbumReviewAnswers(plan.remove)
    if (plan.update.length) await media.updateAlbumReviewAnswers(plan.update)
    if (plan.create.length) {
      await media.createAlbumReviewAnswers(plan.create.map((c) => ({ link_id: link.id, ...c })))
    }
  }
  return plan
}
