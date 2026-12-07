import {
  composeDropshipOrderMessage,
  composeDropshipReminder,
  dropshipBellText,
} from "../dropship-maker-alerts"

const facts = (over: any = {}) => ({
  greet_name: "Rahim",
  language: "english",
  seller_name: "Silau Studio",
  display_id: 350,
  items: [{ title: "Kantha Quilt — White Cotton", variant_title: "Queen", quantity: 1 }],
  ship_to: { city: "Bengaluru", postal_code: "560001" },
  link: "https://partner.jaalyantra.com/orders/ship-for-sellers/order_1",
  ...over,
})

describe("drop-ship maker alerts", () => {
  it("new order (English): what to pack, for whom, where to, and the link", () => {
    expect(composeDropshipOrderMessage(facts())).toBe(
      [
        "Hello Rahim, you have a new order to ship for Silau Studio (order #350).",
        "",
        "1 × Kantha Quilt — White Cotton (Queen)",
        "Ships to: Bengaluru 560001",
        "",
        "Please accept it and book the courier pickup: https://partner.jaalyantra.com/orders/ship-for-sellers/order_1",
      ].join("\n")
    )
  })

  it("new order (Hinglish by default)", () => {
    const m = composeDropshipOrderMessage(facts({ language: "hinglish" }))
    expect(m).toMatch(/^Namaste Rahim ji, Silau Studio ke liye/)
    expect(m).toContain("Bhejna hai: Bengaluru 560001")
    expect(m).toContain("/orders/ship-for-sellers/order_1")
  })

  it("never carries a price, the buyer's name or the street", () => {
    const m = composeDropshipOrderMessage(facts())
    expect(m).not.toMatch(/₹|\d{4,}\.\d|Lavelle|Ananya/)
  })

  it("reminder says the buyer has paid and asks for today", () => {
    const m = composeDropshipReminder(facts())
    expect(m).toContain("order #350 for Silau Studio is still waiting for you: 1 × Kantha Quilt — White Cotton (Queen).")
    expect(m).toContain("The buyer has paid.")
  })

  it("bell text, and a fallback when the seller has no name", () => {
    const s: any = { seller_name: null, display_id: 7, items: facts().items, ship_to: { city: "Pune", postal_code: null } }
    expect(dropshipBellText(s)).toEqual({
      title: "New order to ship for a seller on JYT",
      description: "Order #7 · 1 × Kantha Quilt — White Cotton (Queen) · to Pune",
    })
    expect(dropshipBellText(s, true).title).toBe("Still waiting: order #7 for a seller on JYT")
  })
})
