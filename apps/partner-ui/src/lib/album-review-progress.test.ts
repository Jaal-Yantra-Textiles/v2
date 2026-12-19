import { describe, expect, it } from "vitest"

import { progressKey, readProgress, rememberDraft, rememberPiece, startIndex } from "./album-review-progress"

const memory = () => {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  }
}

const T = "qwAEqh_5678qstnxbtld9Wc7iK5NqAkDDpJ2Pp9v9SI"

describe("album review progress", () => {
  it("remembers the piece and unsaved typing, then forgets a saved draft", () => {
    const kv = memory()
    rememberPiece(T, "ph_7", kv)
    rememberDraft(T, "ph_7", { spinning: "hand_spun", wholesale_min: "4000" }, kv)
    expect(readProgress(T, kv)).toEqual({
      photo_id: "ph_7",
      drafts: { ph_7: { spinning: "hand_spun", wholesale_min: "4000" } },
    })
    rememberDraft(T, "ph_7", null, kv)
    expect(readProgress(T, kv).drafts).toEqual({})
    // The raw link is never stored whole.
    expect([...kv.m.keys()][0]).not.toContain(T)
  })

  it("survives garbage and missing storage", () => {
    const kv = memory()
    kv.setItem(progressKey(T), "{not json")
    expect(readProgress(T, kv)).toEqual({ photo_id: null, drafts: {} })
    expect(readProgress(T, null)).toEqual({ photo_id: null, drafts: {} })
    rememberPiece(T, "x", null) // no throw
  })

  it("starts at the remembered photo's card, even after clubbing, else the first open one", () => {
    const cards = [
      { photos: [{ id: "a" }], answered: true },
      { photos: [{ id: "b" }, { id: "c" }], answered: false },
      { photos: [{ id: "d" }], answered: false },
    ]
    expect(startIndex(cards, "c")).toBe(1)
    expect(startIndex(cards, "d")).toBe(2)
    expect(startIndex(cards, "gone")).toBe(1)
    expect(startIndex(cards, null)).toBe(1)
    expect(startIndex([], "a")).toBe(0)
  })
})
