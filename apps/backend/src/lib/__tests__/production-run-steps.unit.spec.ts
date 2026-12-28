import {
  partnerMayUseTemplate,
  pickDefaultTemplates,
  runStepKindForTechnique,
} from "../production-run-steps"

// Shaped like prod's rows (2026-12-28): "Stitching" in two categories.
const PROD = [
  { id: "pc", name: "Pattern Cutting", category: { name: "Production" } },
  { id: "st_pre", name: "Stitching", category: { name: "Pre Production" } },
  { id: "st", name: "Stitching", category: { name: "Production" } },
  { id: "qc", name: "Quality Check", category: { name: "Production" } },
  { id: "emb", name: "Embroidery and Painting", category: { name: "Pre Production" } },
  { id: "bp", name: "Block Printing", category: { name: "Production" } },
]

describe("default run steps", () => {
  it("stitching = Pattern Cutting, Production Stitching, Quality Check, in order", () => {
    expect(pickDefaultTemplates("stitching", PROD).map((t) => t.id)).toEqual(["pc", "st", "qc"])
  })

  it("embroidery falls back to prod's 'Embroidery and Painting'", () => {
    expect(pickDefaultTemplates("embroidery", PROD).map((t) => t.id)).toEqual(["emb", "qc"])
  })

  it("never uses a partner's template as a default, even one named like JYT's", () => {
    const rows = [{ id: "evil", name: "Quality Check", owner_partner_id: "p_other", category: { name: "Production" } }, ...PROD.filter((r) => r.id !== "qc")]
    expect(pickDefaultTemplates("stitching", rows).map((t) => t.id)).toEqual(["pc", "st"])
  })

  it("leaves out a step this server does not have instead of failing", () => {
    expect(pickDefaultTemplates("stitching", [])).toEqual([])
  })

  it("an ambiguous name with no matching category is left out, not guessed", () => {
    const rows = [
      { id: "a", name: "Stitching", category: { name: "X" } },
      { id: "b", name: "Stitching", category: { name: "Y" } },
    ]
    expect(pickDefaultTemplates("stitching", rows)).toEqual([])
  })

  it("technique slugs map to a kind; unknown is stitching", () => {
    expect(runStepKindForTechnique("hand_embroidery")).toBe("embroidery")
    expect(runStepKindForTechnique("block_print")).toBe("printing")
    expect(runStepKindForTechnique("tailoring")).toBe("stitching")
    expect(runStepKindForTechnique(null)).toBe("stitching")
  })
})

describe("template scoping", () => {
  it("a partner may use JYT's and their own, never another partner's", () => {
    expect(partnerMayUseTemplate("p1", { owner_partner_id: null })).toBe(true)
    expect(partnerMayUseTemplate("p1", { owner_partner_id: "p1" })).toBe(true)
    expect(partnerMayUseTemplate("p1", { owner_partner_id: "p2" })).toBe(false)
  })
})
