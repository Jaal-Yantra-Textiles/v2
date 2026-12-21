import { isFabricHsCode } from "../../../modules/in-gst-tax/lib/slab"
import {
  AI_FAMILIES,
  buildAiState,
  classifyByRules,
  decideOrigin,
  extractMaterial,
  interpretAiAnswer,
  planProductCustomsFacts,
  planVariantWrites,
  proposalIsFresh,
  variantGsm,
  type CustomsProductFacts,
} from "../product-customs-rules"

/**
 * An HS code is a customs declaration and it sets the GST slab. These tests pin
 * the three promises of the customs flow: the rule list is right for the clear
 * cases, a value a person set is never overwritten, and anything short of high
 * confidence writes nothing.
 */

const IN_SELLER = { partners: [{ id: "partner_in", country: "in" }], location_countries: [] }

const product = (over: Partial<CustomsProductFacts> = {}): CustomsProductFacts => ({
  id: "prod_1",
  title: "Thing",
  description: null,
  material: null,
  hs_code: null,
  origin_country: null,
  type: null,
  categories: [],
  tags: [],
  metadata: null,
  variants: [{ id: "var_1", title: "Default" }],
  seller: IN_SELLER,
  ...over,
})

const metreVariants = (gsms: Array<number | null>) =>
  gsms.map((gsm, i) => ({
    id: `var_${i + 1}`,
    title: "1 m",
    option_values: ["1 m"],
    metadata: gsm === null ? null : { gsm },
  }))

describe("rules — dhurries", () => {
  it("handloom cotton dhurrie → 57050024, high", () => {
    const out = classifyByRules(
      product({ title: "Handmade Cotton Dari", description: "Flat-woven floor rug in pure cotton." })
    )
    expect(out).toMatchObject({ hs_code: "57050024", confidence: "high" })
    expect(isFabricHsCode(out!.hs_code)).toBe(true) // 5% at any price
  })

  it("cotton dhurrie with no word on handloom is only proposed", () => {
    const out = classifyByRules(product({ title: "Cotton Dhurrie 4x6", material: "Cotton" }))
    expect(out).toMatchObject({ hs_code: "57050024", confidence: "medium" })
  })

  it("a wool dhurrie and a dhurrie bag are not this rule", () => {
    expect(classifyByRules(product({ title: "Handwoven Wool Dhurrie" }))).toBeNull()
    expect(classifyByRules(product({ title: "Handloom Cotton Dhurrie Tote Bag" }))).toBeNull()
  })
})

describe("rules — silk fabric by the metre", () => {
  it("pure silk by the metre → 50072090, high", () => {
    const out = classifyByRules(
      product({
        title: "Mulberry Silk Fabric",
        description: "100% silk, handwoven, sold per metre.",
        variants: metreVariants([null]),
      })
    )
    expect(out).toMatchObject({ hs_code: "50072090", confidence: "high" })
  })

  it("silk share not stated → proposal only", () => {
    const out = classifyByRules(
      product({ title: "Tussar Silk Fabric", variants: metreVariants([null]) })
    )
    expect(out).toMatchObject({ hs_code: "50072090", confidence: "medium" })
  })

  it("art silk, a cotton-silk blend and embroidered silk are left to review", () => {
    for (const title of ["Art Silk Fabric", "Cotton Silk Blend Fabric", "Embroidered Pure Silk Fabric"]) {
      expect(classifyByRules(product({ title, variants: metreVariants([null]) }))).toBeNull()
    }
  })
})

