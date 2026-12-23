import { buildCards, saveAlbumReviewCard } from "../album-review"
import { clubAlbumReviewPhotos, planAlbumPreclub } from "../album-review-preclub"

const IDS = ["m1", "m2", "m3", "m4", "m5", "m6"]
const PHOTOS = IDS.map((id) => ({ id, url: id, name: null, created_at: null }))
const blank = (id: string, media_file_id: string, group_key: string) => ({ id, media_file_id, group_key })

/** Apply a plan to rows the way the service would. */
const apply = (rows: any[], plan: ReturnType<typeof planAlbumPreclub>) => [
  ...rows
    .filter((r) => !plan.remove.includes(r.id))
    .map((r) => ({ ...r, ...(plan.update.find((u) => u.id === r.id) ?? {}) })),
  ...plan.create,
]
const shape = (rows: any[]) => buildCards(PHOTOS, rows).map((c) => c.photos.map((p) => p.id))

/** In-memory media service: the folder's photos + answer rows. */
function fakeScope(seed: any[] = []) {
  let n = 0
  const rows: any[] = seed.map((r) => ({ ...r }))
  const media = {
    listMediaFiles: async () =>
      IDS.map((id, i) => ({ id, file_path: `https://cdn/${id}.jpg`, created_at: new Date(2026, 11, 16, 0, i) })),
    listAlbumReviewAnswers: async () => rows.map((r) => ({ ...r })),
    createAlbumReviewAnswers: async (list: any[]) => list.forEach((r) => rows.push({ id: `a${++n}`, ...r })),
    updateAlbumReviewAnswers: async (list: any[]) =>
      list.forEach((u) => Object.assign(rows.find((r) => r.id === u.id), u)),
    deleteAlbumReviewAnswers: async (ids: string[]) => {
      for (const id of ids) rows.splice(rows.findIndex((r) => r.id === id), 1)
    },
    retrieveFolder: async () => ({ id: "fold_1", name: "Weaver shoot" }),
  }
  return { rows, scope: { resolve: () => media } }
}
const LINK = { id: "arev_1", folder_id: "fold_1" }

