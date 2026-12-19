import { planAlbumDrafts } from "../album-review-products"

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
})
