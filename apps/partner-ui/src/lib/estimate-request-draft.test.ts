import { describe, expect, it } from "vitest"

import {
  materialRows,
  newOrder,
  orderFrom,
  orderProblem,
  sampleFirstDraft,
  switchPurpose,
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

describe("the order: a sample first, and what it is made from", () => {
  const line = (id: string, over: Record<string, unknown> = {}) => ({
    inventory_item_id: id, name: `Cloth ${id}`, planned_quantity: 2.3, metres: true, fromJyt: false, ...over,
  })
  const stage = (over: Partial<StageDraft> = {}): StageDraft => ({
    ...newStage({ sizes: "M", material: "", style: "", photoIds: [] }), technique: "stitching", quantity: "1", makers: [{ id: "m1", name: "A" }], ...over,
  })

  it("sample first keeps what was typed as the full order, and goes back to it", () => {
    const o = switchPurpose({ ...newOrder(), pieces: "80" }, "sample")
    expect([o.pieces, o.full, orderProblem(o)]).toEqual(["1", "80", null])
    expect(switchPurpose(o, "production")).toMatchObject({ purpose: "production", pieces: "80", full: "" })
    expect(orderProblem(newOrder())).toBe("quantity")
    expect(orderProblem({ ...o, full: "" })).toBe("full")
    expect(orderProblem({ ...o, full: "1" })).toBe("fullTooSmall")
  })

  it("the design's lines become rows; what was typed survives fabric being added meanwhile", () => {
    const rows = materialRows([line("a", { fromJyt: true }), line("b", { metres: false, planned_quantity: 4 })])
    expect(rows.map((r) => [r.name, r.perPiece, r.source])).toEqual([["Cloth a", "2.3", "jyt"], ["Cloth b", "", "own"]])
    const own = { key: "new-1", inventory_item_id: null, name: "Lining", perPiece: "1", source: "maker" as const, on: true }
    const typed = [{ ...rows[0], perPiece: "2.6", on: false }, rows[1], own]
    const after = materialRows([line("a"), line("b", { metres: false }), line("c")], typed)
    expect(after.map((r) => [r.key, r.perPiece, r.on])).toEqual([["a", "2.6", false], ["b", "", true], ["c", "2.3", true], ["new-1", "1", true]])
  })

  it("only a stage that starts from fabric is sent it; every stage says it is a sample", () => {
    const order = { ...newOrder(materialRows([line("a"), line("b")])), purpose: "sample" as const, pieces: "1", full: "80" }
    order.materials[1].on = false
    const both = toBatchPayload([stage(), stage({ technique: "hand_embroidery", waitsForPrevious: true })], null, order).stages
    expect(both[0].facets.materials).toEqual([{ inventory_item_id: "a", name: "Cloth a", metres_per_piece: 2.3, source: "own" }])
    expect(both[1].facets.materials).toBeUndefined()
    expect(both.map((s) => [s.purpose, s.full_quantity])).toEqual([["sample", 80], ["sample", 80]])
    expect(toBatchPayload([stage()], "req_1", order).stages[0].facets.materials).toBeUndefined()
    // A full order goes out exactly as before.
    expect(toBatchPayload([stage()], null, { ...order, purpose: "production" }).stages[0]).not.toHaveProperty("purpose")
  })

  it("again: what it was made from is ticked; a line added to the design since is listed, not ticked", () => {
    const facets = {
      technique: "stitching", quantity: 1,
      materials: [{ inventory_item_id: "a", name: "Cloth a", metres_per_piece: 2, source: "jyt" as const }, { inventory_item_id: "gone", name: "Old", source: "own" as const }],
    }
    const o = orderFrom({ facets, purpose: "sample", full_quantity: 80 }, [line("a"), line("new")])
    expect(o).toMatchObject({ purpose: "sample", pieces: "1", full: "80" })
    expect(o.materials.map((m) => [m.name, m.inventory_item_id, m.on])).toEqual([["Cloth a", "a", true], ["Cloth new", "new", false], ["Old", null, true]])
  })
})

describe("a sample before a price already given", () => {
  const asked = {
    facets: { technique: "stitching", quantity: 80, size: "S, M, L", material: "Linen", complexity: "simple" as const, finishes: ["Hem"], style_text: "Boxy", materials: null },
    note: "Careful with the collar",
    reference_media_ids: ["m1", "gone"],
    estimates: [{ response_id: "r1", maker: { id: "a", name: "Maker A" } }, { response_id: "r2", maker: { id: "b", name: "Maker B" } }],
  }

  it("fills in one piece, the full order, the work and that maker only, and leaves the size open", () => {
    const d = sampleFirstDraft([asked], "r2", [], ["m1"])!
    expect(d.order).toMatchObject({ purpose: "sample", pieces: "1", full: "80" })
    expect(d.stage).toMatchObject({ technique: "stitching", quantity: "1", size: "", finishes: "Hem", makers: [{ id: "b", name: "Maker B" }], photoIds: ["m1"] })
    const { stages } = toBatchPayload([d.stage], null, d.order, "r2")
    expect(stages[0]).toMatchObject({ purpose: "sample", full_quantity: 80, maker_ids: ["b"], instead_of_response_id: "r2" })
    expect(toBatchPayload([d.stage], null, d.order).stages[0]).not.toHaveProperty("instead_of_response_id")
  })

  it("is empty when the price is gone", () => {
    expect(sampleFirstDraft([asked], "r9", [], [])).toBeNull()
  })
})
