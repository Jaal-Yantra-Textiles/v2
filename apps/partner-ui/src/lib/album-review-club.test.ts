import { describe, expect, it } from "vitest"

import {
  Answer,
  copyDetails,
  copySourceIndex,
  sameDraft,
  separateSaves,
  toDraft,
  undoClubSaves,
} from "./album-review-club"

const fabric = (over: Partial<Answer> = {}): Answer => ({
  spinning: null,
  wholesale_min: null,
  wholesale_max: null,
  retail_min: null,
  retail_max: null,
  note: "small stain near the border",
  fibre: "Cotton",
  width: 44,
  width_unit: "inch",
  metres_available: 12.5,
  price_per_metre: 450,
  min_length_m: 2,
  ...over,
})

describe("copy details from previous", () => {
  it("fills a fabric's details but never its metres or its note", () => {
    const mine = { ...toDraft(null), metres_available: "7", note: "mine" }
    const out = copyDetails(mine, toDraft(fabric()), "fabric")
    expect(out).toMatchObject({ price_per_metre: "450", width: "44", width_unit: "inch", fibre: "Cotton", min_length_m: "2" })
    // The length typed for THIS fabric stays; the other fabric's 12.5 m is not taken.
    expect(out.metres_available).toBe("7")
    expect(out.note).toBe("mine")
  })

  it("leaves the metres empty when none were typed, so the partner has to fill them", () => {
    const out = copyDetails(toDraft(null), toDraft(fabric()), "fabric")
    expect(out.metres_available).toBe("")
    expect(out.note).toBe("")
  })

  it("fills a piece's spinning and both price ranges, not its note", () => {
    const source = toDraft({
      spinning: "hand_spun",
      wholesale_min: 4000,
      wholesale_max: 5500,
      retail_min: 8000,
      retail_max: 11000,
      note: "one of a kind",
    })
    const out = copyDetails(toDraft(null), source, "piece")
    expect(out).toMatchObject({
      spinning: "hand_spun",
      wholesale_min: "4000",
      wholesale_max: "5500",
      retail_min: "8000",
      retail_max: "11000",
      note: "",
    })
  })

  it("copies from the nearest answered card before this one, skipping cards staff filled in", () => {
    const cards = [{ answered: true }, { answered: true }, { answered: false }, { answered: false }]
    expect(copySourceIndex(cards, 3)).toBe(1)
    expect(copySourceIndex(cards, 1)).toBe(0)
    expect(copySourceIndex(cards, 0)).toBe(-1)
    expect(copySourceIndex([{ answered: false }, { answered: false }], 1)).toBe(-1)
  })
})

describe("undo: another photo of the same fabric", () => {
  it("gives the joined-in photo its own empty answer back; the card before needs no save", () => {
    const prevDraft = toDraft(fabric())
    const saves = undoClubSaves({
      prevIds: ["p1"],
      cardIds: ["p2"],
      prevDraft,
      cardDraft: toDraft(null),
      clubbedDraft: prevDraft,
    })
    expect(saves).toHaveLength(1)
    expect(saves[0].ids).toEqual(["p2"])
    expect(sameDraft(saves[0].draft, toDraft(null))).toBe(true)
  })

  it("puts both answers back when the card before had none and took the other one's", () => {
    const cardDraft = toDraft(fabric({ metres_available: 9 }))
    const saves = undoClubSaves({
      prevIds: ["p1"],
      cardIds: ["p2", "p3"],
      prevDraft: toDraft(null),
      cardDraft,
      clubbedDraft: cardDraft,
    })
    expect(saves.map((s) => s.ids)).toEqual([["p2", "p3"], ["p1"]])
    expect(saves[0].draft.metres_available).toBe("9")
    expect(saves[1].draft.metres_available).toBe("")
    expect(saves[1].draft.price_per_metre).toBe("")
  })
})

describe("separate this photo", () => {
  const card = { photos: [{ id: "p1" }, { id: "p2" }, { id: "p3" }], answered: true, answer: fabric() }

  it("a separated fabric keeps the details but not the card's metres", () => {
    const draft = toDraft(card.answer)
    const saves = separateSaves(card, "p2", draft, "fabric")
    expect(saves.map((s) => s.ids)).toEqual([["p1", "p3"], ["p2"]])
    expect(saves[0].draft.metres_available).toBe("12.5")
    expect(saves[1].draft).toMatchObject({ metres_available: "", price_per_metre: "450", fibre: "Cotton" })
  })

  it("a separated piece is one save: there is no length to share", () => {
    const piece = { ...card, answer: { ...fabric(), metres_available: null } }
    expect(separateSaves(piece, "p3", toDraft(piece.answer), "piece")).toHaveLength(1)
  })

  it("does not turn a card staff filled in into the partner's answer", () => {
    const staff = { ...card, answered: false }
    expect(separateSaves(staff, "p1", toDraft(staff.answer), "fabric").map((s) => s.ids)).toEqual([["p2", "p3"]])
  })

  it("does nothing for a card of one photo or a photo that is not in the card", () => {
    expect(separateSaves({ ...card, photos: [{ id: "p1" }] }, "p1", toDraft(null), "fabric")).toEqual([])
    expect(separateSaves(card, "nope", toDraft(null), "fabric")).toEqual([])
  })
})