describe("album review pre-club (#2909)", () => {
  it("clubs unanswered photos into one unanswered card, keyed by the first photo in album order", () => {
    const plan = planAlbumPreclub({ photos: PHOTOS, answers: [], groups: [["m3", "m2"], ["m5", "m6"]] })
    expect(plan.create.map((c) => [c.media_file_id, c.group_key, c.prefilled_at])).toEqual([
      ["m2", "m2", null],
      ["m3", "m2", null],
      ["m5", "m5", null],
      ["m6", "m5", null],
    ])
    expect(plan.update).toEqual([])
    expect(plan.remove).toEqual([])
    expect(plan).toMatchObject({
      groups_written: 2,
      photos_clubbed: 4,
      cards_before: 6,
      cards_after: 4,
      answered_cards: 0,
      cards_prefilled: 0,
    })
    const cards = buildCards(PHOTOS, apply([], plan))
    expect(cards.map((c) => c.photos.map((p) => p.id))).toEqual([["m1"], ["m2", "m3"], ["m4"], ["m5", "m6"]])
    expect(cards.every((c) => c.answered === false)).toBe(true)
  })

  it("photos that are not next to each other still make one card, where the first one sits", () => {
    const plan = planAlbumPreclub({ photos: PHOTOS, answers: [], groups: [["m6", "m2", "m4"]] })
    expect(plan.groups).toEqual([{ group_key: "m2", media_file_ids: ["m2", "m4", "m6"], prefilled: false }])
    expect(shape(apply([], plan))).toEqual([["m1"], ["m2", "m4", "m6"], ["m3"], ["m5"]])
    expect(plan.cards_after).toBe(4)
  })

  it("refuses the whole request when a photo is already answered, and names it", () => {
    const answers = [
      { ...blank("a1", "m1", "m1"), price_per_metre: 900 },
      { ...blank("a2", "m2", "m2"), note: "pure wool" },
      // m3 has no values of its own but sits in an answered group.
      { ...blank("a3", "m3", "m2") },
    ]
    expect(() => planAlbumPreclub({ photos: PHOTOS, answers, groups: [["m1", "m4"], ["m5", "m6"]] })).toThrow(
      /Already answered.*: m1\. Nothing was changed/
    )
    expect(() => planAlbumPreclub({ photos: PHOTOS, answers, groups: [["m3", "m4"]] })).toThrow(/: m3\./)
    // Every offender is named, not just the first.
    expect(() => planAlbumPreclub({ photos: PHOTOS, answers, groups: [["m1", "m4"], ["m3", "m5"]] })).toThrow(
      /: m1, m3\./
    )
    // A drafted product also locks the row, whatever its values say.
    const drafted = [{ ...blank("a9", "m4", "m4"), metadata: { product_id: "prod_1" } }]
    expect(() => planAlbumPreclub({ photos: PHOTOS, answers: drafted, groups: [["m4", "m5"]] })).toThrow(/: m4\./)
    // The untouched photos alone are fine.
    expect(planAlbumPreclub({ photos: PHOTOS, answers, groups: [["m4", "m5"]] }).answered_cards).toBe(2)
  })

  it("refuses a photo named in two groups, a photo from elsewhere, and leaves out a group of one", () => {
    expect(() => planAlbumPreclub({ photos: PHOTOS, answers: [], groups: [["m1", "m2"], ["m2", "m3"]] })).toThrow(
      /one group only.*: m2\./
    )
    expect(() => planAlbumPreclub({ photos: PHOTOS, answers: [], groups: [["m1", "zz"]] })).toThrow(
      /Not photos of this album: zz\./
    )
    // The same id twice in ONE group is one photo: a group of one is not a club.
    const plan = planAlbumPreclub({ photos: PHOTOS, answers: [], groups: [["m1", "m1"], ["m2", "m3"]] })
    expect(plan.groups_written).toBe(1)
    expect(plan.create.map((c) => c.media_file_id)).toEqual(["m2", "m3"])
  })

  it("re-clubbing an unanswered group moves the photo; what is left regroups, a leftover of one loses its row", () => {
    // Staff group {m1,m2,m3,m4} keyed m1.
    const answers = ["m1", "m2", "m3", "m4"].map((m, i) => blank(`a${i + 1}`, m, "m1"))
    // m1 moves to m5: m2,m3,m4 stay together under m2.
    const plan = planAlbumPreclub({ photos: PHOTOS, answers, groups: [["m1", "m5"]] })
    expect(plan.create).toMatchObject([{ media_file_id: "m5", group_key: "m1" }])
    expect(plan.update).toEqual([
      { id: "a2", group_key: "m2" },
      { id: "a3", group_key: "m2" },
      { id: "a4", group_key: "m2" },
    ])
    expect(shape(apply(answers, plan))).toEqual([["m1", "m5"], ["m2", "m3", "m4"], ["m6"]])

    // {m1,m2} keyed m1; m2 moves to m3: m1 is alone again and its row goes.
    const pair = [blank("a1", "m1", "m1"), blank("a2", "m2", "m1")]
    const next = planAlbumPreclub({ photos: PHOTOS, answers: pair, groups: [["m2", "m3"]] })
    expect(next.remove).toEqual(["a1"])
    expect(next.update).toMatchObject([{ id: "a2", group_key: "m2" }])
    const after = apply(pair, next)
    expect(after.find((r: any) => r.media_file_id === "m1")).toBeUndefined()
    expect(shape(after)).toEqual([["m1"], ["m2", "m3"], ["m4"], ["m5"], ["m6"]])

    // The same request twice writes nothing the second time.
    const again = planAlbumPreclub({ photos: PHOTOS, answers: after, groups: [["m2", "m3"]] })
    expect([again.create, again.update, again.remove]).toEqual([[], [], []])
    expect(again.cards_before).toBe(again.cards_after)
  })

  it("clear undoes every unanswered club and never an answered one", () => {
    const answers = [
      blank("a1", "m1", "m1"),
      blank("a2", "m2", "m1"),
      { ...blank("a3", "m3", "m3"), spinning: "hand_spun" },
      { ...blank("a4", "m4", "m3"), spinning: "hand_spun" },
      blank("a5", "m5", "m5"),
    ]
    const plan = planAlbumPreclub({ photos: PHOTOS, answers, groups: [], clear: true })
    expect(plan.remove.sort()).toEqual(["a1", "a2", "a5"])
    expect(plan.update).toEqual([])
    expect(plan).toMatchObject({ groups_written: 0, photos_clubbed: 0, cards_before: 4, cards_after: 5, answered_cards: 1 })
    expect(shape(apply(answers, plan))).toEqual([["m1"], ["m2"], ["m3", "m4"], ["m5"], ["m6"]])

    // Clear + groups replaces the unanswered clubs.
    const swap = planAlbumPreclub({ photos: PHOTOS, answers, groups: [["m2", "m6"]], clear: true })
    expect(shape(apply(answers, swap))).toEqual([["m1"], ["m2", "m6"], ["m3", "m4"], ["m5"]])
    expect(() => planAlbumPreclub({ photos: PHOTOS, answers, groups: [["m3", "m6"]], clear: true })).toThrow(
      /Already answered/
    )
  })

  it("preview writes nothing; a real run writes blank rows the partner can answer once or pull a photo out of", async () => {
    const { scope, rows } = fakeScope()
    const preview = await clubAlbumReviewPhotos(scope, LINK, { groups: [["m1", "m2", "m3"]], preview: true })
    expect(preview.cards_after).toBe(4)
    expect(rows).toHaveLength(0)

    await clubAlbumReviewPhotos(scope, LINK, { groups: [["m1", "m2", "m3"]] })
    expect(rows.map((r) => [r.media_file_id, r.group_key])).toEqual([["m1", "m1"], ["m2", "m1"], ["m3", "m1"]])
    expect(rows.every((r) => r.link_id === "arev_1" && r.spinning == null && r.prefilled_at === null)).toBe(true)

    // The partner's "Not the same: separate this photo" on a staff-made card
    // saves the REST with an empty form: m2 becomes its own unanswered card.
    const split = await saveAlbumReviewCard(scope, LINK, { media_file_ids: ["m1", "m3"] })
    expect(split.cards.map((c) => c.photos.map((p) => p.id))).toEqual([["m1", "m3"], ["m2"], ["m4"], ["m5"], ["m6"]])
    expect(split.answered_cards).toBe(0)

    // He answers the clubbed card once: both photos carry it.
    const done = await saveAlbumReviewCard(scope, LINK, { media_file_ids: ["m1", "m3"], spinning: "hand_spun", retail_min: 9000 })
    expect(done.answered_cards).toBe(1)
    expect(rows.filter((r) => r.retail_min === 9000).map((r) => r.media_file_id)).toEqual(["m1", "m3"])

    // Staff cannot touch it now, and nothing moves.
    const before = JSON.stringify(rows)
    await expect(clubAlbumReviewPhotos(scope, LINK, { groups: [["m3", "m4"]] })).rejects.toThrow(/: m3\./)
    expect(JSON.stringify(rows)).toBe(before)
  })
})

