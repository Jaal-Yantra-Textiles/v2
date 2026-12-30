import { composeQuoteAcceptance } from "../lib/quote-acceptance-view"
import { quoteAmountDue } from "../lib/quote-amount-due"

describe("quoteAmountDue", () => {
  it("takes what is already paid off first, then the percentage of the rest", () => {
    expect(quoteAmountDue({ total: 10000, already_paid: 500, deposit_pct: 30 })).toEqual({
      total: 10000,
      already_paid: 500,
      left_to_pay: 9500,
      deposit_pct: 30,
      deposit_amount: 2850,
      balance_amount: 6650,
    })
  })

  it("a quote that names no percentage asks for 30%; one that says 0 asks for nothing", () => {
    expect(quoteAmountDue({ total: 10000, deposit_pct: null })).toMatchObject({ deposit_pct: 30, deposit_amount: 3000 })
    expect(quoteAmountDue({ total: 10000, deposit_pct: undefined }).deposit_pct).toBe(30)
    expect(quoteAmountDue({ total: 10000, deposit_pct: 0 })).toMatchObject({ deposit_amount: 0, balance_amount: 10000 })
  })

  it("paid, now and later always add up to the order", () => {
    for (const total of [1000.05, 4999.99, 10000, 123456.78]) {
      for (const already_paid of [0, 500, 512.35]) {
        for (const deposit_pct of [0, 10, 33.33, 100, null]) {
          const d = quoteAmountDue({ total, already_paid, deposit_pct })
          expect(d.already_paid + d.deposit_amount + d.balance_amount).toBeCloseTo(total, 2)
          expect(d.deposit_amount + d.balance_amount).toBeCloseTo(d.left_to_pay, 2)
        }
      }
    }
  })
})

describe("composeQuoteAcceptance with money already paid", () => {
  const quote = { currency_code: "inr", deposit_pct: 30, quoted_shipping_option_id: "so_1" }

  it("shows the order total, what came off it, and the smaller deposit", () => {
    expect(composeQuoteAcceptance({ quote, gross_total: 10000, already_paid: 500 })).toMatchObject({
      can_accept: true,
      total_due: 10000,
      already_paid: 500,
      deposit_amount: 2850,
      balance_amount: 6650,
    })
  })

  it("says 0 when nothing was paid, and never shows amounts without a total", () => {
    expect(composeQuoteAcceptance({ quote, gross_total: 10000 })).toMatchObject({ already_paid: 0, deposit_amount: 3000 })
    expect(composeQuoteAcceptance({ quote, gross_total: null, already_paid: 500 })).toMatchObject({
      already_paid: 0,
      total_due: null,
      deposit_amount: null,
      balance_amount: null,
    })
  })
})
