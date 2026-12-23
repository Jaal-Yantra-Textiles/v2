/**
 * #2909 — the two "same as the one before" actions on the album review page,
 * kept apart because a partner mixed them up and joined nine different fabrics
 * into one card with one metre count:
 *
 *   - ANOTHER PHOTO OF THE SAME fabric/piece: the photo joins the card before
 *     it. One thing, several photos, one answer. It can be undone.
 *   - COPY DETAILS FROM PREVIOUS: the card stays its OWN fabric/piece and only
 *     its form is filled in. Nothing is saved until the partner presses Save.
 *
 * Everything here is pure, so the rules can be tested without the page.
 */

export type Spinning = "mill_spun" | "hand_spun" | "not_sure"
export type Kind = "piece" | "fabric"
export type WidthUnit = "cm" | "inch"

export type Answer = {
  spinning: Spinning | null
  wholesale_min: number | null
  wholesale_max: number | null
  retail_min: number | null
  retail_max: number | null
  note: string | null
  // Fabric albums. Optional: older responses do not carry them.
  fibre?: string | null
  width?: number | null
  width_unit?: WidthUnit | null
  metres_available?: number | null
  price_per_metre?: number | null
  min_length_m?: number | null
}

/** The form as typed: every box is text, an empty box is "". */
export type Draft = {
  spinning: Spinning | null
  wholesale_min: string
  wholesale_max: string
  retail_min: string
  retail_max: string
  note: string
  fibre: string
  width: string
  width_unit: WidthUnit
  metres_available: string
  price_per_metre: string
  min_length_m: string
}

export const toDraft = (a: Answer | null): Draft => ({
  spinning: a?.spinning ?? null,
  wholesale_min: a?.wholesale_min != null ? String(a.wholesale_min) : "",
  wholesale_max: a?.wholesale_max != null ? String(a.wholesale_max) : "",
  retail_min: a?.retail_min != null ? String(a.retail_min) : "",
  retail_max: a?.retail_max != null ? String(a.retail_max) : "",
  note: a?.note ?? "",
  fibre: a?.fibre ?? "",
  width: a?.width != null ? String(a.width) : "",
  width_unit: a?.width_unit ?? "inch",
  metres_available: a?.metres_available != null ? String(a.metres_available) : "",
  price_per_metre: a?.price_per_metre != null ? String(a.price_per_metre) : "",
  min_length_m: a?.min_length_m != null ? String(a.min_length_m) : "",
})

export const sameDraft = (a: Draft, b: Draft) =>
  (Object.keys(a) as (keyof Draft)[]).every((k) => (a[k] ?? "") === (b[k] ?? ""))

/**
 * What "Copy details from previous" fills in.
 *
 * NOT copied, on purpose:
 *   - `metres_available`: every fabric has its own length. Copying it is how
 *     one metre count ends up standing for several fabrics.
 *   - `note`: a note is about one thing ("small stain near the border").
 */
export const COPIED_FIELDS: Record<Kind, readonly (keyof Draft)[]> = {
  fabric: ["price_per_metre", "width", "width_unit", "fibre", "min_length_m"],
  piece: ["spinning", "wholesale_min", "wholesale_max", "retail_min", "retail_max"],
}

/** The current form with the copied fields taken from `source`; the rest is left as typed. */
export const copyDetails = (current: Draft, source: Draft, kind: Kind): Draft => {
  const next: Record<string, unknown> = { ...current }
  for (const f of COPIED_FIELDS[kind]) next[f] = source[f]
  return next as Draft
}

/**
 * The card to copy from: the nearest one BEFORE this card that the partner has
 * answered. A card staff filled in and he has not saved yet is not his answer,
 * so it is skipped. -1 when there is none.
 */
export const copySourceIndex = (cards: { answered: boolean }[], index: number): number => {
  for (let i = Math.min(index, cards.length) - 1; i >= 0; i--) {
    if (cards[i].answered) return i
  }
  return -1
}

export type CardSave = { ids: string[]; draft: Draft }

/** Both cards as they were on the server just before one was joined into the other. */
export type ClubSnapshot = {
  /** Photos of the card before (the one that grew). */
  prevIds: string[]
  /** Photos of the card that was joined in. */
  cardIds: string[]
  prevDraft: Draft
  cardDraft: Draft
  /** The answer the joined card was saved with. */
  clubbedDraft: Draft
}

/**
 * The saves that undo a join, in order. The server keeps what was typed on a
 * photo that leaves a card, so:
 *   1. save the joined-in photos alone with their OWN old answer (an empty
 *      answer if they had none: the card reads as not answered again);
 *   2. the card before keeps the joined answer, which is its own old answer
 *      unless it had none and took the other card's. Only then is it saved back.
 */
export const undoClubSaves = (s: ClubSnapshot): CardSave[] => {
  const saves: CardSave[] = [{ ids: s.cardIds, draft: s.cardDraft }]
  if (!sameDraft(s.clubbedDraft, s.prevDraft)) saves.push({ ids: s.prevIds, draft: s.prevDraft })
  return saves
}

/**
 * The saves that take one photo out of a card. The photo becomes its own card
 * and the server leaves the card's answer on it. On a FABRIC album that answer
 * holds a metre count that belonged to the card, so the separated fabric is
 * saved again with the metres empty: two fabrics must never share one length.
 *
 * A card staff filled in (not answered yet) is left alone: saving it here would
 * turn staff's guess into the partner's answer.
 */
export const separateSaves = (
  card: { photos: { id: string }[]; answered: boolean; answer: Answer | null },
  photoId: string,
  draft: Draft,
  kind: Kind
): CardSave[] => {
  const rest = card.photos.filter((p) => p.id !== photoId).map((p) => p.id)
  if (!rest.length || rest.length === card.photos.length) return []
  const saves: CardSave[] = [{ ids: rest, draft }]
  if (kind === "fabric" && card.answered && card.answer?.metres_available != null) {
    saves.push({ ids: [photoId], draft: { ...toDraft(card.answer), metres_available: "" } })
  }
  return saves
}
