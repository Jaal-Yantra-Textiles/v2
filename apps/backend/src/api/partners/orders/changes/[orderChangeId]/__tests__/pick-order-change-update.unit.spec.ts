import { pickOrderChangeUpdate } from "../pick-order-change-update"

describe("pickOrderChangeUpdate", () => {
  it("keeps carry_over_promotions (what partner-ui sends)", () => {
    expect(pickOrderChangeUpdate({ carry_over_promotions: true })).toEqual({ carry_over_promotions: true })
    expect(pickOrderChangeUpdate({ carry_over_promotions: false })).toEqual({ carry_over_promotions: false })
  })

  it("drops every other field, including ones that would move the change", () => {
    expect(
      pickOrderChangeUpdate({
        carry_over_promotions: true,
        order_id: "order_someone_else",
        status: "confirmed",
        confirmed_by: "x",
      })
    ).toEqual({ carry_over_promotions: true })
  })

  it("ignores non-boolean values and empty bodies", () => {
    expect(pickOrderChangeUpdate({ carry_over_promotions: "true" })).toEqual({})
    expect(pickOrderChangeUpdate(undefined)).toEqual({})
    expect(pickOrderChangeUpdate(null)).toEqual({})
  })
})
