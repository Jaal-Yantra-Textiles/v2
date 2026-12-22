import { codesBeingApplied, couponAllowedInStore, partnerOwningEveryStore } from "../platform-coupon-gate"

const optedOut = { partnerId: "p_store", acceptsPlatformCoupons: false }
const optedIn = { partnerId: "p_store", acceptsPlatformCoupons: true }

describe("whose coupon works in whose store", () => {
  it("JYT's coupon works on JYT's own stores", () => {
    expect(couponAllowedInStore([], null)).toBe(true)
  })
  it("JYT's coupon does NOT work in a partner's store by default", () => {
    expect(couponAllowedInStore([], optedOut)).toBe(false)
  })
  it("JYT's coupon works in a partner's store once the partner switched it on", () => {
    expect(couponAllowedInStore([], optedIn)).toBe(true)
  })
  it("a partner's own coupon works in their store whatever the switch says", () => {
    expect(couponAllowedInStore(["p_store"], optedOut)).toBe(true)
  })
  it("another partner's coupon never works here, even with the switch on", () => {
    expect(couponAllowedInStore(["p_other"], optedIn)).toBe(false)
  })
  it("a switch that is not exactly true is off", () => {
    expect(couponAllowedInStore([], { partnerId: "p", acceptsPlatformCoupons: undefined as any })).toBe(false)
  })
})

describe("which codes a request is applying", () => {
  it("reads added codes, trimmed and once each", () => {
    expect(codesBeingApplied({ promo_codes: [" A ", "A", "B", "", 3], action: "add" })).toEqual(["A", "B"])
  })
  it("treats a missing action as add, and replace as applying", () => {
    expect(codesBeingApplied({ promo_codes: ["A"] })).toEqual(["A"])
    expect(codesBeingApplied({ promo_codes: ["A"], action: "replace" })).toEqual(["A"])
  })
  it("never blocks removing a code", () => {
    expect(codesBeingApplied({ promo_codes: ["A"], action: "remove" })).toEqual([])
  })
  it("has nothing to check when no codes are sent", () => {
    expect(codesBeingApplied(undefined)).toEqual([])
    expect(codesBeingApplied({})).toEqual([])
  })
})

describe("whose store a sales channel is", () => {
  it("is the partner's when their store is the only one on it", () => {
    expect(partnerOwningEveryStore(["s1"], [{ store_id: "s1", partner_id: "p1" }])).toBe("p1")
  })
  it("is JYT's when no store sells through it", () => {
    expect(partnerOwningEveryStore([], [])).toBeNull()
  })
  it("is JYT's when any store on it has no partner (our own shop is never switched off)", () => {
    expect(partnerOwningEveryStore(["ours", "s1"], [{ store_id: "s1", partner_id: "p1" }])).toBeNull()
  })
  it("is JYT's when two partners share it", () => {
    expect(
      partnerOwningEveryStore(["s1", "s2"], [{ store_id: "s1", partner_id: "p1" }, { store_id: "s2", partner_id: "p2" }])
    ).toBeNull()
  })
  it("is the partner's when all its stores are theirs", () => {
    expect(
      partnerOwningEveryStore(["s1", "s2"], [{ store_id: "s1", partner_id: "p1" }, { store_id: "s2", partner_id: "p1" }])
    ).toBe("p1")
  })
})
