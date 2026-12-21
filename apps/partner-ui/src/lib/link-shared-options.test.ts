import { describe, expect, it } from "vitest"

import { findSharedOption, linkSharedOptions } from "./link-shared-options"

const COLOUR = {
  id: "opt_colour",
  title: "Colour",
  values: [
    { id: "v_ivory", value: "Ivory" },
    { id: "v_rust", value: "Rust" },
  ],
}

describe("findSharedOption", () => {
  it("matches a title trimmed and case-blind, and never an empty one", () => {
    expect(findSharedOption(" colour ", [COLOUR])?.id).toBe("opt_colour")
    expect(findSharedOption("Fabric", [COLOUR])).toBeNull()
    expect(findSharedOption("", [COLOUR])).toBeNull()
  })
})

describe("linkSharedOptions", () => {
  it("links a shared option by id with ONLY the picked values", () => {
    const { options } = linkSharedOptions(
      [{ title: "Colour", values: ["Rust"] }],
      [],
      [COLOUR]
    )
    expect(options).toEqual([{ id: "opt_colour", value_ids: ["v_rust"] }])
  })

  it("leaves the partner's own option as title + values", () => {
    const { options } = linkSharedOptions(
      [{ title: "Fabric", values: ["Silk"] }],
      [],
      [COLOUR]
    )
    expect(options).toEqual([{ title: "Fabric", values: ["Silk"] }])
  })

  it("does not link when a value is not on the shared option (nothing dropped)", () => {
    const { options } = linkSharedOptions(
      [{ title: "Colour", values: ["Rust", "Neon"] }],
      [],
      [COLOUR]
    )
    expect(options).toEqual([{ title: "Colour", values: ["Rust", "Neon"] }])
  })

  it("renames variant keys and values to the shared spelling", () => {
    const { variants } = linkSharedOptions(
      [
        { title: "colour", values: ["ivory"] },
        { title: "Fabric", values: ["Silk"] },
      ],
      [{ title: "x", options: { colour: "ivory", Fabric: "Silk" } }],
      [COLOUR]
    )
    expect(variants[0].options).toEqual({ Colour: "Ivory", Fabric: "Silk" })
  })

  it("drops untitled placeholder options", () => {
    const { options } = linkSharedOptions(
      [{ title: "", values: [] }],
      [],
      [COLOUR]
    )
    expect(options).toEqual([])
  })
})
