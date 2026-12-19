import { buildCards, normalizeCard, saveAlbumReviewCard } from "../album-review"

const PHOTOS = ["m1", "m2", "m3", "m4"]

/** In-memory media service: the folder's photos + answer rows. */
function fakeScope() {
  let n = 0
  const rows: any[] = []
  const media = {
    listMediaFiles: async () =>
      PHOTOS.map((id, i) => ({ id, file_path: `https://cdn/${id}.jpg`, created_at: new Date(2026, 11, 16, 0, i) })),
    listAlbumReviewAnswers: async () => rows.map((r) => ({ ...r })),
    createAlbumReviewAnswers: async (list: any[]) => list.forEach((r) => rows.push({ id: `a${++n}`, ...r })),
    updateAlbumReviewAnswers: async (list: any[]) =>
      list.forEach((u) => Object.assign(rows.find((r) => r.id === u.id), u)),
    retrieveFolder: async () => ({ id: "fold_1", name: "Kashmir shoot" }),
  }
  return { rows, scope: { resolve: () => media } }
}
const LINK = { id: "arev_1", folder_id: "fold_1" }

describe("album review cards (#2909)", () => {
  it("normalizeCard: swaps a backwards range, rounds rupees, refuses strangers", () => {
    const ok = normalizeCard(
      { media_file_ids: ["m2", "m1", "m2"], spinning: "hand_spun", wholesale_min: "5500", wholesale_max: 4000.4 },
      new Set(PHOTOS)
    )
    expect(ok.ids).toEqual(["m2", "m1"])
    expect(ok.group_key).toBe("m2")
    expect(ok.values).toMatchObject({ spinning: "hand_spun", wholesale_min: 4000, wholesale_max: 5500, retail_min: null })
    expect(() => normalizeCard({ media_file_ids: ["zz"] }, new Set(PHOTOS))).toThrow("not in this album")
    expect(() => normalizeCard({ media_file_ids: ["m1"], retail_min: -1 }, new Set(PHOTOS))).toThrow("positive")
    expect(() => normalizeCard({ media_file_ids: [] }, new Set(PHOTOS))).toThrow("at least one photo")
  })

  it("buildCards: unanswered photos are cards of one, in album order", () => {
    const photos = PHOTOS.map((id) => ({ id, url: id, name: null, created_at: null }))
    const cards = buildCards(photos, [
      { media_file_id: "m2", group_key: "m2", spinning: "mill_spun" },
      { media_file_id: "m3", group_key: "m2", spinning: "mill_spun" },
    ])
    expect(cards.map((c) => c.photos.map((p) => p.id))).toEqual([["m1"], ["m2", "m3"], ["m4"]])
    expect(cards.map((c) => c.answered)).toEqual([false, true, false])
  })

  it("clubbing two photos writes one answer to both", async () => {
    const { scope, rows } = fakeScope()
    const out = await saveAlbumReviewCard(scope, LINK, {
      media_file_ids: ["m1", "m2"],
      spinning: "hand_spun",
      retail_min: 8000,
      retail_max: 11000,
    })
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.group_key === "m1" && r.retail_max === 11000)).toBe(true)
    expect(out.cards.map((c) => c.photos.length)).toEqual([2, 1, 1])
    expect(out.answered_cards).toBe(1)
  })

  it("un-clubbing keeps what was typed for the photo that leaves", async () => {
    const { scope, rows } = fakeScope()
    await saveAlbumReviewCard(scope, LINK, { media_file_ids: ["m1", "m2", "m3"], spinning: "hand_spun", wholesale_min: 4000 })
    // m1's card is saved again without m2 and m3: they become their own piece.
    const out = await saveAlbumReviewCard(scope, LINK, { media_file_ids: ["m1"], spinning: "mill_spun" })
    const m2 = rows.find((r) => r.media_file_id === "m2")
    const m3 = rows.find((r) => r.media_file_id === "m3")
    expect(m2).toMatchObject({ group_key: "m2", spinning: "hand_spun", wholesale_min: 4000 })
    expect(m3.group_key).toBe("m2")
    expect(out.cards.map((c) => c.photos.map((p) => p.id))).toEqual([["m1"], ["m2", "m3"], ["m4"]])
  })
})
