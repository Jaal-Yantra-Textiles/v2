import { resolvePartnerShipperName, soleOwnerId } from "../shipper-name"

/** All names and ids are made up. */
const container = (links: any[], partners: any[], calls: any[] = []) =>
  ({
    resolve: () => ({
      graph: async (args: any) => {
        calls.push(args)
        return { data: args.entity === "partners" ? partners : links }
      },
    }),
  }) as any

describe("soleOwnerId", () => {
  it("answers only when exactly one partner holds the location", () => {
    expect(soleOwnerId([{ partner_id: "partner_1" }])).toBe("partner_1")
    expect(soleOwnerId([{ partner_id: "partner_1" }, { partner_id: "partner_1" }])).toBe("partner_1")
    expect(soleOwnerId([{ partner_id: "partner_1" }, { partner_id: "partner_2" }])).toBeUndefined()
    expect(soleOwnerId([])).toBeUndefined()
    expect(soleOwnerId(null)).toBeUndefined()
    expect(soleOwnerId([null, { partner_id: "" }])).toBeUndefined()
  })
})

describe("resolvePartnerShipperName", () => {
  it("returns the business name of the partner the location belongs to", async () => {
    const calls: any[] = []
    const name = await resolvePartnerShipperName(
      container([{ partner_id: "partner_1" }], [{ id: "partner_1", name: " Made-Up Weavers " }], calls),
      "sloc_1"
    )
    expect(name).toBe("Made-Up Weavers")
    expect(calls[0].filters).toEqual({ stock_location_id: "sloc_1" })
    expect(calls[1]).toMatchObject({ entity: "partners", filters: { id: "partner_1" } })
  })

  it("returns nothing for our own location (no partner linked)", async () => {
    const calls: any[] = []
    expect(await resolvePartnerShipperName(container([], [], calls), "sloc_ours")).toBeUndefined()
    // It never went looking for a partner.
    expect(calls).toHaveLength(1)
  })

  it("does not guess when two partners hold the same location", async () => {
    expect(
      await resolvePartnerShipperName(
        container([{ partner_id: "partner_1" }, { partner_id: "partner_2" }], [{ name: "Wrong" }]),
        "sloc_1"
      )
    ).toBeUndefined()
  })

  it("returns nothing with no location, a nameless partner, or a failed read", async () => {
    expect(await resolvePartnerShipperName(container([], []), undefined)).toBeUndefined()
    expect(
      await resolvePartnerShipperName(container([{ partner_id: "partner_1" }], [{ name: "  " }]), "sloc_1")
    ).toBeUndefined()
    const broken = { resolve: () => ({ graph: async () => { throw new Error("db down") } }) } as any
    expect(await resolvePartnerShipperName(broken, "sloc_1")).toBeUndefined()
  })
})