describe("rules — cotton fabric by weight (5208 vs 5209)", () => {
  const cotton = (gsms: Array<number | null>, over: Partial<CustomsProductFacts> = {}) =>
    product({ title: "Handloom Cotton Fabric", material: "Cotton", variants: metreVariants(gsms), ...over })

  it("every variant 200 g/m² or lighter → 5208 (200 itself is 5208)", () => {
    expect(classifyByRules(cotton([120, 200]))).toMatchObject({ hs_code: "5208", confidence: "high" })
  })

  it("every variant heavier than 200 g/m² → 5209", () => {
    expect(classifyByRules(cotton([201, 320]))).toMatchObject({ hs_code: "5209", confidence: "high" })
  })

  it("variants on both sides → chapter 52 on the product, exact heading per variant", () => {
    const out = classifyByRules(cotton([180, 240]))!
    expect(out).toMatchObject({ hs_code: "52", confidence: "high" })
    expect(out.variant_codes).toEqual([
      { variant_id: "var_1", hs_code: "5208" },
      { variant_id: "var_2", hs_code: "5209" },
    ])
    expect(isFabricHsCode(out.hs_code)).toBe(true)
  })

  it("a missing weight is unknown, not 0 g/m²: proposal only", () => {
    expect(variantGsm({ id: "v", metadata: { gsm: null } }, cotton([null]))).toBeNull()
    expect(classifyByRules(cotton([null]))).toMatchObject({ hs_code: "52", confidence: "medium" })
    expect(classifyByRules(cotton([180, null]))).toMatchObject({ confidence: "medium" })
  })

  it("cotton share not stated → proposal only", () => {
    const out = classifyByRules(cotton([150], { material: null }))
    expect(out).toMatchObject({ hs_code: "5208", confidence: "medium" })
  })

  it("reads pack_of_metres as sold by length", () => {
    const out = classifyByRules(
      product({
        title: "Kala Cotton Yardage",
        material: "Cotton",
        variants: [{ id: "var_1", title: "Pack", metadata: { pack_of_metres: 12, gsm: 160 } }],
      })
    )
    expect(out).toMatchObject({ hs_code: "5208", confidence: "high" })
  })
})

describe("rules — finished pieces are never fabric (chapters 50–60)", () => {
  it("shawl / stole / dupatta → 6214", () => {
    for (const title of ["Pashmina Shawl", "Kutch Mirror-Work Stole", "Silk Dupatta 2.5 m"]) {
      const out = classifyByRules(product({ title, variants: metreVariants([null]) }))
      expect(out).toMatchObject({ hs_code: "6214", confidence: "high" })
      expect(isFabricHsCode(out!.hs_code)).toBe(false)
    }
  })

  it("a knitted scarf is not 6214, and a garment gets no rule code at all", () => {
    expect(classifyByRules(product({ title: "Hand Knitted Wool Scarf" }))).toBeNull()
    expect(classifyByRules(product({ title: "Pure Silk Kurta", description: "100% silk" }))).toBeNull()
    expect(classifyByRules(product({ title: "Cotton Shirt 1 m sleeve", material: "Cotton" }))).toBeNull()
  })

  it("a product whose variants all carry one code takes that code", () => {
    const out = classifyByRules(
      product({ title: "Quilt", variants: [{ id: "a", hs_code: "94044010" }, { id: "b", inventory_hs_code: "9404 40 10" }] })
    )
    expect(out).toMatchObject({ hs_code: "94044010", confidence: "high" })
  })

  it("a rule that disagrees with a code already on a variant is only proposed", () => {
    const out = classifyByRules(
      product({ title: "Pashmina Shawl", variants: [{ id: "a", hs_code: "5112" }, { id: "b" }] })
    )
    expect(out).toMatchObject({ hs_code: "6214", confidence: "medium" })
  })
})

