import { describe, expect, it, vi } from "vitest"

import en from "../../../i18n/translations/en.json"

vi.mock("../../../lib/client", () => ({ sdk: { client: { fetch: vi.fn() } } }))
vi.mock("../../../lib/client/instance", () => ({ useInstanceState: () => ({ status: "connected" }) }))
vi.mock("../../../lib/query-client", () => ({ queryClient: { invalidateQueries: vi.fn(), setQueryData: vi.fn() } }))

import { makerShippingNotice } from "../../orders/order-detail/components/order-maker-shipping-section"
import { shipmentHeading } from "../../orders/ship-for-seller-detail/ship-for-seller-detail"
import { agreementLabel } from "../../products/product-detail/components/product-maker-item-section"
import { readTopUpAmount } from "./jyt-balance"

const LIMITS = { min: 100, max: 100000 }

describe("#3062 JYT balance: the amount typed", () => {
  it("takes an amount inside the limits, to the paisa", () => {
    expect(readTopUpAmount("500", LIMITS)).toEqual({ amount: 500 })
    expect(readTopUpAmount("250.456", LIMITS)).toEqual({ amount: 250.46 })
  })
  it("says why an amount cannot be paid", () => {
    expect(readTopUpAmount("", LIMITS)).toEqual({ error: "empty" })
    expect(readTopUpAmount("abc", LIMITS)).toEqual({ error: "empty" })
    expect(readTopUpAmount("-5", LIMITS)).toEqual({ error: "empty" })
    expect(readTopUpAmount("99", LIMITS)).toEqual({ error: "min" })
    expect(readTopUpAmount("100001", LIMITS)).toEqual({ error: "max" })
  })
  it("every string the page asks for is in en.json", () => {
    const page = (en as any).partner.jytBalance
    for (const key of ["heading", "available", "held", "included"]) expect(typeof page[key]).toBe("string")
    expect(Object.keys(page.toast).sort()).toEqual(["added", "failed", "pending"])
    expect((en as any).partner.settingsSidebar.jytBalance).toBe("JYT balance")
  })
})

describe("#3062 an order a JYT maker ships: what the seller is told to do", () => {
  const base = {
    ships_from_maker: true as const,
    state: "sent" as const,
    last_error: null,
    mixed: false,
    waiting_for_balance: false,
    balance_needed: 0,
    pay_the_maker: false,
    orders: [],
    fulfilment_error: null,
  }
  it("short balance: how much, with a way to add money", () => {
    const n = makerShippingNotice({ ...base, waiting_for_balance: true, balance_needed: 150 })
    expect(n?.addMoney).toBe(true)
    expect(n?.text).toContain("150")
  })
  it("the seller pays the maker: says so, until the maker has booked", () => {
    expect(makerShippingNotice({ ...base, pay_the_maker: true })?.text).toMatch(/Pay the maker/)
    expect(makerShippingNotice(base)).toBeNull()
  })
  it("not sent yet and refused read differently", () => {
    expect(makerShippingNotice({ ...base, state: "pending" })?.tone).toBe("orange")
    const refused = makerShippingNotice({ ...base, state: "refused", last_error: "Rug is paused" })
    expect(refused?.tone).toBe("red")
    expect(refused?.text).toContain("Rug is paused")
  })
  it("a short balance is said before 'pay the maker'", () => {
    expect(makerShippingNotice({ ...base, waiting_for_balance: true, balance_needed: 90, pay_the_maker: true })?.addMoney).toBe(true)
  })
})

describe("#3062 small labels", () => {
  it("an agreement says the price and who pays the maker", () => {
    const a = { id: "lmi_1", title: "Kantha quilt", maker_partner_id: "m", unit_price: 1500 }
    expect(agreementLabel({ ...a, paid_by: "partner" })).toMatch(/Kantha quilt · ₹1,500\.00 a piece · you pay the maker/)
    expect(agreementLabel({ ...a, paid_by: "jyt" })).toMatch(/JYT pays the maker/)
  })
  it("the maker sees the seller's order number when JYT has none", () => {
    expect(shipmentHeading({ display_id: 12, display_ref: null })).toBe("Order #12")
    expect(shipmentHeading({ display_id: null, display_ref: "#42" })).toBe("Order #42")
    expect(shipmentHeading({ display_id: null, display_ref: null })).toBe("Order")
  })
})
