import { pickDropshipProfile } from "../dropship"
import {
  copyablePrices,
  dropshipSampleProfileName,
  isSellerLetterOption,
  pickHomeZone,
  pickLetterZone,
  pickSellerLetterOption,
} from "../dropship-sample-post"

const rules = (store: string, ret = "false") => [
  { attribute: "enabled_in_store", value: store },
  { attribute: "is_return", value: ret },
]
const letter = (over: any = {}) => ({
  id: "so_letter",
  name: "Sample post (letter)",
  provider_id: "manual_manual",
  price_type: "flat",
  shipping_profile_id: "sp_samples_own",
  rules: rules("true"),
  type: { label: "Sample post", description: "Small fabric samples sent by letter post" },
  ...over,
})
const sellerLocation = (options: any[], countries = ["si", "de", "in"], metadata: any = null) => ({
  id: "sloc_seller",
  metadata,
  fulfillment_sets: [
    {
      type: "shipping",
      service_zones: [{ id: "sz", geo_zones: countries.map((country_code) => ({ type: "country", country_code })), shipping_options: options }],
    },
  ],
})

describe("#3004 samples shipped by a maker go abroad by letter post", () => {
  it("a maker's goods profile and samples profile are never mixed up", () => {
    const profiles = [
      { id: "sp_goods", type: "dropship", metadata: { supplier_partner_id: "A" } },
      { id: "sp_samples", type: "dropship", metadata: { supplier_partner_id: "A", samples: true } },
      { id: "sp_b_samples", type: "dropship", metadata: { supplier_partner_id: "B", samples: true } },
    ]
    expect(pickDropshipProfile(profiles, "A")?.id).toBe("sp_goods")
    expect(pickDropshipProfile(profiles, "A", "samples")?.id).toBe("sp_samples")
    expect(pickDropshipProfile(profiles, "B")).toBeNull()
    expect(pickDropshipProfile(profiles, "B", "samples")?.id).toBe("sp_b_samples")
    expect(dropshipSampleProfileName("Woven", "01ABCDEF123456")).toBe("Drop-ship samples · Woven (123456)")
  })

  it("the home zone is found by name, whichever order the two zones come in", () => {
    const home = { id: "sz_home", name: "Drop-ship zone (G6PT8YW8)" }
    const post = { id: "sz_post", name: "Drop-ship letter zone (G6PT8YW8)" }
    expect(pickHomeZone([post, home])?.id).toBe("sz_home")
    expect(pickHomeZone([home, post])?.id).toBe("sz_home")
    expect(pickLetterZone([home, post])?.id).toBe("sz_post")
    expect(pickLetterZone([home])).toBeNull()
    expect(pickHomeZone([post])).toBeNull()
  })

  it("copies the seller's flat store option on the sample's own profile, minus the maker's country", () => {
    const out = pickSellerLetterOption([sellerLocation([letter()])], "sp_samples_own", "IN")
    expect(out).toEqual({
      id: "so_letter",
      name: "Sample post (letter)",
      type: { label: "Sample post", description: "Small fabric samples sent by letter post" },
      countries: ["de", "si"],
    })
  })

  it("ignores options that are not a buyer's flat post option", () => {
    const pick = (o: any) => pickSellerLetterOption([sellerLocation([o])], "sp_samples_own", "in")
    expect(pick(letter({ provider_id: "delhivery_delhivery" }))).toBeNull()
    expect(pick(letter({ price_type: "calculated" }))).toBeNull()
    expect(pick(letter({ rules: rules("false") }))).toBeNull()
    expect(pick(letter({ rules: rules("true", "true") }))).toBeNull()
    expect(pick(letter({ shipping_profile_id: "sp_general" }))).toBeNull()
    expect(isSellerLetterOption(letter({ rules: [{ attribute: "enabled_in_store", value: '"true"' }] }))).toBe(true)
  })

  it("never copies from another maker's point, or with no profile to look on", () => {
    const point = sellerLocation([letter()], ["si"], { dropship_supplier_partner_id: "B" })
    expect(pickSellerLetterOption([point], "sp_samples_own", "in")).toBeNull()
    expect(pickSellerLetterOption([sellerLocation([letter()])], null, "in")).toBeNull()
  })

  it("an option that only reaches the maker's own country is not a post option abroad", () => {
    expect(pickSellerLetterOption([sellerLocation([letter()], ["in"])], "sp_samples_own", "in")).toBeNull()
  })

  it("two candidates → the oldest id, every time", () => {
    const out = pickSellerLetterOption(
      [sellerLocation([letter({ id: "so_b" }), letter({ id: "so_a", name: "Letter" })])],
      "sp_samples_own",
      "in"
    )
    expect(out?.id).toBe("so_a")
  })

  it("copies plain prices only, one per currency", () => {
    expect(
      copyablePrices([
        { amount: 7, currency_code: "EUR" },
        { amount: 700, currency_code: "inr" },
        { amount: 5, currency_code: "eur" },
        { amount: 3, currency_code: "usd", price_rules: [{ id: "prule_1" }] },
        { amount: 4, currency_code: "gbp", rules_count: 1 },
        { amount: null, currency_code: "aud" },
        { amount: 0, currency_code: "chf" },
      ])
    ).toEqual([
      { amount: 7, currency_code: "eur" },
      { amount: 700, currency_code: "inr" },
      { amount: 0, currency_code: "chf" },
    ])
    expect(copyablePrices(null)).toEqual([])
  })
})
