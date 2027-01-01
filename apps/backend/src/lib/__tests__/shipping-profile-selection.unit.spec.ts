/**
 * The profile pick must be DETERMINISTIC once a second profile exists (#1983).
 *
 * Store provisioning read `listShippingProfiles({}, { take: 1 })` and fed the
 * answer to all ten of a new store's shipping options. That is correct by
 * accident while exactly one profile exists — which is exactly the state prod
 * is in, and exactly why nobody noticed. The tests below are written against
 * the two-profile world #1983 is about to create.
 */
import {
  PARTNER_SHIPPING_PROFILE_NAME,
  describeAmbiguousProfilePick,
  pickPartnerProfileId,
  pickTargetProfileId,
  previewNewProductProfileId,
  productsMissingShippingProfile,
  shippingSideForLocation,
  shippingSideForProduct,
} from "../shipping-profile-selection"

const DEFAULT = { id: "sp_default", type: "default", name: "Default Shipping Profile" }
const PARTNER = { id: "sp_partner", type: "custom", name: "Partner Shipping Profile" }

describe("pickTargetProfileId", () => {
  it("picks the type:'default' profile when a partner profile also exists", () => {
    // The regression in one line: with `take: 1` this answer depended on row
    // order, so half the stores would have been provisioned onto sp_partner.
    expect(pickTargetProfileId([DEFAULT, PARTNER])).toBe("sp_default")
  })

  it("gives the SAME answer whatever order the rows arrive in", () => {
    // `take: 1` would return a different id for these two inputs. That is the
    // whole defect, stated as a property rather than a case.
    expect(pickTargetProfileId([DEFAULT, PARTNER])).toBe(
      pickTargetProfileId([PARTNER, DEFAULT])
    )
  })

  it("falls back to the only profile when nothing is marked default", () => {
    expect(pickTargetProfileId([PARTNER])).toBe("sp_partner")
  })

  it("returns null rather than guessing between two non-default profiles", () => {
    const other = { id: "sp_other", type: "custom" }
    expect(pickTargetProfileId([PARTNER, other])).toBeNull()
  })

  it("returns null rather than guessing between two DEFAULT profiles", () => {
    // A second row typed "default" is a data problem. Picking one would bury
    // it; null makes the caller say so.
    expect(pickTargetProfileId([DEFAULT, { id: "sp_dupe", type: "default" }])).toBeNull()
  })

  it("returns null on an empty list — 'none' is a separate case from 'ambiguous'", () => {
    // The caller distinguishes them: none → create the default; ambiguous →
    // refuse. Collapsing the two is how a third profile would get minted into
    // an already-ambiguous database.
    expect(pickTargetProfileId([])).toBeNull()
  })

  it("honours an explicit id that exists", () => {
    expect(pickTargetProfileId([DEFAULT, PARTNER], "sp_partner")).toBe("sp_partner")
  })

  it("refuses an explicit id that does NOT exist, rather than falling back", () => {
    // Falling back to the default here would silently ship the caller's
    // products on a profile they did not ask for.
    expect(pickTargetProfileId([DEFAULT], "sp_ghost")).toBeNull()
  })

  it("tolerates malformed rows without throwing", () => {
    expect(pickTargetProfileId([null as any, undefined as any, DEFAULT])).toBe(
      "sp_default"
    )
  })
})

describe("describeAmbiguousProfilePick", () => {
  it("names the missing profile when an explicit id was given", () => {
    expect(describeAmbiguousProfilePick([DEFAULT], "sp_ghost")).toContain("sp_ghost")
  })

  it("counts what it found so the operator can act on the message alone", () => {
    const msg = describeAmbiguousProfilePick([PARTNER, { id: "sp_other", type: "custom" }])
    expect(msg).toContain("2 profile(s)")
    expect(msg).toContain('0 of type "default"')
  })
})

describe("#1983 strict split — the partner profile and each row's side", () => {
  const REAL_PARTNER = { id: "sp_partner", type: "custom", name: PARTNER_SHIPPING_PROFILE_NAME }

  it("finds the partner profile by exact name AND type, and nothing else", () => {
    expect(pickPartnerProfileId([DEFAULT, REAL_PARTNER])).toBe("sp_partner")
    // A lookalike name or a default-typed row is not the partner profile.
    expect(
      pickPartnerProfileId([
        DEFAULT,
        { id: "sp_x", type: "custom", name: `${PARTNER_SHIPPING_PROFILE_NAME} 2` },
        { id: "sp_y", type: "default", name: PARTNER_SHIPPING_PROFILE_NAME },
      ])
    ).toBeNull()
  })

  it("refuses two partner profiles instead of splitting options across them", () => {
    expect(() =>
      pickPartnerProfileId([REAL_PARTNER, { ...REAL_PARTNER, id: "sp_partner_2" }])
    ).toThrow(/2 shipping profiles/)
  })

  it("a product's side is where it is SOLD: the house channel wins, whoever made it", () => {
    expect(shippingSideForProduct(["sc_house", "sc_partner"], "sc_house")).toBe("house")
    expect(shippingSideForProduct(["sc_partner"], "sc_house")).toBe("partner")
    expect(shippingSideForProduct([], "sc_house")).toBe("partner")
    // Unknown house channel is "cannot decide", never a silent default.
    expect(shippingSideForProduct(["sc_partner"], null)).toBeNull()
  })

  it("an option's side is whose building it ships from; no location stays house", () => {
    const core = new Set(["sloc_dharamshala"])
    expect(shippingSideForLocation("sloc_dharamshala", core)).toBe("house")
    expect(shippingSideForLocation("sloc_partner", core)).toBe("partner")
    expect(shippingSideForLocation(null, core)).toBe("house")
  })
})

