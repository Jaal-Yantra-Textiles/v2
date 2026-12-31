import { INSPECTION_RULE } from "../../modules/inventory_orders/lib/inspection-fee"
import { countedFee, orderFabricValue, type OrderFabric } from "../inspection-price"

const jyt = (over: Partial<OrderFabric> = {}): OrderFabric => ({
  name: "Test cloth",
  unit: "Meter",
  needed: 20,
  taken: { quantity: 0, value: 0 },
  offer: { from: "jyt", unit_price: 600, currency_code: "inr", available: 100, pack: null },
  ...over,
})
const FEE = 1000

describe("orderFabricValue", () => {
  it("JYT's fabric counts with its fee, before GST", () => {
    expect(orderFabricValue([jyt()], FEE)).toEqual({ value: 13200 })
  })
  it("JYT's fee on the fabric is left out when the rule says so", () => {
    expect(countedFee("120.5")).toBe(120.5)
    const rule = jest.replaceProperty(INSPECTION_RULE, "counts_jyt_fabric_fee", false)
    try {
      expect(orderFabricValue([jyt()], FEE)).toEqual({ value: 12000 })
      expect(countedFee("120.5")).toBe(0)
    } finally {
      rule.restore()
    }
    expect(orderFabricValue([jyt()], FEE)).toEqual({ value: 13200 })
  })
  it("what is taken counts at what it cost, and only the rest at today's price", () => {
    expect(orderFabricValue([jyt({ taken: { quantity: 15, value: 9000 } })], FEE)).toEqual({ value: 9000 + 3300 })
    expect(orderFabricValue([jyt({ taken: { quantity: 25, value: 9000 } })], FEE)).toEqual({ value: 9000 })
  })
  it("the producer's own fabric is not counted", () => {
    expect(orderFabricValue([jyt({ offer: { from: "own", unit_price: 0, currency_code: "inr", available: null, pack: null } })], FEE)).toEqual({ value: 0 })
  })
  it("an unknown price or length is said, never 0", () => {
    expect(orderFabricValue([jyt({ offer: null })], FEE)).toEqual({ unknown: "Test cloth", missing: "price" })
    expect(orderFabricValue([jyt({ needed: null })], FEE)).toEqual({ unknown: "Test cloth", missing: "metres" })
    expect(orderFabricValue([jyt({ offer: { from: "jyt", unit_price: 9, currency_code: "usd", available: 100, pack: null } })], FEE)).toEqual({
      unknown: "Test cloth",
      missing: "price",
    })
  })
})
