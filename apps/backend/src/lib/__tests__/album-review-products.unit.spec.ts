import { pickPieceAnalysis, planAlbumDrafts } from "../album-review-products"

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
    const plan = planAlbumDrafts("Kashmir shoot", cards, { price_from: "none", partner_name: "Unique Pashmina" })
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
    expect(first.description).toContain("Unique Pashmina")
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