describe("album review prefill by staff (#2909)", () => {
  const NOW = new Date("2026-12-23T10:00:00Z")
  const fabric = (groups: any[], answers: any[] = [], clear = false) =>
    planAlbumPreclub({ photos: PHOTOS, answers, groups, clear, kind: "fabric", now: NOW })

  it("a prefilled card shows its values but is NOT answered until the partner saves", () => {
    const plan = fabric([
      { media_ids: ["m1", "m2"], answer: { fibre: " Merino  wool ", price_per_metre: "850", width: "44", width_unit: "inch" } },
      // One photo is allowed when it carries an answer.
      { media_ids: ["m4"], answer: { price_per_metre: 1200 } },
      // And a plain club alongside.
      ["m5", "m6"],
    ])
    expect(plan).toMatchObject({
      groups_written: 3,
      photos_clubbed: 4,
      cards_before: 6,
      cards_after: 4,
      answered_cards: 0,
      cards_prefilled: 2,
    })
    // Same normalizer as the partner's form.
    expect(plan.create.find((c) => c.media_file_id === "m2")).toMatchObject({
      group_key: "m1", fibre: "Merino wool", price_per_metre: 850, width: 44, width_unit: "inch",
      metres_available: null, prefilled_at: NOW,
    })
    expect(plan.create.find((c) => c.media_file_id === "m5")).toMatchObject({ prefilled_at: null, price_per_metre: null })

    const cards = buildCards(PHOTOS, apply([], plan))
    expect(cards.map((c) => [c.photos.length, c.answered, c.prefilled])).toEqual([
      [2, false, true],
      [1, false, false],
      [1, false, true],
      [2, false, false],
    ])
    expect(cards[0].answer).toMatchObject({ fibre: "Merino wool", price_per_metre: 850 })
  })

  it("validates the answer like the partner's form and refuses the other kind's fields", () => {
    expect(() => fabric([{ media_ids: ["m1", "m2"], answer: { spinning: "hand_spun" } }])).toThrow(
      /fabric album: `spinning` is not one of its questions/
    )
    expect(() => fabric([{ media_ids: ["m1", "m2"], answer: { price_per_metre: 0 } }])).toThrow(/more than 0/)
    expect(() => fabric([{ media_ids: ["m1", "m2"], answer: { width: 44 } }])).toThrow(/cm or inch/)
    expect(() =>
      planAlbumPreclub({ photos: PHOTOS, answers: [], groups: [{ media_ids: ["m1"], answer: { fibre: "wool" } }], kind: "piece" })
    ).toThrow(/piece album: `fibre`/)
    // Every field empty is no answer: one photo is then nothing to write, two are a plain club.
    const none = fabric([{ media_ids: ["m1"], answer: { fibre: " ", price_per_metre: null } }])
    expect([none.groups_written, none.create]).toEqual([0, []])
    const club = fabric([{ media_ids: ["m1", "m2"], answer: { note: "" } }])
    expect(club).toMatchObject({ groups_written: 1, cards_prefilled: 0 })
    expect(club.create.every((c) => c.prefilled_at === null)).toBe(true)
  })

  it("staff may redo their own prefill; the partner's saved answer is untouchable", () => {
    const prefilled = [
      { ...blank("a1", "m1", "m1"), price_per_metre: 850, prefilled_at: NOW },
      { ...blank("a2", "m2", "m1"), price_per_metre: 850, prefilled_at: NOW },
      // The partner saved this one after a prefill: values, prefilled_at null.
      { ...blank("a3", "m3", "m3"), price_per_metre: 700, prefilled_at: null },
    ]
    // Overwrite the prefill with a new price.
    const fix = fabric([{ media_ids: ["m1", "m2"], answer: { price_per_metre: 900 } }], prefilled)
    expect(fix.update).toMatchObject([
      { id: "a1", price_per_metre: 900, prefilled_at: NOW },
      { id: "a2", price_per_metre: 900, prefilled_at: NOW },
    ])
    expect(fix).toMatchObject({ answered_cards: 1, cards_prefilled: 1 })

    // Re-club with NO answer: written blank, the prefill is dropped.
    const reclub = fabric([["m1", "m4"]], prefilled)
    expect(reclub.update.find((u) => u.id === "a1")).toMatchObject({ group_key: "m1", price_per_metre: null, prefilled_at: null })
    // m2 is left alone in its old group and KEEPS its prefill under its own key.
    expect(reclub.update.find((u) => u.id === "a2")).toEqual({ id: "a2", group_key: "m2" })
    expect(reclub.remove).toEqual([])
    const cards = buildCards(PHOTOS, apply(prefilled, reclub))
    expect(cards.map((c) => [c.photos.map((p) => p.id).join("+"), c.answered, c.prefilled])).toEqual([
      ["m1+m4", false, false],
      ["m2", false, true],
      ["m3", true, false],
      ["m5", false, false],
      ["m6", false, false],
    ])

    // The partner's own answer refuses, with or without a new answer.
    expect(() => fabric([{ media_ids: ["m3"], answer: { price_per_metre: 1 } }], prefilled)).toThrow(/: m3\./)
    expect(() => fabric([["m3", "m4"]], prefilled)).toThrow(/: m3\./)

    // Clear drops staff prefills and clubs, never his answer.
    const cleared = fabric([], prefilled, true)
    expect(cleared.remove.sort()).toEqual(["a1", "a2"])
    expect(cleared).toMatchObject({ cards_after: 6, answered_cards: 1, cards_prefilled: 0 })
  })

  it("the partner saving a prefilled card unchanged makes it his answer; staff are then refused", async () => {
    const { scope, rows } = fakeScope()
    const link = { ...LINK, kind: "fabric" }
    const out = await clubAlbumReviewPhotos(scope, link, {
      groups: [{ media_ids: ["m1", "m2", "m3"], answer: { fibre: "Wool", price_per_metre: 850 } }],
    })
    expect(out.cards_prefilled).toBe(1)
    expect(rows.every((r) => r.prefilled_at instanceof Date && r.price_per_metre === 850)).toBe(true)

    // He pulls m3 out: the rest is saved (his now); m3 stays a staff prefill.
    const split = await saveAlbumReviewCard(scope, link, { media_file_ids: ["m1", "m2"], fibre: "Wool", price_per_metre: 850 })
    expect(split.cards.slice(0, 2).map((c) => [c.photos.length, c.answered, c.prefilled])).toEqual([
      [2, true, false],
      [1, false, true],
    ])
    expect(split).toMatchObject({ answered_cards: 1, prefilled_cards: 1 })
    expect(rows.filter((r) => r.prefilled_at === null).map((r) => r.media_file_id)).toEqual(["m1", "m2"])

    await expect(
      clubAlbumReviewPhotos(scope, link, { groups: [{ media_ids: ["m1", "m2"], answer: { price_per_metre: 1 } }] })
    ).rejects.toThrow(/: m1, m2\./)
    // m3 is still staff's to change.
    await clubAlbumReviewPhotos(scope, link, { groups: [{ media_ids: ["m3"], answer: { price_per_metre: 990 } }] })
    expect(rows.find((r) => r.media_file_id === "m3")).toMatchObject({ price_per_metre: 990, fibre: null })
  })
})

