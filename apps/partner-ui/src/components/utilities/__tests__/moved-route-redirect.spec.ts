import { describe, expect, it } from "vitest"

import { movedPath } from "../moved-route-redirect"

// #2944 — old menu paths keep working after the pages moved into Settings.
const PS_FROM = "/payment-submissions"
const PS_TO = "/settings/payment-submissions"

describe("movedPath", () => {
  it("moves the bare path", () => {
    expect(movedPath("/payment-submissions", PS_FROM, PS_TO)).toBe(PS_TO)
  })

  it("keeps the rest of the path", () => {
    expect(movedPath("/payment-submissions/ps_123", PS_FROM, PS_TO)).toBe(
      "/settings/payment-submissions/ps_123"
    )
    expect(
      movedPath("/inquiries/dinq_1", "/inquiries", "/settings/capabilities/inquiries")
    ).toBe("/settings/capabilities/inquiries/dinq_1")
  })

  it("does not treat a longer sibling path as the moved one", () => {
    expect(movedPath("/payment-submissions-old", PS_FROM, PS_TO)).toBe(PS_TO)
  })

  it("drops a trailing slash", () => {
    expect(movedPath("/payment-submissions/", PS_FROM, PS_TO)).toBe(PS_TO)
  })
})
