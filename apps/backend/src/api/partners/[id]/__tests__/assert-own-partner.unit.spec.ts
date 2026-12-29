import { assertOwnPartnerId, isPageName } from "../assert-own-partner"

describe("assertOwnPartnerId", () => {
  it("passes when :id is the caller's own partner", () => {
    expect(() => assertOwnPartnerId("partner_1", "partner_1")).not.toThrow()
  })

  it("NOT_FOUND for another partner's id", () => {
    try {
      assertOwnPartnerId("partner_1", "partner_2")
      throw new Error("should have thrown")
    } catch (e: any) {
      expect(e.type).toBe("not_found")
    }
  })

  it("NOT_FOUND when the caller has no partner", () => {
    expect(() => assertOwnPartnerId(null, "partner_1")).toThrow(/Partner not found/)
    expect(() => assertOwnPartnerId(undefined, "partner_1")).toThrow(/Partner not found/)
    expect(() => assertOwnPartnerId("partner_1", "")).toThrow(/Partner not found/)
  })

  it("a page this server does not have is not called a missing partner", () => {
    for (const page of ["email-templates", "providers", "some-future-page"]) {
      expect(() => assertOwnPartnerId("partner_1", page)).toThrow(`This server has no partner page "${page}".`)
    }
    // Real ids, and anything that isn't a page name, keep the plain answer.
    for (const id of ["01K5ABCDEFGHJKMNPQRSTVWXYZ", "partner_01K5ABCDEFGH", "partner_2", "email-templates<b>", "Email", ""]) {
      expect(isPageName(id)).toBe(false)
      expect(() => assertOwnPartnerId("partner_1", id)).toThrow("Partner not found")
    }
  })
})
