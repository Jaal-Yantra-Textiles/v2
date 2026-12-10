import {
  balancePayUrlFor,
  buildStorefrontBalancePayUrl,
  pickBalanceCollection,
} from "../balance-collection"
import { balancePageStateFor } from "../../../api/store/payment-schedules/[id]/prepare-balance/route"

describe("balance link on the shop", () => {
  const OLD = process.env.MEDUSA_STOREFRONT_URL
  beforeEach(() => {
    process.env.MEDUSA_STOREFRONT_URL = "https://cicilabel.com/"
  })
  afterAll(() => {
    process.env.MEDUSA_STOREFRONT_URL = OLD
  })

  it("builds the shop page url", () => {
    expect(buildStorefrontBalancePayUrl("https://cicilabel.com/", "sch1")).toBe(
      "https://cicilabel.com/pay/balance/sch1"
    )
  })

  it("moves an old backend link to the shop, keeps PayU links, null without a schedule", () => {
    expect(
      balancePayUrlFor({
        id: "01M89C9FT3S84DSX95DB4KCJ75",
        balance_link_ref: "https://v3.jaalyantra.com/stripe/pay/balance/01M89C9FT3S84DSX95DB4KCJ75",
      })
    ).toBe("https://cicilabel.com/pay/balance/01M89C9FT3S84DSX95DB4KCJ75")
    expect(
      balancePayUrlFor({ id: "s2", balance_link_ref: "https://u.payu.in/PAYUMN/abc" })
    ).toBe("https://u.payu.in/PAYUMN/abc")
    expect(balancePayUrlFor({ id: "s3", balance_link_ref: null })).toBe(
      "https://cicilabel.com/pay/balance/s3"
    )
    expect(balancePayUrlFor(null)).toBeNull()
  })

  it("picks the non-completed collection that matches the balance", () => {
    const cols = [
      { id: "dep", status: "completed", amount: 105 },
      { id: "other", status: "not_paid", amount: 10 },
      { id: "bal", status: "not_paid", amount: 60 },
    ]
    expect(pickBalanceCollection(cols, 60)?.id).toBe("bal")
    expect(pickBalanceCollection(cols, 99)?.id).toBe("other")
    expect(pickBalanceCollection([cols[0]], 105)).toBeNull()
    expect(pickBalanceCollection(null, 60)).toBeNull()
  })

  it("maps schedule status to the page state", () => {
    expect(balancePageStateFor("due")).toBe("pay")
    expect(balancePageStateFor("paid")).toBe("paid")
    expect(balancePageStateFor("waived")).toBe("waived")
    expect(balancePageStateFor("not_due")).toBe("not_due")
    expect(balancePageStateFor(null)).toBe("not_due")
  })
})
