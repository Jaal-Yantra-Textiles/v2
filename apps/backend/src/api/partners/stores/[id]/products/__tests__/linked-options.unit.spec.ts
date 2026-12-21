import {
  linkedOptionProblems,
  linkedOptionsInBody,
  type SharedOptionRow,
} from "../linked-options"

const COLOUR: SharedOptionRow = {
  id: "opt_colour",
  title: "Colour",
  is_exclusive: false,
  values: [
    { id: "optval_ivory", value: "Ivory", metadata: { hex: "#FFFFF0" } },
    { id: "optval_mine", value: "Sea Green", metadata: { custom: true, partner_id: "pt_me" } },
    { id: "optval_theirs", value: "Neon", metadata: { custom: true, partner_id: "pt_other" } },
  ],
}
const SOMEONES: SharedOptionRow = {
  id: "opt_someones",
  title: "Size",
  is_exclusive: true,
  values: [{ id: "optval_s", value: "S" }],
}

describe("linkedOptionsInBody", () => {
  it("returns only the { id } entries, never the authored { title, values } ones", () => {
    expect(
      linkedOptionsInBody({
        options: [
          { title: "Fabric", values: ["Silk"] },
          { id: "opt_colour", value_ids: ["optval_ivory"] },
        ],
      })
    ).toEqual([{ id: "opt_colour", value_ids: ["optval_ivory"] }])
  })

  it("is empty for a body with no options", () => {
    expect(linkedOptionsInBody({ title: "Shawl" })).toEqual([])
    expect(linkedOptionsInBody(null)).toEqual([])
  })
})

describe("linkedOptionProblems", () => {
  it("accepts shared values and the partner's own colour", () => {
    expect(
      linkedOptionProblems(
        [{ id: "opt_colour", value_ids: ["optval_ivory", "optval_mine"] }],
        [COLOUR],
        "pt_me"
      )
    ).toEqual([])
  })

  it("refuses an option that is not shared (another product's own option)", () => {
    expect(
      linkedOptionProblems([{ id: "opt_someones", value_ids: ["optval_s"] }], [SOMEONES], "pt_me")
    ).toEqual(["Option opt_someones is not a shared option."])
    expect(
      linkedOptionProblems([{ id: "opt_missing", value_ids: ["x"] }], [], "pt_me")
    ).toHaveLength(1)
  })

  it("refuses a link with no value_ids: core would link EVERY value", () => {
    expect(
      linkedOptionProblems([{ id: "opt_colour", value_ids: undefined }], [COLOUR], "pt_me")
    ).toEqual(["Pick at least one Colour value."])
    expect(
      linkedOptionProblems([{ id: "opt_colour", value_ids: [] }], [COLOUR], "pt_me")
    ).toEqual(["Pick at least one Colour value."])
  })

  it("refuses another partner's own colour and a value from elsewhere", () => {
    expect(
      linkedOptionProblems(
        [{ id: "opt_colour", value_ids: ["optval_theirs", "optval_s"] }],
        [COLOUR],
        "pt_me"
      )
    ).toEqual(["Colour has no value optval_theirs.", "Colour has no value optval_s."])
  })
})
