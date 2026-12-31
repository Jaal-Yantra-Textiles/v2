import {
  normaliseCurrency,
  payoutCurrency,
  resolveSubmissionCurrency,
} from "../submission-currency"

describe("resolveSubmissionCurrency", () => {
  it("prefers what the caller explicitly asked for", () => {
    // An admin recording a payout already made in USD is stating a fact; the
    // partner default must not silently override it.
    expect(
      resolveSubmissionCurrency({ explicit: "usd", partnerCurrency: "inr" })
    ).toBe("usd")
  })

  it("falls back to the partner's own currency", () => {
    expect(resolveSubmissionCurrency({ partnerCurrency: "USD" })).toBe("usd")
  })

  it("falls back to inr when the partner's currency is null", () => {
    // devnathloom's `currency_code` really is NULL on prod.
    expect(resolveSubmissionCurrency({ partnerCurrency: null })).toBe("inr")
  })

  it("ignores blank and whitespace-only values rather than adopting them", () => {
    expect(
      resolveSubmissionCurrency({ explicit: "   ", partnerCurrency: "eur" })
    ).toBe("eur")
  })

  it("normalises case", () => {
    expect(normaliseCurrency("  INR ")).toBe("inr")
  })
})

describe("payoutCurrency", () => {
  const job = (id: string, currency: string | null) => ({ label: `job ${id}`, currency })

  it("is the currency of the work it pays for", () => {
    expect(payoutCurrency({ sources: [job("r1", "AUD"), job("r2", "aud ")] })).toBe("aud")
  })

  it("🔴 the work decides, not the partner's own currency", () => {
    expect(payoutCurrency({ partnerCurrency: "inr", sources: [job("r1", "aud")] })).toBe("aud")
    expect(payoutCurrency({ partnerCurrency: "aud", sources: [job("r1", "inr")] })).toBe("inr")
  })

  it("🔴 refuses to mix currencies, naming the jobs on each side", () => {
    const mix = () => payoutCurrency({ sources: [job("r1", "aud"), job("r2", "inr"), job("r3", "inr")] })
    expect(mix).toThrow(/one currency.*AUD \(job r1\) and INR \(job r2, job r3\).*separate payout/)
    // Asking for one of the two does not make the other one fit.
    expect(() => payoutCurrency({ explicit: "inr", sources: [job("r1", "aud"), job("r2", "inr")] })).toThrow(/one currency/)
  })

  it("🔴 refuses a stated currency the work is not in, and never converts", () => {
    expect(() => payoutCurrency({ explicit: "inr", sources: [job("r1", "aud")] })).toThrow(
      /asked for in INR.*AUD \(job r1\).*never converted/
    )
  })

  it("a line that states nothing is in the payout's stated currency, then the partner's, then INR", () => {
    const task = { label: "task t1", currency: null }
    expect(payoutCurrency({ explicit: "AUD", partnerCurrency: "eur", sources: [task] })).toBe("aud")
    expect(payoutCurrency({ partnerCurrency: "eur", sources: [task] })).toBe("eur")
    expect(payoutCurrency({ sources: [task] })).toBe("inr")
  })

  it("🔴 an unstated line does not silently join a payout in another currency", () => {
    expect(() => payoutCurrency({ sources: [job("r1", "aud"), { label: "task t1", currency: null }] })).toThrow(/one currency/)
  })

  it("nothing to read a currency from: the old fallbacks", () => {
    expect(payoutCurrency({ explicit: "usd", sources: [] })).toBe("usd")
    expect(payoutCurrency({ sources: [] })).toBe("inr")
  })
})
