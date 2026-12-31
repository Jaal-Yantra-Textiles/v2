import { buildCards } from "../album-review"
import {
  fabricOfAnswer,
  pickPartnerStoreTarget,
  pickPieceAnalysis,
  planAlbumDrafts,
  priceFromMismatch,
} from "../album-review-products"

const card = (key: string, n: number, answer: any, extra: any = {}) => ({
  key,
  photos: Array.from({ length: n }, (_, i) => ({ id: `${key}${i}`, url: `https://cdn/x/${key}${i}.jpg` })),
  answered: !!answer,
  answer,
  ...extra,
})

describe("planAlbumDrafts (#2909)", () => {
  const cards = [
    card("a", 2, { spinning: "hand_spun", wholesale_min: 4000, wholesale_max: 5500, retail_min: 9000, retail_max: 12000, note: "Kani border" }),
    card("b", 1, null),
    card("c", 1, { spinning: "mill_spun", retail_min: 2500, retail_max: null }, { product_id: "prod_old" }),
  ]

  it("one draft per answered piece; unanswered and already-drafted are skipped", () => {
    const plan = planAlbumDrafts("Kashmir shoot", cards, { price_from: "none", partner_name: "Example Pashmina" })
    expect(plan.map((p) => [p.piece, p.skipped ?? "make"])).toEqual([
      [1, "make"],
      [2, "not_answered"],
      [3, "already_drafted"],
    ])
    const first = plan[0]
    expect(first.title).toBe("Kashmir shoot · Piece 1")
    expect(first.images).toHaveLength(2)
    expect(first.price_inr).toBeNull()
    expect(first.description).toContain("Spinning: Hand-spun.")
    expect(first.description).toContain("₹4,000–₹5,500")
    expect(first.description).toContain("Kani border")
    expect(first.description).toContain("Example Pashmina")
    expect(plan[2].product_id).toBe("prod_old")
  })

  it("price comes only from the figure asked for, and pieces can be picked", () => {
    const plan = planAlbumDrafts("X", cards, { price_from: "retail_max", card_keys: ["a"], title_prefix: "Pashmina shawl" })
    expect(plan).toHaveLength(1)
    expect(plan[0].price_inr).toBe(12000)
    expect(plan[0].title).toBe("Pashmina shawl · Piece 1")
  })

  it("a piece's photo analysis gives the title and opening description; handles stay unique", () => {
    const analysed = [
      card("a", 1, { spinning: "hand_spun" }, { analysis: { id: "txan_1", title: "Rose Pink Pashmina Stole", description: "Fine twill weave with a kani border.", confidence: 0.8 } }),
      card("b", 1, { spinning: "mill_spun" }, { analysis: { id: "txan_2", title: "Rose Pink Pashmina Stole", description: null, confidence: 0.7 } }),
      card("c", 1, { spinning: "not_sure" }),
    ]
    const plan = planAlbumDrafts("Kashmir shoot", analysed, { price_from: "none", link_ref: "XK99JY" })
    expect(plan.map((p) => p.title)).toEqual(["Rose Pink Pashmina Stole", "Rose Pink Pashmina Stole", "Kashmir shoot · Piece 3"])
    expect(new Set(plan.map((p) => p.handle)).size).toBe(3)
    expect(plan[0].handle).toBe("rose-pink-pashmina-stole-xk99jy-1")
    expect(plan[0].description.startsWith("Fine twill weave with a kani border.\nSpinning: Hand-spun.")).toBe(true)
    expect(plan[0].textile_analysis_id).toBe("txan_1")
    expect(plan[2].textile_analysis_id).toBeNull()

    const off = planAlbumDrafts("Kashmir shoot", analysed, { price_from: "none", use_analysis: false })
    expect(off[0].title).toBe("Kashmir shoot · Piece 1")
    expect(off[0].description).not.toContain("twill")
  })

  it("picks the most confident analysis that says something", () => {
    expect(pickPieceAnalysis([])).toBeNull()
    expect(pickPieceAnalysis([{ id: "x", title: null, description: null, confidence: 0.99 }])).toBeNull()
    expect(
      pickPieceAnalysis([
        { id: "low", title: "A", description: null, confidence: 0.4 },
        { id: "high", title: "B", description: null, confidence: 0.9 },
        { id: "blank", title: null, description: null, confidence: 1 },
      ])?.id
    ).toBe("high")
  })
})