describe("plan — never overwrite a value a person set", () => {
  const dhurrie = (over: Partial<CustomsProductFacts> = {}) =>
    product({ title: "Handloom Cotton Dhurrie", description: "Pure cotton.", ...over })

  it("fills all three when all three are empty", () => {
    const plan = planProductCustomsFacts(dhurrie())
    expect(plan.writes).toEqual({ hs_code: "57050024", origin_country: "in", material: "Cotton" })
    expect(plan.proposal).toBeNull()
  })

  it("leaves an existing hs_code alone, even one the rules disagree with", () => {
    const plan = planProductCustomsFacts(dhurrie({ hs_code: "6304" }))
    expect(plan.writes.hs_code).toBeUndefined()
    expect(plan.writes).toEqual({ origin_country: "in", material: "Cotton" })
  })

  it("leaves an existing origin and material alone", () => {
    const plan = planProductCustomsFacts(dhurrie({ origin_country: "np", material: "Organic cotton" }))
    expect(plan.writes).toEqual({ hs_code: "57050024" })
  })

  it("does not touch a variant or inventory item that already has a code", () => {
    const f = product({
      variants: [
        { id: "a", hs_code: "5208" },
        { id: "b", inventory_hs_code: "5209", inventory_item_id: "iitem_b", manage_inventory: true },
        { id: "c", inventory_item_id: "iitem_c", manage_inventory: true },
        { id: "d" },
      ],
    })
    const writes = planVariantWrites(f, [
      { variant_id: "a", hs_code: "5209" },
      { variant_id: "b", hs_code: "5208" },
      { variant_id: "c", hs_code: "5208" },
      { variant_id: "d", hs_code: "5209" },
    ])
    expect(writes).toEqual([
      { variant_id: "c", level: "inventory_item", id: "iitem_c", hs_code: "5208" },
      { variant_id: "d", level: "variant", id: "d", hs_code: "5209" },
    ])
  })

  it("two variants sharing one inventory item but needing different codes are written on the variants", () => {
    const f = product({
      variants: [
        { id: "a", inventory_item_id: "iitem_x", manage_inventory: true },
        { id: "b", inventory_item_id: "iitem_x", manage_inventory: true },
      ],
    })
    const writes = planVariantWrites(f, [
      { variant_id: "a", hs_code: "5208" },
      { variant_id: "b", hs_code: "5209" },
    ])
    expect(writes.map((w) => w.level)).toEqual(["variant", "variant"])
  })

  it("clears a stale proposal once a person has set the code", () => {
    const plan = planProductCustomsFacts(
      dhurrie({ hs_code: "57050024", origin_country: "in", material: "Cotton", metadata: { customs_proposal: { hs_code: "5705" } } })
    )
    expect(plan.writes).toEqual({})
    expect(plan.clear_proposal).toBe(true)
  })
})

describe("plan — low confidence writes nothing", () => {
  it("a medium rule result becomes a proposal and hs_code stays empty", () => {
    const plan = planProductCustomsFacts(product({ title: "Cotton Dhurrie", material: "Cotton" }))
    expect(plan.writes.hs_code).toBeUndefined()
    expect(plan.variant_writes).toEqual([])
    expect(plan.proposal).toMatchObject({
      status: "needs_review",
      hs_code: "57050024",
      confidence_level: "medium",
      source: "rule:handloom_cotton_dhurrie",
    })
    expect(plan.proposal!.reason).toMatch(/handloom/)
  })

  it("cotton fabric with a missing weight writes no variant codes either", () => {
    const plan = planProductCustomsFacts(
      product({ title: "Cotton Fabric", material: "Cotton", variants: metreVariants([180, null]) })
    )
    expect(plan.writes.hs_code).toBeUndefined()
    expect(plan.variant_writes).toEqual([])
    expect(plan.proposal!.variant_codes).toEqual([{ variant_id: "var_1", hs_code: "5208" }])
  })

  it("no rule and no AI → an empty proposal, nothing written", () => {
    const plan = planProductCustomsFacts(product({ title: "Mystery Item", seller: { partners: [], location_countries: [] } }))
    expect(plan.writes).toEqual({})
    expect(plan.proposal).toMatchObject({ hs_code: null, source: "none", confidence: 0 })
  })

  it("an AI answer under the threshold is a proposal", () => {
    const f = product({ title: "Block Print Wrap Dress" })
    const ai = interpretAiAnswer(f, { choice: "womens_dress_skirt_trouser_jacket", confidence: 0.82 })
    expect(ai).toMatchObject({ hs_code: "6204", confidence: "medium" })
    const plan = planProductCustomsFacts(f, { ai, aiConfigured: true })
    expect(plan.writes.hs_code).toBeUndefined()
    expect(plan.proposal).toMatchObject({ hs_code: "6204", confidence: 0.82 })
  })

  it("an AI answer at high confidence writes a finished-piece code", () => {
    const f = product({ title: "Block Print Wrap Dress" })
    const ai = interpretAiAnswer(f, { choice: "womens_dress_skirt_trouser_jacket", confidence: 0.96 })
    expect(planProductCustomsFacts(f, { ai, aiConfigured: true }).writes.hs_code).toBe("6204")
  })

  it("the AI alone never writes a fabric or carpet code, however sure it is", () => {
    const f = product({ title: "Ikat Yardage", variants: metreVariants([150]) })
    for (const choice of ["cotton_fabric", "silk_fabric", "linen_fabric", "dhurrie_carpet_rug", "saree"]) {
      const ai = interpretAiAnswer(f, { choice, confidence: 0.99 })
      expect(ai!.confidence).not.toBe("high")
      expect(planProductCustomsFacts(f, { ai, aiConfigured: true }).writes.hs_code).toBeUndefined()
    }
  })

  it("no family the AI may write on its own is in a fabric chapter", () => {
    for (const [name, family] of Object.entries(AI_FAMILIES)) {
      if (family.auto) {
        expect(family.hs_code).toBeTruthy()
        expect([name, isFabricHsCode(family.hs_code)]).toEqual([name, false])
      }
    }
  })

  it("an AI 'garment' answer for cloth sold by length is a conflict, not a write", () => {
    const f = product({ title: "Ajrakh Print Cotton", variants: metreVariants([140]) })
    const ai = interpretAiAnswer(f, { choice: "womens_blouse_shirt_top", confidence: 0.97 })
    expect(ai!.confidence).toBe("medium")
  })

  it("none_of_these and an unknown family give nothing", () => {
    const f = product()
    expect(interpretAiAnswer(f, { choice: "none_of_these", confidence: 0.99 })).toBeNull()
    expect(interpretAiAnswer(f, { choice: "made_up_family", confidence: 0.99 })).toBeNull()
    expect(interpretAiAnswer(f, null)).toBeNull()
  })

  it("an unchanged product with an open proposal is not asked again", () => {
    const f = product({ title: "Cotton Dhurrie", material: "Cotton" })
    const plan = planProductCustomsFacts(f, { aiConfigured: false })
    const stored = { ...f, metadata: { customs_proposal: plan.proposal } }
    expect(proposalIsFresh(stored, false)).toBe(true)
    expect(proposalIsFresh({ ...stored, title: "Handloom Cotton Dhurrie" }, false)).toBe(false)
  })
})

