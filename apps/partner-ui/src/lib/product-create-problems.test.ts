import { describe, expect, it } from "vitest"

import {
  flattenFormErrors,
  listFormProblems,
  problemLine,
  stepForPath,
} from "./product-create-problems"

// The shapes react-hook-form hands back: a FieldError leaf carries `type`,
// `message` and a `ref` to the DOM node; arrays are sparse.
const leaf = (message?: string) => ({ type: "custom", message, ref: { name: "x" } })

describe("listFormProblems: a failed form check names the field and the step", () => {
  it("a stock number that is not whole, on the Variants step", () => {
    const errors = {
      variants: [{ stock_quantity: leaf("The value must be a whole number.") }],
    }
    const [p] = listFormProblems(errors)
    expect(p).toMatchObject({
      path: "variants.0.stock_quantity",
      step: "variants",
      field: "Stock",
      row: 1,
      message: "The value must be a whole number.",
    })
    expect(problemLine(p)).toBe("Stock (row 1): The value must be a whole number.")
  })

  it("an option left without values, on the Options step (the second row)", () => {
    const errors = { options: [undefined, { values: leaf("Too small") }] }
    expect(listFormProblems(errors)).toEqual([
      { path: "options.1.values", step: "options", field: "Option values", row: 2, message: "Too small" },
    ])
  })

  it("no variant picked: the array's own error, with a sentence instead of a code", () => {
    const errors = { variants: { root: { type: "custom", message: "invalid_length" } } }
    expect(listFormProblems(errors)).toEqual([
      { path: "variants", step: "variants", field: "Variants", row: undefined, message: "Pick at least one variant to create." },
    ])
  })

  it("a kit row and a price, each on its own step", () => {
    const errors = {
      variants: [
        {
          prices: { inr: leaf("The value must be a positive number.") },
          inventory: [{ required_quantity: leaf("The value must be a whole number.") }],
        },
      ],
    }
    const problems = listFormProblems(errors)
    expect(problems.map((p) => [p.step, p.field])).toEqual([
      ["variants", "Price INR"],
      ["inventory", "Kit item quantity"],
    ])
  })

  it("lists earlier steps first, whatever order the errors come in", () => {
    const errors = {
      variants: [{ sku: leaf("SKU must be unique.") }],
      collection_id: leaf("Invalid"),
      title: leaf(""),
    }
    const problems = listFormProblems(errors)
    expect(problems.map((p) => p.step)).toEqual(["details", "organize", "variants"])
    // A field with no message still gets a line: never an empty one.
    expect(problemLine(problems[0])).toBe("Title is not filled in correctly.")
    expect(problemLine(problems[1])).toBe("Collection: Invalid")
  })

  it("a field it has no name for is still listed, never dropped", () => {
    const [p] = listFormProblems({ additional_data: { some_thing: leaf("Bad") } })
    expect(p).toMatchObject({ path: "additional_data.some_thing", step: "organize", field: "Additional data" })
  })

  it("no errors, no problems", () => {
    expect(listFormProblems({})).toEqual([])
    expect(listFormProblems(undefined)).toEqual([])
  })
})

describe("flattenFormErrors", () => {
  it("does not walk into the DOM ref react-hook-form keeps on an error", () => {
    const cyclic: any = { type: "x", message: "m" }
    cyclic.ref = { parent: cyclic }
    expect(flattenFormErrors({ title: cyclic })).toEqual([{ path: "title", message: "m" }])
  })
})

describe("stepForPath", () => {
  it.each([
    ["title", "details"],
    ["media.0.url", "details"],
    ["shipping_profile_id", "organize"],
    ["options.0.title", "options"],
    ["variants.2.stock_quantity", "variants"],
    ["variants.2.inventory.0.inventory_item_id", "inventory"],
  ])("%s is on %s", (path, step) => {
    expect(stepForPath(path)).toBe(step)
  })
})
