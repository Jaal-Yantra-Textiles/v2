import { describe, expect, it } from "vitest"

import {
  MADE_TO_ORDER_TERMS_VERSION,
  madeToOrderTermsAccepted,
  needsMadeToOrderTerms,
} from "../made-to-order"

// #2732 — must agree with apps/backend/src/lib/made-to-order-terms.ts.
describe("made-to-order tick", () => {
  it("asks only when a line is a design or a made-to-spec choice", () => {
    expect(needsMadeToOrderTerms([{ metadata: { design_id: "des_1" } }])).toBe(true)
    expect(needsMadeToOrderTerms([{ metadata: { made_to_spec: { color_name: "Indigo" } } }])).toBe(true)
    expect(needsMadeToOrderTerms([{ metadata: {} }, { metadata: null }])).toBe(false)
    expect(needsMadeToOrderTerms(undefined)).toBe(false)
  })

  it("counts a tick only for the current wording", () => {
    expect(
      madeToOrderTermsAccepted({ made_to_order_terms: { accepted: true, version: MADE_TO_ORDER_TERMS_VERSION } })
    ).toBe(true)
    expect(madeToOrderTermsAccepted({ made_to_order_terms: { accepted: true, version: "2020-01-01" } })).toBe(false)
    expect(madeToOrderTermsAccepted(null)).toBe(false)
  })
})