describe("planAlbumDrafts for a fabric link", () => {
  const cards = [
    card("a", 2, { fibre: "Cotton", width: 44, width_unit: "inch", metres_available: 12.5, price_per_metre: 450, min_length_m: 2, note: "woven border" }),
    card("b", 1, null),
    card("c", 1, { metres_available: 6 }),
  ]

  it("a fabric draft carries fibre, width, metres and the per-metre price, in words and typed", () => {
    const plan = planAlbumDrafts("Weaver fabrics", cards, { price_from: "none", kind: "fabric", partner_name: "Devnath Handloom" })
    const first = plan[0]
    expect(first.title).toBe("Weaver fabrics · Fabric 1")
    expect(first.kind).toBe("fabric")
    expect(first.price_unit).toBe("metre")
    expect(first.price_inr).toBeNull() // never a price unless asked for
    expect(first.fabric).toEqual({
      fibre: "Cotton",
      width: 44,
      width_unit: "inch",
      metres_available: 12.5,
      price_per_metre_inr: 450,
      min_length_m: 2,
    })
    expect(first.description.split("\n")).toEqual([
      "Made of: Cotton.",
      "Width: 44 inch.",
      "Available: 12.5 m.",
      "Partner's price: ₹450 per metre.",
      "Smallest length sold: 2 m.",
      "Partner's note: woven border",
      "Details from Devnath Handloom.",
    ])
    expect(first.description).not.toContain("per piece")
    expect(plan[1].skipped).toBe("not_answered")
  })

  it("what the partner left empty is null in the draft and absent from the words, never 0", () => {
    const plan = planAlbumDrafts("Weaver fabrics", cards, { price_from: "price_per_metre", kind: "fabric" })
    const third = plan[2]
    expect(third.fabric).toEqual({
      fibre: null,
      width: null,
      width_unit: null,
      metres_available: 6,
      price_per_metre_inr: null,
      min_length_m: null,
    })
    expect(third.description).toBe("Available: 6 m.")
    expect(third.price_inr).toBeNull() // asked for the per-metre price, he gave none: no price, not ₹0
    expect(fabricOfAnswer({})).toEqual({
      fibre: null, width: null, width_unit: null, metres_available: null, price_per_metre_inr: null, min_length_m: null,
    })
  })

  it("the price is the per-metre figure only when asked for", () => {
    expect(planAlbumDrafts("X", cards, { price_from: "price_per_metre", kind: "fabric" })[0].price_inr).toBe(450)
    expect(planAlbumDrafts("X", cards, { price_from: "none", kind: "fabric" })[0].price_inr).toBeNull()
    // A per-piece figure on a fabric link gives no price even if a stray value sat on the answer.
    const stray = [card("a", 1, { price_per_metre: 450, retail_max: 9999 })]
    expect(planAlbumDrafts("X", stray, { price_from: "retail_max", kind: "fabric" })[0].price_inr).toBeNull()
  })

  it("a price figure the link never asked for is named as a mismatch", () => {
    expect(priceFromMismatch("fabric", "none")).toBeNull()
    expect(priceFromMismatch("fabric", "price_per_metre")).toBeNull()
    expect(priceFromMismatch("fabric", "retail_max")).toContain("fabric link")
    expect(priceFromMismatch("piece", "retail_max")).toBeNull()
    expect(priceFromMismatch("piece", "price_per_metre")).toContain("piece link")
  })

  it("a piece link's plan is unchanged: no fabric keys", () => {
    const plan = planAlbumDrafts("Kashmir shoot", [card("a", 1, { spinning: "hand_spun" })], { price_from: "none" })
    expect(plan[0]).not.toHaveProperty("fabric")
    expect(plan[0]).not.toHaveProperty("kind")
    expect(plan[0].title).toBe("Kashmir shoot · Piece 1")
  })
})

describe("pickPartnerStoreTarget", () => {
  const store = (id: string, sc: string | null) => ({ id, name: `Shop ${id}`, default_sales_channel_id: sc })

  it("picks the partner's one store with a sales channel", () => {
    expect(pickPartnerStoreTarget({ id: "p1", name: "HR", stores: [store("s0", null), store("s1", "sc_1")] })).toEqual({
      partner_id: "p1",
      store_id: "s1",
      store_name: "Shop s1",
      sales_channel_id: "sc_1",
    })
  })

  it("refuses no partner, no store, an inactive partner, and several channels", () => {
    expect(() => pickPartnerStoreTarget(null)).toThrow("no partner")
    expect(() => pickPartnerStoreTarget({ id: "p1", name: "HR", stores: [] })).toThrow("no store with a sales channel")
    expect(() => pickPartnerStoreTarget({ id: "p1", name: "HR", stores: [store("s0", null)] })).toThrow("no store with a sales channel")
    expect(() => pickPartnerStoreTarget({ id: "p1", name: "HR", status: "inactive", stores: [store("s1", "sc_1")] })).toThrow("inactive")
    expect(() => pickPartnerStoreTarget({ id: "p1", name: "HR", stores: [store("s1", "sc_1"), store("s2", "sc_2")] })).toThrow("different sales channels")
  })

  it("a card staff prefilled is not drafted until the partner saves it", () => {
    const photos = ["p1", "p2"].map((id) => ({ id, url: `https://cdn/${id}.jpg`, name: null, created_at: null }))
    const row = (id: string, prefilled_at: Date | null) => ({
      media_file_id: id, group_key: id, fibre: "Wool", price_per_metre: 850, prefilled_at,
    })
    const waiting = buildCards(photos, [row("p1", new Date()), row("p2", null)])
    expect(waiting.map((c) => [c.answered, c.prefilled])).toEqual([[false, true], [true, false]])
    const plan = planAlbumDrafts("Weaver shoot", waiting, { price_from: "price_per_metre", kind: "fabric" } as any)
    expect(plan.map((p) => p.skipped ?? "make")).toEqual(["not_answered", "make"])
    // Once he saves (prefilled_at cleared) it drafts like any answer.
    const saved = buildCards(photos, [row("p1", null), row("p2", null)])
    expect(planAlbumDrafts("Weaver shoot", saved, { price_from: "price_per_metre", kind: "fabric" } as any).map((p) => p.skipped ?? "make")).toEqual(["make", "make"])
  })
})
