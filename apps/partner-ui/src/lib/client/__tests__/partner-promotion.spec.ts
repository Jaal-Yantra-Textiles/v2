import { describe, expect, it } from "vitest"

import { toPartnerPromotionPath } from "../partner-promotion"

describe("partner promotion client path", () => {
  it("sends every promotion call to the partner routes", () => {
    expect(toPartnerPromotionPath("/admin/promotions")).toBe("/partners/promotions")
    expect(toPartnerPromotionPath("/admin/promotions/promo_1")).toBe("/partners/promotions/promo_1")
    expect(toPartnerPromotionPath("/admin/promotions/promo_1/target-rules/batch")).toBe("/partners/promotions/promo_1/target-rules/batch")
    expect(toPartnerPromotionPath("/admin/promotions/rule-value-options/rules/country")).toBe("/partners/promotions/rule-value-options/rules/country")
  })
  it("touches nothing else", () => {
    expect(toPartnerPromotionPath("/admin/promotions-archive")).toBe("/admin/promotions-archive")
    expect(toPartnerPromotionPath("/admin/campaigns")).toBe("/admin/campaigns")
    expect(toPartnerPromotionPath("/partners/promotions")).toBe("/partners/promotions")
  })
})
