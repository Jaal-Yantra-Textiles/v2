import { describe, expect, it } from "vitest"

import {
  StageDraft,
  designDefaults,
  newStage,
  stageGaps,
  stageProblem,
  toBatchPayload,
} from "./estimate-request-draft"

const design = {
  description: "  Boat-neck top with a border  ",
  media_files: [{ id: "m1", url: "a" }, { id: "m2", url: "b" }, { url: "no-id" }, "m3"],
  size_sets: [{ size_label: "Medium" }, { size_label: "Large" }, { size_label: "Medium" }],
}

const filled = (over: Partial<StageDraft> = {}): StageDraft => ({
  ...newStage(designDefaults(design, ["Matka silk"])),
  technique: "stitching",
  quantity: "6",
  makers: [{ id: "maker_a", name: "Maker A" }],
  ...over,
})

describe("designDefaults", () => {
  it("reads sizes, materials, description and photos off the design", () => {
    expect(designDefaults(design, ["Matka silk", " Matka silk ", null, "Lining"])).toEqual({
      sizes: "Medium, Large",
      material: "Matka silk, Lining",
      style: "Boat-neck top with a border",
      photoIds: ["m1", "m2", "m3"],
    })
  })

  it("falls back to the old custom_sizes map, and survives an empty design", () => {
    expect(designDefaults({ custom_sizes: { S: {}, M: {} } }, []).sizes).toBe("S, M")
    expect(designDefaults(null, [])).toEqual({ sizes: "", material: "", style: "", photoIds: [] })
  })

  it("never offers more photos than a request may carry", () => {
    const many = { media_files: Array.from({ length: 14 }, (_, i) => ({ id: `m${i}` })) }
    expect(designDefaults(many, []).photoIds).toHaveLength(10)
  })
})

describe("newStage", () => {
  it("stage 1 starts from the design", () => {
    const s = newStage(designDefaults(design, ["Matka silk"]))
    expect(s).toMatchObject({
      technique: "",
      size: "Medium, Large",
      material: "Matka silk",
      style: "Boat-neck top with a border",
      photoIds: ["m1", "m2", "m3"],
      makers: [],
      waitsForPrevious: false,
    })
  })

  it("stage 2 carries pieces, sizes, fabric and photos from stage 1, not the work, makers or note", () => {
    const first = filled({ size: "M, L (edited)", material: "Matka HH", photoIds: ["m2"], note: "before Diwali" })
    const second = newStage(designDefaults(design, ["Matka silk"]), first)
    expect(second).toMatchObject({
      technique: "",
      quantity: "6",
      size: "M, L (edited)",
      material: "Matka HH",
      photoIds: ["m2"],
      makers: [],
      note: "",
      waitsForPrevious: true,
    })
  })
})

describe("stageProblem — what stops a send", () => {
  it("names the first thing missing, in form order", () => {
    expect(stageProblem(filled({ technique: "" }))).toBe("technique")
    expect(stageProblem(filled({ quantity: "0" }))).toBe("quantity")
    expect(stageProblem(filled({ makers: [] }))).toBe("makers")
    expect(stageProblem(filled())).toBeNull()
  })
})

describe("stageGaps — a request must not go out bare", () => {
  it("a stage filled from the design has no gaps", () => {
    expect(stageGaps(filled())).toEqual([])
  })

  it("names material, size and photo when each is missing", () => {
    expect(stageGaps(filled({ material: "  " }))).toEqual(["material"])
    expect(stageGaps(filled({ size: "" }))).toEqual(["size"])
    expect(stageGaps(filled({ photoIds: [] }))).toEqual(["photo"])
    expect(stageGaps(filled({ material: "", size: "", photoIds: [] }))).toEqual(["material", "size", "photo"])
  })
})

describe("toBatchPayload", () => {
  it("stage 2 waits for stage 1 of the same send; stage 1 may follow an existing request", () => {
    const first = filled({ finishes: "french seams, , hand hem", style: "" })
    const second = {
      ...newStage(designDefaults(design, []), first),
      technique: "hand_embroidery",
      makers: [{ id: "maker_b", name: "B" }],
    }
    const out = toBatchPayload([first, second], "dinq_existing")
    expect(out.stages[0]).toEqual({
      maker_ids: ["maker_a"],
      facets: {
        technique: "stitching",
        quantity: 6,
        size: "Medium, Large",
        material: "Matka silk",
        complexity: null,
        finishes: ["french seams", "hand hem"],
        style_text: null,
      },
      note: null,
      reference_media_ids: ["m1", "m2", "m3"],
      after_request_id: "dinq_existing",
    })
    expect(out.stages[1]).toMatchObject({ maker_ids: ["maker_b"], after_stage: 0 })
    expect(out.stages[1]).not.toHaveProperty("after_request_id")
  })

  it("a stage the partner said does not wait is sent with no earlier stage", () => {
    const first = filled()
    const second = { ...filled({ technique: "hand_embroidery" }), waitsForPrevious: false }
    expect(toBatchPayload([first, second]).stages.map((s) => [s.after_request_id, s.after_stage])).toEqual([
      [null, undefined],
      [undefined, null],
    ])
  })
})
