import {
  partnerMayUseTemplate,
  pickDefaultTemplates,
  runStepKindForTechnique,
} from "../production-run-steps"

// Shaped like prod's rows (2026-12-28): Pre Production repeats some names.
const prod = (id: string, name: string) => ({ id, name, category: { name: "Production" } })
const pre = (id: string, name: string) => ({ id, name, category: { name: "Pre Production" } })
const PROD = [
  prod("pc", "Pattern Cutting"),
  pre("st_pre", "Stitching"),
  prod("st", "Stitching"),
  prod("emb", "Embroidery"),
  pre("emb_pre", "Embroidery and Painting"),
  prod("yarn", "Yarn Preparation"),
  prod("dye", "Dyeing"),
  prod("weave", "Handloom Weaving"),
  prod("bp", "Block Printing"),
  prod("paint", "Painting"),
  prod("fin", "Finishing"),
  prod("qc", "Quality Check"),
]
const ids = (k: any, rows = PROD) => pickDefaultTemplates(k, rows).map((t) => t.id)

describe("default run steps (founder 2026-12-28)", () => {
  it.each([
    ["stitching", ["pc", "st", "fin", "qc"]],
    ["embroidery", ["emb", "fin", "qc"]],
    ["weaving", ["yarn", "weave", "fin", "qc"]],
    ["dyeing", ["dye", "qc"]],
    ["printing", ["bp", "fin", "qc"]],
    ["painting", ["paint", "fin", "qc"]],
    ["other", ["qc"]],
  ])("%s → %j, in order", (kind, want) => {
    expect(ids(kind)).toEqual(want)
  })

  it("never takes a Pre Production row, even when it is the only one with that name", () => {
    expect(ids("stitching", PROD.filter((r) => r.id !== "st"))).toEqual(["pc", "fin", "qc"])
  })

  it("never uses a partner's template as a default, even one named like JYT's", () => {
    const rows = [{ ...prod("evil", "Quality Check"), owner_partner_id: "p_other" }, ...PROD.filter((r) => r.id !== "qc")]
    expect(ids("stitching", rows)).toEqual(["pc", "st", "fin"])
  })

  it("leaves out a step this server does not have instead of failing", () => {
    expect(ids("stitching", [])).toEqual([])
  })

  it("technique slugs map to a kind; unknown or none is 'other'", () => {
    expect(runStepKindForTechnique("hand_embroidery")).toBe("embroidery")
    expect(runStepKindForTechnique("handloom_weaving")).toBe("weaving")
    expect(runStepKindForTechnique("natural_dyeing")).toBe("dyeing")
    expect(runStepKindForTechnique("block_print")).toBe("printing")
    expect(runStepKindForTechnique("hand_painting")).toBe("painting")
    expect(runStepKindForTechnique("stitching")).toBe("stitching")
    expect(runStepKindForTechnique("tailoring")).toBe("stitching")
    expect(runStepKindForTechnique("macrame")).toBe("other")
    expect(runStepKindForTechnique(null)).toBe("other")
  })
})

describe("template scoping", () => {
  it("a partner may use JYT's and their own, never another partner's", () => {
    expect(partnerMayUseTemplate("p1", { owner_partner_id: null })).toBe(true)
    expect(partnerMayUseTemplate("p1", { owner_partner_id: "p1" })).toBe(true)
    expect(partnerMayUseTemplate("p1", { owner_partner_id: "p2" })).toBe(false)
  })
})
