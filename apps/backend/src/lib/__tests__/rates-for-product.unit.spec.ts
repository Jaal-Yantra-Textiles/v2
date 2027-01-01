import { pickRatesForProduct, sameProduct } from "../rates-for-product"

const types = new Map<string, string | null>([["s_shirt", "Shirt"], ["s_jacket", "jacket"], ["s_pants", "Pants"], ["s_blank", null]])
const rate = (price: number, sample_id: string | null, over = {}) => ({ partner_id: "p1", technique: "stitching", status: "confirmed", price, sample_id, ...over })
const card = [rate(560, "s_shirt"), rate(3900, "s_jacket"), rate(640, "s_pants")]
const prices = (rates: any[], asked: string) => pickRatesForProduct(rates, asked, types).map((r) => r.price)

describe("a maker's rate for the product asked about", () => {
  it("is the one on a sample of that product, and no other", () => {
    expect(prices(card, "shirt")).toEqual([560])
    expect(prices(card, "Jackets")).toEqual([3900])
    expect(prices(card, "pant")).toEqual([640])
    expect(prices(card, "dress")).toEqual([])
  })

  it("is a general rate only where there is none for the product: per maker, and per work", () => {
    const general = [rate(500, null), rate(510, "s_blank"), rate(520, "s_deleted")]
    expect(prices([...card, ...general], "shirt")).toEqual([560])
    expect(prices([...card, ...general], "dress")).toEqual([500, 510, 520])
    expect(prices([...card, rate(550, null, { partner_id: "p2" }), rate(90, null, { technique: "embroidery" })], "shirt")).toEqual([560, 550, 90])
  })

  it("a figure we only derived does not push the maker's general price aside", () => {
    expect(prices([rate(1, "s_shirt", { status: "proposed" }), rate(500, null)], "shirt")).toEqual([1, 500])
  })

  it("our own shirt price does not push the maker's general price aside", () => {
    const ours = [rate(900, "s_shirt", { kind: "sell" }), rate(700, "s_shirt", { kind: "maker_cost" })]
    expect(prices([...ours, rate(500, null)], "shirt")).toEqual([900, 700, 500])
    expect(prices([...ours, rate(800, null, { kind: "sell" })], "shirt")).toEqual([900, 700])
  })

  it("reads one and many as the same product, and a t-shirt as another", () => {
    for (const [a, b] of [["Shirts", "shirt"], ["Dresses", "dress"], ["Dress", "dress"], ["Hand bag", "hand_bags"], ["sarees", "Saree"]]) expect([a, sameProduct(a, b)]).toEqual([a, true])
    for (const [a, b] of [["t-shirt", "shirt"], ["", ""], [null, null], ["jacket", "shirt"]]) expect([a, sameProduct(a, b)]).toEqual([a, false])
  })
})
