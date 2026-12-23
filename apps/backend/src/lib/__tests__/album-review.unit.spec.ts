import {
  albumReviewAppNotice,
  albumReviewAppPath,
  albumReviewHeader,
  albumReviewKind,
  buildCards,
  normalizeCard,
  normalizeFabric,
  positiveAmount,
  presentAlbumReviewLink,
  saveAlbumReviewCard,
} from "../album-review"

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

describe("album review for fabric", () => {
  const folder = new Set(PHOTOS)

  it("a link with no kind (every link before the column) is a piece link", () => {
    expect(albumReviewKind({})).toBe("piece")
    expect(albumReviewKind({ kind: null })).toBe("piece")
    expect(albumReviewKind({ kind: "fabric" })).toBe("fabric")
    expect(presentAlbumReviewLink({ id: "arev_1" }).kind).toBe("piece")
    expect(albumReviewHeader({ id: "arev_1", kind: "fabric" }, null).kind).toBe("fabric")
  })

  it("normalizes a fabric answer as typed on a phone", () => {
    const out = normalizeCard(
      {
        media_file_ids: ["m1", "m2"],
        fibre: "  Cotton   silk ",
        width: "44",
        width_unit: "inch",
        metres_available: "12.5",
        price_per_metre: "450",
        min_length_m: 2,
        note: " woven border ",
      },
      folder,
      "fabric"
    )
    expect(out.values).toMatchObject({
      fibre: "Cotton silk",
      width: 44,
      width_unit: "inch",
      metres_available: 12.5,
      price_per_metre: 450,
      min_length_m: 2,
      note: "woven border",
      // The piece columns stay empty on a fabric answer.
      spinning: null,
      wholesale_min: null,
      retail_max: null,
    })
  })

  it("an empty field stays null and never becomes 0", () => {
    for (const empty of ["", "   ", null, undefined]) {
      const v = normalizeFabric({
        media_file_ids: ["m1"],
        fibre: empty as any,
        width: empty as any,
        width_unit: "cm",
        metres_available: empty as any,
        price_per_metre: empty as any,
        min_length_m: empty as any,
      })
      expect(v).toEqual({
        fibre: null,
        width: null,
        width_unit: null, // a unit with no width says nothing
        metres_available: null,
        price_per_metre: null,
        min_length_m: null,
      })
    }
    // Only the note: still an answer, and every number is null (not 0).
    const noteOnly = normalizeCard({ media_file_ids: ["m1"], note: "ask me" }, folder, "fabric")
    expect(noteOnly.values.price_per_metre).toBeNull()
    expect(noteOnly.values.metres_available).toBeNull()
    expect(positiveAmount("", "x", { max: 10, decimals: 0 })).toBeNull()
  })

  it("refuses zero, negatives, non-numbers and figures past the limits", () => {
    const f = (extra: any) => () => normalizeFabric({ media_file_ids: ["m1"], ...extra })
    expect(f({ price_per_metre: 0 })).toThrow("more than 0")
    expect(f({ price_per_metre: "0" })).toThrow("more than 0")
    expect(f({ price_per_metre: "0.2" })).toThrow("more than 0") // rounds to ₹0
    expect(f({ metres_available: -3 })).toThrow("must be a number")
    expect(f({ metres_available: "12m" })).toThrow("must be a number")
    expect(f({ metres_available: "1e3" })).toThrow("must be a number")
    expect(f({ metres_available: true })).toThrow("must be a number")
    expect(f({ metres_available: 100001 })).toThrow("too large")
    expect(f({ price_per_metre: 1000001 })).toThrow("too large")
    expect(f({ width: 401, width_unit: "inch" })).toThrow("too large")
    expect(f({ width: 401, width_unit: "cm" })).not.toThrow()
    expect(f({ width: 1001, width_unit: "cm" })).toThrow("too large")
    expect(f({ width: 44 })).toThrow("cm or inch")
    expect(f({ width: 44, width_unit: "feet" })).toThrow("width_unit")
    expect(f({ fibre: "x".repeat(81) })).toThrow("80")
    expect(f({ metres_available: 5, min_length_m: 6 })).toThrow("smallest length")
    expect(f({ metres_available: 5, min_length_m: 5 })).not.toThrow()
  })

  it("rounds lengths to 2 decimals and the price to whole rupees", () => {
    const v = normalizeFabric({ media_file_ids: ["m1"], metres_available: "12.456", price_per_metre: 449.6, width: "111.76", width_unit: "cm" })
    expect(v).toMatchObject({ metres_available: 12.46, price_per_metre: 450, width: 111.76 })
  })

  it("one link asks one set of questions: the other kind's answer is refused, not dropped", () => {
    expect(() => normalizeCard({ media_file_ids: ["m1"], spinning: "hand_spun" }, folder, "fabric")).toThrow("asks about fabric")
    expect(() => normalizeCard({ media_file_ids: ["m1"], retail_min: 900 }, folder, "fabric")).toThrow("asks about fabric")
    expect(() => normalizeCard({ media_file_ids: ["m1"], price_per_metre: 450 }, folder, "piece")).toThrow("asks about pieces")
    expect(() => normalizeCard({ media_file_ids: ["m1"], price_per_metre: 450 }, folder)).toThrow("asks about pieces")
    // An older app sends the piece keys as nulls beside nothing typed: fine.
    expect(() =>
      normalizeCard({ media_file_ids: ["m1"], spinning: null, wholesale_min: null, retail_max: "", note: "x" }, folder, "fabric")
    ).not.toThrow()
  })

  it("a piece answer still writes nulls into the fabric columns", () => {
    const v = normalizeCard({ media_file_ids: ["m1"], spinning: "hand_spun", retail_min: 0 }, folder).values
    expect(v).toMatchObject({ fibre: null, width: null, price_per_metre: null, metres_available: null })
    expect(v.retail_min).toBe(0) // unchanged piece rule: 0 was allowed there
  })

  it("a fabric card saves, reads back and counts as answered", async () => {
    const { scope, rows } = fakeScope()
    const out = await saveAlbumReviewCard(scope, { ...LINK, kind: "fabric" }, {
      media_file_ids: ["m1", "m2"],
      fibre: "Cotton",
      width: 44,
      width_unit: "inch",
      metres_available: "12.5",
      price_per_metre: "450",
    })
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.price_per_metre === 450 && r.min_length_m === null)).toBe(true)
    expect(out.answered_cards).toBe(1)
    expect(out.cards[0].answer).toMatchObject({
      fibre: "Cotton",
      width: 44,
      width_unit: "inch",
      metres_available: 12.5,
      price_per_metre: 450,
      min_length_m: null,
      spinning: null,
    })
    // Only metres typed is still an answer.
    const photos = PHOTOS.map((id) => ({ id, url: id, name: null, created_at: null }))
    expect(buildCards(photos, [{ media_file_id: "m3", group_key: "m3", metres_available: 4 }])[2].answered).toBe(true)
    expect(buildCards(photos, [{ media_file_id: "m3", group_key: "m3" }])[2].answered).toBe(false)
  })

  it("the app notification points at the link id, never the token", () => {
    expect(albumReviewAppPath("arev_01ABC")).toBe("/album-review/arev_01ABC")
    expect(albumReviewAppNotice("piece", 13, "Kashmir shoot")).toEqual({
      title: "Photos to look at",
      description: "13 photos of your work: Kashmir shoot. Tell us the price and details.",
    })
    expect(albumReviewAppNotice("fabric", 1, null).description).toBe(
      "1 photo of your fabric. Tell us the price for one metre and the details."
    )
  })
})
