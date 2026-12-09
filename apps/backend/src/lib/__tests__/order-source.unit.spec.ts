jest.mock("../../links/partner-order", () => ({ __esModule: true, default: { entryPoint: "partner_order" } }))
jest.mock("../../modules/partner_billing/resolve-retail-partner", () => ({ resolveRetailPartnerId: jest.fn() }))

import { buildOrderSource, withReference } from "../order-source"

const now = new Date("2026-12-09T10:00:00Z")

describe("order source (#2732)", () => {
  it("our store, no tracking → jyt_store, direct, JYT-brought", () => {
    const s = buildOrderSource({ metadata: {}, partnerId: null, isWorkOrder: false, now })
    expect(s).toEqual(
      expect.objectContaining({ kind: "jyt_store", partner_id: null, via: "direct", jyt_brought: true, ref: null })
    )
  })

  it("a partner's store with a referral link → partner_store, referral_link", () => {
    const s = buildOrderSource({
      metadata: { ref: "sila", utm_source: "instagram", referrer: "https://instagram.com", landing_page: "/in/products/x" },
      partnerId: "partner_1",
      isWorkOrder: false,
      now,
    })
    expect(s.kind).toBe("partner_store")
    expect(s.partner_id).toBe("partner_1")
    expect(s.via).toBe("referral_link")
    expect(s.utm.source).toBe("instagram")
    expect(s.landing_page).toBe("/in/products/x")
    expect(s.jyt_brought).toBe(true)
  })

  it("campaign beats referrer; an ad click counts as a campaign", () => {
    expect(buildOrderSource({ metadata: { utm_campaign: "diwali", referrer: "x" }, partnerId: null, isWorkOrder: false, now }).via).toBe("campaign")
    const g = buildOrderSource({ metadata: { gclid: "abc" }, partnerId: null, isWorkOrder: false, now })
    expect(g.via).toBe("campaign")
    expect(g.ad_click).toBe("google")
    expect(buildOrderSource({ metadata: { referrer: "https://google.com" }, partnerId: null, isWorkOrder: false, now }).via).toBe("referrer")
  })

  it("a work order is not a JYT-brought sale", () => {
    const s = buildOrderSource({ metadata: {}, partnerId: null, isWorkOrder: true, now })
    expect(s.kind).toBe("work_order")
    expect(s.jyt_brought).toBe(false)
  })

  it("ignores junk values; a staff reference wins over everything", () => {
    const base = buildOrderSource({ metadata: { ref: 42, utm_source: "  " }, partnerId: null, isWorkOrder: false, now })
    expect(base.ref).toBeNull()
    expect(base.utm.source).toBeNull()
    const withRef = withReference({ ...base, ref: "sila" }, { name: " Rune ", note: "met in Melbourne", recorded_by: "user_1" }, now)
    expect(withRef.via).toBe("reference")
    expect(withRef.reference).toEqual({ name: "Rune", note: "met in Melbourne", recorded_by: "user_1", recorded_at: now.toISOString() })
  })
})
