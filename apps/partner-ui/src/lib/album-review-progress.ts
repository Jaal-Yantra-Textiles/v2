/**
 * #2909 — keep a partner's place and unsaved typing in an album review across
 * a refresh (or the phone killing the tab). Saved per link, on this device only;
 * the server stays the truth for answers that were saved.
 */

export type ProgressDraft = Record<string, string | null>

export type AlbumReviewProgress = {
  /** A photo of the piece they were on; survives clubbing (card keys change). */
  photo_id: string | null
  /** Unsaved form values per card key. */
  drafts: Record<string, ProgressDraft>
}

type KV = Pick<Storage, "getItem" | "setItem" | "removeItem">

const EMPTY: AlbumReviewProgress = { photo_id: null, drafts: {} }

/** Keep only a hash-like suffix so the raw link never sits in storage whole. */
export const progressKey = (token: string) => `album-review:${token.slice(-12)}`

const store = (): KV | null => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null
  } catch {
    return null // private mode / blocked storage: just don't remember
  }
}

export const readProgress = (token: string, kv: KV | null = store()): AlbumReviewProgress => {
  if (!kv) return { ...EMPTY, drafts: {} }
  try {
    const raw = kv.getItem(progressKey(token))
    if (!raw) return { ...EMPTY, drafts: {} }
    const v = JSON.parse(raw)
    return {
      photo_id: typeof v?.photo_id === "string" ? v.photo_id : null,
      drafts: v?.drafts && typeof v.drafts === "object" ? v.drafts : {},
    }
  } catch {
    return { ...EMPTY, drafts: {} }
  }
}

const write = (token: string, p: AlbumReviewProgress, kv: KV | null) => {
  if (!kv) return
  try {
    kv.setItem(progressKey(token), JSON.stringify(p))
  } catch {
    // quota full: losing the bookmark is fine
  }
}

export const rememberPiece = (token: string, photoId: string, kv: KV | null = store()) => {
  const p = readProgress(token, kv)
  if (p.photo_id === photoId) return
  write(token, { ...p, photo_id: photoId }, kv)
}

/** Store an unsaved form; pass null once it is saved (or matches the server). */
export const rememberDraft = (
  token: string,
  cardKey: string,
  draft: ProgressDraft | null,
  kv: KV | null = store()
) => {
  const p = readProgress(token, kv)
  const drafts = { ...p.drafts }
  if (draft) drafts[cardKey] = draft
  else if (cardKey in drafts) delete drafts[cardKey]
  else return
  write(token, { ...p, drafts }, kv)
}

/** Where to start: the card holding the remembered photo, else the first unanswered one. */
export const startIndex = (
  cards: { photos: { id: string }[]; answered: boolean }[],
  photoId: string | null
): number => {
  if (!cards.length) return 0
  if (photoId) {
    const at = cards.findIndex((c) => c.photos.some((ph) => ph.id === photoId))
    if (at >= 0) return at
  }
  const open = cards.findIndex((c) => !c.answered)
  return open >= 0 ? open : 0
}
