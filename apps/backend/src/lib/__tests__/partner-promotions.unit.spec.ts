import {
  FENCE_ATTRIBUTE,
  assertPartnerRules,
  assertRuleIdsEditable,
  fencePromotionCreate,
  fencePromotionUpdate,
  hideFence,
  presentPromotion,
} from "../partner-promotions"

const CHANNEL = "sc_partner"
const OWN = new Set(["prod_mine_1", "prod_mine_2"])
const base = {
  code: "WELCOME10",
  type: "standard",
  application_method: { type: "percentage", target_type: "order", value: 10, allocation: "across" },
}

describe("a partner's coupon is fenced to their own store", () => {
  it("adds the store rule to every coupon a partner creates", () => {
    const out = fencePromotionCreate(base, CHANNEL, OWN)
    expect(out.rules).toEqual([{ attribute: FENCE_ATTRIBUTE, operator: "in", values: [CHANNEL] }])
    expect(out.code).toBe("WELCOME10")
  })

  it("keeps the rules a partner may set and still adds the fence last", () => {
    const out = fencePromotionCreate(
      { ...base, rules: [{ attribute: "shipping_address.country_code", operator: "in", values: ["in"] }] },
      CHANNEL,
      OWN
    )
    expect(out.rules).toHaveLength(2)
    expect(out.rules[1]).toEqual({ attribute: FENCE_ATTRIBUTE, operator: "in", values: [CHANNEL] })
  })

  it("refuses a partner's own sales-channel rule: they cannot point the coupon at another store", () => {
    expect(() =>
      fencePromotionCreate({ ...base, rules: [{ attribute: "sales_channel_id", operator: "in", values: ["sc_main"] }] }, CHANNEL, OWN)
    ).toThrow('A coupon rule on "sales_channel_id" is not available.')
  })

  it("refuses rule attributes that are not opened to partners", () => {
    for (const attribute of ["customer.groups.id", "region.id", "anything.else"]) {
      expect(() => fencePromotionCreate({ ...base, rules: [{ attribute, operator: "in", values: ["x"] }] }, CHANNEL, OWN)).toThrow(
        "is not available"
      )
    }
  })

  it("a coupon on chosen products may name only the partner's own", () => {
    const withTargets = (values: string[]) => ({
      ...base,
      application_method: { ...base.application_method, target_type: "items", target_rules: [{ attribute: "items.product.id", operator: "in", values }] },
    })
    expect(() => fencePromotionCreate(withTargets(["prod_mine_1"]), CHANNEL, OWN)).not.toThrow()
    expect(() => fencePromotionCreate(withTargets(["prod_mine_1", "prod_other"]), CHANNEL, OWN)).toThrow("your own products")
    expect(() =>
      fencePromotionCreate(
        { ...base, application_method: { ...base.application_method, buy_rules: [{ attribute: "items.product.categories.id", operator: "in", values: ["c"] }] } },
        CHANNEL,
        OWN
      )
    ).toThrow("is not available")
  })

  it("joins only the partner's own campaign, and refuses a store with no sales channel", () => {
    const mine = new Set(["camp_mine"])
    expect(() => fencePromotionCreate({ ...base, campaign_id: "camp_1" }, CHANNEL, OWN, mine)).toThrow("was not found")
    expect(() => fencePromotionCreate({ ...base, campaign_id: "camp_1" }, CHANNEL, OWN)).toThrow("was not found")
    expect(fencePromotionCreate({ ...base, campaign_id: "camp_mine" }, CHANNEL, OWN, mine)).toMatchObject({ campaign_id: "camp_mine" })
    expect(fencePromotionCreate({ ...base, campaign: { name: "x" } }, CHANNEL, OWN)).toMatchObject({ campaign: { name: "x" } })
    expect(() => fencePromotionCreate(base, "", OWN)).toThrow("no sales channel")
  })

  it("an edit cannot rewrite rules or join a foreign campaign; plain fields pass", () => {
    expect(fencePromotionUpdate({ code: "NEW", status: "active", application_method: { value: 15 } })).toEqual({
      code: "NEW",
      status: "active",
      application_method: { value: 15 },
    })
    expect(() => fencePromotionUpdate({ rules: [] })).toThrow("Rules section")
    expect(() => fencePromotionUpdate({ application_method: { target_rules: [] } })).toThrow("Rules section")
    expect(() => fencePromotionUpdate({ campaign_id: "camp_1" }, new Set(["camp_mine"]))).toThrow("was not found")
    expect(fencePromotionUpdate({ campaign_id: "camp_mine" }, new Set(["camp_mine"]))).toEqual({ campaign_id: "camp_mine" })
    // null takes it out of its campaign, as on the admin route.
    expect(fencePromotionUpdate({ campaign_id: null, code: "X" })).toEqual({ campaign_id: null, code: "X" })
  })

  it("the fence cannot be updated or deleted through the rule routes", () => {
    const existing = [
      { id: "r_fence", attribute: FENCE_ATTRIBUTE },
      { id: "r_country", attribute: "shipping_address.country_code" },
    ]
    expect(() => assertRuleIdsEditable(["r_country"], existing, "rules")).not.toThrow()
    expect(() => assertRuleIdsEditable(["r_fence"], existing, "rules")).toThrow("cannot be changed")
    expect(() => assertRuleIdsEditable(["r_someone_elses"], existing, "rules")).toThrow("not on this coupon")
  })

  it("an update with no attribute is judged by the stored rule, not waved through", () => {
    // assertPartnerRules skips it; assertRuleIdsEditable is what stops it.
    expect(() => assertPartnerRules([{ id: "r_fence", values: ["sc_main"] }], "rules")).not.toThrow()
    expect(() => assertRuleIdsEditable(["r_fence"], [{ id: "r_fence", attribute: FENCE_ATTRIBUTE }], "rules")).toThrow()
  })

  it("the partner never sees the fence", () => {
    const rules = [{ id: "a", attribute: FENCE_ATTRIBUTE }, { id: "b", attribute: "shipping_address.country_code" }]
    expect(hideFence(rules).map((r) => r.id)).toEqual(["b"])
    expect(presentPromotion({ id: "p", rules }).rules.map((r: any) => r.id)).toEqual(["b"])
    expect(presentPromotion({ id: "p" })).toEqual({ id: "p" })
    // A campaign that is not theirs stays out of sight; their own shows.
    const mine = new Set(["camp_mine"])
    expect(presentPromotion({ id: "p", campaign_id: "camp_1", campaign: { id: "camp_1" } }, mine)).toEqual({ id: "p", campaign_id: null, campaign: null })
    expect(presentPromotion({ id: "p", campaign: { id: "camp_mine" } }, mine).campaign).toEqual({ id: "camp_mine" })
    expect(hideFence(null)).toEqual([])
  })
})
