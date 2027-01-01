import { PostPartnerSchema } from "../validators"

describe("POST /admin/partners — maker and producer (#2732)", () => {
  it("accepts the maker switches and a producer plan", () => {
    const parsed = PostPartnerSchema.parse({
      partner: { name: "Loomcraft Fabric Studio", accepts_partner_work: true, dropship_listed: true },
      plan: { plan_id: "plan_growth", skip_payment: true },
    })
    expect(parsed.partner.accepts_partner_work).toBe(true)
    expect(parsed.partner.dropship_listed).toBe(true)
    expect(parsed.plan).toEqual({ plan_id: "plan_growth", skip_payment: true })
  })

  it("leaves the maker switches unset when not sent (null stays 'never decided')", () => {
    const parsed = PostPartnerSchema.parse({ partner: { name: "A supplier" } })
    expect(parsed.partner.accepts_partner_work).toBeUndefined()
    expect(parsed.partner.dropship_listed).toBeUndefined()
    expect(parsed.plan).toBeUndefined()
  })

  it("refuses a plan without a plan id", () => {
    expect(() => PostPartnerSchema.parse({ partner: { name: "X" }, plan: {} })).toThrow()
  })
})
