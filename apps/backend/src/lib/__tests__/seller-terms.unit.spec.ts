import {
  SELLER_TERMS_VERSION,
  SUPPLY_TERMS_VERSION,
  termsStatus,
  termsStatusFor,
  withTermsAccepted,
  withTermsAcceptedFor,
} from "../seller-terms"

const acceptance = (version: string, at = "2026-12-08T10:00:00.000Z") => ({
  version,
  url: "https://www.jaalyantra.com/seller-terms",
  accepted_at: at,
  ip: null,
  user_agent: null,
})

describe("existing partners accept the current seller terms", () => {
  it("a partner who never accepted owes an acceptance", () => {
    expect(termsStatus(null)).toMatchObject({ accepted_version: null, needs_acceptance: true })
    expect(termsStatus({ other: 1 }).needs_acceptance).toBe(true)
  })

  it("an older version owes the new one; the current version owes nothing", () => {
    expect(termsStatus({ terms_acceptance: acceptance("2026-01-01") }).needs_acceptance).toBe(true)
    expect(termsStatus({ terms_acceptance: acceptance(SELLER_TERMS_VERSION) })).toMatchObject({
      accepted_version: SELLER_TERMS_VERSION,
      accepted_at: "2026-12-08T10:00:00.000Z",
      needs_acceptance: false,
    })
  })

  it("accepting keeps the rest of the metadata and moves the old acceptance into history", () => {
    const old = acceptance("2026-01-01", "2026-01-02T00:00:00.000Z")
    const next = withTermsAccepted({ keep: "me", terms_acceptance: old }, acceptance(SELLER_TERMS_VERSION))
    expect(next.keep).toBe("me")
    expect((next.terms_acceptance as any).version).toBe(SELLER_TERMS_VERSION)
    expect(next.terms_acceptance_history).toEqual([old])
    expect(termsStatus(next).needs_acceptance).toBe(false)
  })

  it("a first acceptance writes no empty history", () => {
    const next = withTermsAccepted({}, acceptance(SELLER_TERMS_VERSION))
    expect(next).not.toHaveProperty("terms_acceptance_history")
  })
})

describe("supply terms: making and supplying for JYT (#2732)", () => {
  it("is asked only of partners JYT sends work to", () => {
    expect(termsStatusFor("supply", null, false).needs_acceptance).toBe(false)
    expect(termsStatusFor("supply", null, true)).toMatchObject({
      kind: "supply",
      current_version: SUPPLY_TERMS_VERSION,
      url: "https://www.jaalyantra.com/supply-terms",
      needs_acceptance: true,
    })
  })

  it("accepting one document never counts as accepting the other", () => {
    const sellerOnly = withTermsAccepted({}, acceptance(SELLER_TERMS_VERSION))
    expect(termsStatus(sellerOnly).needs_acceptance).toBe(false)
    expect(termsStatusFor("supply", sellerOnly, true).needs_acceptance).toBe(true)

    const both = withTermsAcceptedFor("supply", sellerOnly, acceptance(SUPPLY_TERMS_VERSION))
    expect(termsStatusFor("supply", both, true).needs_acceptance).toBe(false)
    expect((both.supply_terms_acceptance as any).url).toBe("https://www.jaalyantra.com/supply-terms")
    expect(both.terms_acceptance).toEqual(sellerOnly.terms_acceptance) // seller record untouched
    expect(termsStatus(both).needs_acceptance).toBe(false)
  })

  it("re-accepting keeps the old supply acceptance in its own history", () => {
    const old = acceptance("2026-01-01")
    const next = withTermsAcceptedFor("supply", { supply_terms_acceptance: old }, acceptance(SUPPLY_TERMS_VERSION))
    expect(next.supply_terms_acceptance_history).toEqual([{ ...old }])
    expect(next).not.toHaveProperty("terms_acceptance_history")
  })
})