describe("origin — 'in' only when the seller is established in India", () => {
  const origin = (over: Partial<CustomsProductFacts>) => decideOrigin(product(over)).value

  it("partner in India → in", () => {
    expect(origin({})).toBe("in")
  })

  it("partner with no country on record → not set", () => {
    expect(origin({ seller: { partners: [{ id: "p", country: null }], location_countries: ["in"] } })).toBeNull()
  })

  it("partner abroad → not set, even when listed in our India store", () => {
    expect(origin({ seller: { partners: [{ id: "p", country: "it" }], location_countries: ["in"] } })).toBeNull()
  })

  it("one of two partners unknown → not set", () => {
    expect(
      origin({ seller: { partners: [{ id: "a", country: "in" }, { id: "b", country: null }], location_countries: [] } })
    ).toBeNull()
  })

  it("no partner: India-only stock locations → in; mixed or unknown → not set", () => {
    expect(origin({ seller: { partners: [], location_countries: ["in"] } })).toBe("in")
    expect(origin({ seller: { partners: [], location_countries: ["in", "au"] } })).toBeNull()
    expect(origin({ seller: { partners: [], location_countries: ["in", "unknown"] } })).toBeNull()
    expect(origin({ seller: { partners: [], location_countries: [] } })).toBeNull()
  })

  it("text that points abroad blocks it", () => {
    expect(origin({ description: "Made in Italy by Le Ciricotte." })).toBeNull()
    expect(origin({ description: "Imported merino." })).toBeNull()
    expect(origin({ description: "Proudly made in India." })).toBe("in")
  })
})

describe("material — only when one fibre is named", () => {
  const material = (title: string, description = "") => extractMaterial(product({ title, description }))?.value ?? null

  it("names the single fibre", () => {
    expect(material("Handloom Stole", "Woven in pure cotton.")).toBe("Cotton")
    expect(material("Pashmina Shawl")).toBe("Pashmina")
    expect(material("Tussar Fabric")).toBe("Silk")
  })

  it("stays empty for blends, two fibres, synthetics and no fibre", () => {
    expect(material("Cotton Silk Stole")).toBeNull()
    expect(material("Stole", "Silk thread embroidery on cotton.")).toBeNull()
    expect(material("Art Silk Saree")).toBeNull()
    expect(material("Polyester Scarf")).toBeNull()
    expect(material("Blue Stole")).toBeNull()
  })
})

describe("what the AI is shown", () => {
  it("carries no id and no SKU", () => {
    const f = product({ id: "prod_SECRET", title: "Stole", variants: [{ id: "variant_SECRET", title: "Red" }] })
    const state = JSON.stringify(buildAiState(f))
    expect(state).not.toContain("SECRET")
    expect(state).not.toMatch(/sku/i)
  })
})
