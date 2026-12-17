import { decideAdminPersonAction, emailCandidates } from "../ensure-partner-admin-person"

describe("decideAdminPersonAction", () => {
  const base = {
    currentPersonId: null,
    existingPersonId: null,
    existingPersonPartnerId: null,
    partnerId: "partner_a",
  }

  it("leaves an admin that already has a person alone", () => {
    expect(decideAdminPersonAction({ ...base, currentPersonId: "pers_1", existingPersonId: "pers_2" })).toBe(
      "already_set"
    )
  })

  it("creates a person when none has the email", () => {
    expect(decideAdminPersonAction(base)).toBe("create")
  })

  it("uses a person with the email that has no partner yet", () => {
    expect(decideAdminPersonAction({ ...base, existingPersonId: "pers_1" })).toBe("use_existing")
  })

  it("uses a person already on the same partner", () => {
    expect(
      decideAdminPersonAction({ ...base, existingPersonId: "pers_1", existingPersonPartnerId: "partner_a" })
    ).toBe("use_existing")
  })

  it("flags a person who belongs to another partner", () => {
    expect(
      decideAdminPersonAction({ ...base, existingPersonId: "pers_1", existingPersonPartnerId: "partner_b" })
    ).toBe("person_on_other_partner")
  })
})

describe("emailCandidates", () => {
  it("tries the email as typed, then lowercased", () => {
    expect(emailCandidates("  Rehana@Kantha.IN ")).toEqual(["Rehana@Kantha.IN", "rehana@kantha.in"])
  })
  it("returns one spelling when it is already lowercase", () => {
    expect(emailCandidates("a@b.in")).toEqual(["a@b.in"])
  })
  it("returns nothing for a blank email", () => {
    expect(emailCandidates("  ")).toEqual([])
    expect(emailCandidates(null)).toEqual([])
  })
})

import { decideIndividualPartnerPersonAction, splitPartnerName } from "../ensure-partner-admin-person"

describe("decideIndividualPartnerPersonAction", () => {
  it("makes a person for an individual partner with nobody in People", () => {
    expect(decideIndividualPartnerPersonAction({ workspaceType: "individual", linkedPersonCount: 0 })).toBe("create")
  })
  it("leaves an individual partner that already has a person", () => {
    expect(decideIndividualPartnerPersonAction({ workspaceType: "individual", linkedPersonCount: 1 })).toBe(
      "has_person"
    )
  })
  it("never makes a person for a shop or workshop", () => {
    for (const t of ["seller", "manufacturer", "designer", null]) {
      expect(decideIndividualPartnerPersonAction({ workspaceType: t, linkedPersonCount: 0 })).toBe("not_individual")
    }
  })
})

describe("splitPartnerName", () => {
  it("keeps a one-word name as the first name", () => {
    expect(splitPartnerName("Ratanlal")).toEqual({ first_name: "Ratanlal", last_name: "" })
  })
  it("puts the rest in the last name", () => {
    expect(splitPartnerName("  Ratan  Lal Behera ")).toEqual({ first_name: "Ratan", last_name: "Lal Behera" })
  })
})