describe("#1982 productsMissingShippingProfile", () => {
  const HOUSE = "sc_house"

  it("skips a product that already has a profile", () => {
    expect(
      productsMissingShippingProfile(
        [{ id: "prod_1", shipping_profile: { id: "sp_default" }, sales_channels: [] }],
        HOUSE
      )
    ).toEqual([])
  })

  it("puts a product in no channel on the house side", () => {
    expect(
      productsMissingShippingProfile([{ id: "prod_1", shipping_profile: null, sales_channels: [] }], HOUSE)
    ).toEqual([{ product_id: "prod_1", side: "house" }])
  })

  it("decides by channel: house channel → house, partner-only → partner", () => {
    expect(
      productsMissingShippingProfile(
        [
          { id: "prod_h", sales_channels: [{ id: "sc_partner" }, { id: HOUSE }] },
          { id: "prod_p", sales_channels: [{ id: "sc_partner" }] },
        ],
        HOUSE
      )
    ).toEqual([
      { product_id: "prod_h", side: "house" },
      { product_id: "prod_p", side: "partner" },
    ])
  })

  it("falls back to partner when the house channel is unknown and the product is in a channel", () => {
    expect(
      productsMissingShippingProfile([{ id: "prod_1", sales_channels: [{ id: "sc_x" }] }], null)
    ).toEqual([{ product_id: "prod_1", side: "partner" }])
  })
})

describe("what a partner may see and change (cross-partner leak, 2026-12-11)", () => {
  const { partnerCanSeeProfile, partnerOwnsProfile } = require("../shipping-profile-selection")
  const house = { id: "sp_h", name: "Default Shipping Profile", type: "default", metadata: null }
  const shared = { id: "sp_p", name: "Partner Shipping Profile", type: "custom", metadata: null }
  const wovenDropship = { id: "sp_w", name: "Drop-ship · Loomcraft Fabric Studio", type: "dropship", metadata: { supplier_partner_id: "pt_woven" } }
  const mine = { id: "sp_m", name: "Heavy parcels", type: "custom", metadata: { partner_id: "pt_me" } }
  const theirs = { id: "sp_t", name: "Their parcels", type: "custom", metadata: { partner_id: "pt_other" } }

  it("sees the shared profile, its own drop-ship profile and its own profiles only", () => {
    const seen = [house, shared, wovenDropship, mine, theirs].filter((p) => partnerCanSeeProfile(p, "pt_me")).map((p) => p.id)
    expect(seen).toEqual(["sp_p", "sp_m"])
    expect(partnerCanSeeProfile(wovenDropship, "pt_woven")).toBe(true)
    expect(partnerCanSeeProfile(shared, "")).toBe(false)
  })

  it("changes or deletes only a profile it created", () => {
    expect(partnerOwnsProfile(mine, "pt_me")).toBe(true)
    expect(partnerOwnsProfile(shared, "pt_me")).toBe(false)
    expect(partnerOwnsProfile(wovenDropship, "pt_woven")).toBe(false)
    expect(partnerOwnsProfile(theirs, "pt_me")).toBe(false)
  })
})

describe("previewNewProductProfileId (create form preview, never writes)", () => {
  const OWN = { id: "sp_own", type: "custom", name: "My courier", metadata: { partner_id: "pt_me" } }

  it("partner side: the shared partner profile, even when the partner made their own", () => {
    expect(previewNewProductProfileId([DEFAULT, PARTNER, OWN], "partner")).toBe("sp_partner")
  })

  it("partner side with no partner profile yet: null (it is made on first save)", () => {
    expect(previewNewProductProfileId([DEFAULT], "partner")).toBeNull()
  })

  it("house side: the default profile, never the partner one", () => {
    expect(previewNewProductProfileId([PARTNER, DEFAULT], "house")).toBe("sp_default")
    expect(previewNewProductProfileId([PARTNER], "house")).toBeNull()
  })

  it("duplicate partner profiles: null rather than a guess", () => {
    expect(
      previewNewProductProfileId([PARTNER, { ...PARTNER, id: "sp_partner_2" }], "partner")
    ).toBeNull()
  })
})
