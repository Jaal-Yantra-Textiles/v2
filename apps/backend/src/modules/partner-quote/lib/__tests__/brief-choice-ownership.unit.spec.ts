import { briefChoiceOwnershipError } from "../brief-choice-ownership"

const rateOwner = new Map([
  ["pcrate_devdaru", "partner_devdaru"],
  ["pcrate_bodhi", "partner_bodhi"],
])
const sampleOwner = new Map([["pcap_devdaru", "partner_devdaru"]])

describe("briefChoiceOwnershipError (#2608)", () => {
  it("accepts a rate and samples that belong to the choice's partner", () => {
    expect(
      briefChoiceOwnershipError(
        [{ partner_id: "partner_devdaru", rate_id: "pcrate_devdaru", sample_ids: ["pcap_devdaru"] }],
        rateOwner,
        sampleOwner
      )
    ).toBeNull()
  })

  it("accepts a choice with no rate (we'll confirm)", () => {
    expect(briefChoiceOwnershipError([{ partner_id: "partner_devdaru", rate_id: null }], rateOwner, sampleOwner)).toBeNull()
  })

  it("refuses another workshop's rate under this partner's name", () => {
    expect(
      briefChoiceOwnershipError([{ partner_id: "partner_devdaru", rate_id: "pcrate_bodhi" }], rateOwner, sampleOwner)
    ).toBe("Rate pcrate_bodhi belongs to another partner, not partner_devdaru")
  })

  it("refuses an unknown rate", () => {
    expect(
      briefChoiceOwnershipError([{ partner_id: "partner_devdaru", rate_id: "pcrate_gone" }], rateOwner, sampleOwner)
    ).toBe("Rate pcrate_gone not found")
  })

  it("refuses another workshop's sample", () => {
    expect(
      briefChoiceOwnershipError([{ partner_id: "partner_bodhi", sample_ids: ["pcap_devdaru"] }], rateOwner, sampleOwner)
    ).toBe("Sample pcap_devdaru belongs to another partner, not partner_bodhi")
  })
})
