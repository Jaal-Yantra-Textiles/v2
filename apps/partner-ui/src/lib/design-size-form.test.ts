import { describe, expect, it } from "vitest"

import { type SizesForm, changesOld, fingerprint, hasMeasurement, problems, readNumber, toForm, toSizeSets } from "./design-size-form"

const edit = (form: SizesForm, change: (f: SizesForm) => void): SizesForm => {
  const next = structuredClone(form)
  change(next)
  return next
}

describe("opening the sizes", () => {
  it("keeps every measurement, also ones it has no word for, in one line-up for all sizes", () => {
    const form = toForm({ size_sets: [{ size_label: "M", measurements: { chest: 96, "cuff.left": 9 } }, { size_label: "L", measurements: { length: 70 } }] }, "Note")
    expect(form.measurements).toEqual(["chest", "cuff.left", "length"])
    expect(form.sizes).toEqual([
      { was: "M", name: "M", values: ["96", "9", ""] },
      { was: "L", name: "L", values: ["", "", "70"] },
    ])
    expect(problems(form, form)).toEqual([])
    expect(toSizeSets(form)).toEqual([
      { size_label: "M", measurements: { chest: 96, "cuff.left": 9 } },
      { size_label: "L", measurements: { length: 70 } },
    ])
  })

  it("reads the older map of sizes, with text, nothing and nested values", () => {
    const form = toForm({ custom_sizes: { M: { chest: "96", length: "38 in", hip: null, extra: { a: 1 } }, "One size": "fits all", XL: null } }, "Note")
    expect(form.measurements).toEqual(["chest", "length", "hip", "extra", "Note"])
    expect(form.sizes.map((s) => s.values)).toEqual([
      ["96", "38 in", "", '{"a":1}', ""],
      ["", "", "", "", "fits all"],
      ["", "", "", "", ""],
    ])
    // Text the server cannot keep is said, never dropped.
    expect(problems(form, form).map((p) => [p.size, p.what, p.text])).toEqual([
      [0, "oldText", "38 in"],
      [0, "oldText", '{"a":1}'],
      [1, "oldText", "fits all"],
    ])
  })

  it("starts a design with no sizes with two boxes and no size", () => {
    for (const design of [{}, null, { size_sets: [] }, { custom_sizes: {} }]) {
      expect(toForm(design, "Note")).toEqual({ measurements: ["chest", "length"], sizes: [] })
    }
  })
})

it("reads numbers with a point or a comma, and nothing that only looks like one", () => {
  expect(["96", " 96.5 ", "96,5", ".5", "0"].map(readNumber)).toEqual([96, 96.5, 96.5, 0.5, 0])
  for (const bad of ["", "38 in", "-3", "1,234.5", "1.2.3", "96-98", "1e3", "Infinity", "0x10"]) expect(readNumber(bad)).toBeNull()
})

describe("what stops a save", () => {
  const start = toForm({ size_sets: [{ size_label: "M", measurements: { chest: 96 } }] }, "Note")
  it("is an empty name, the same name twice in any case, or a value that is no number", () => {
    const form = edit(start, (f) => {
      f.sizes.push({ was: null, name: " m ", values: ["wide"] }, { was: null, name: "  ", values: [""] })
    })
    expect(problems(form, start)).toEqual([
      { size: 1, what: "nameTwice" },
      { size: 1, value: 0, what: "number" },
      { size: 2, what: "nameEmpty" },
    ])
  })
  it("calls a slip a slip, not old text", () => {
    expect(problems(edit(start, (f) => void (f.sizes[0].values[0] = "9b")), start)).toEqual([{ size: 0, value: 0, what: "number" }])
  })
  it("sends names trimmed and leaves empty boxes out", () => {
    const form = edit(start, (f) => {
      f.sizes[0] = { was: "M", name: " Medium ", values: ["96,5"] }
      f.sizes.push({ was: null, name: "L", values: [" "] })
    })
    expect(toSizeSets(form)).toEqual([{ size_label: "Medium", measurements: { chest: 96.5 } }, { size_label: "L", measurements: {} }])
  })
  it("knows a measurement by name whatever its case", () => {
    expect(hasMeasurement(["Chest"], " chest ")).toBe(true)
    expect(hasMeasurement(["Chest"], "hip")).toBe(false)
  })
})

it("sees that someone else changed the sizes, not that they came in another order", () => {
  const a = { size_label: "M", measurements: { chest: 96, hip: 100 } }
  const b = { size_label: "L", measurements: { chest: 102 } }
  const print = fingerprint({ size_sets: [a, b] })
  expect(fingerprint({ size_sets: [b, { ...a, measurements: { hip: 100, chest: 96 } }], updated_at: "later" } as any)).toBe(print)
  expect(fingerprint({ custom_sizes: { L: { chest: 102 }, M: { chest: "96", hip: 100, sleeve: null } } })).toBe(print)
  expect(fingerprint({ size_sets: [a] })).not.toBe(print)
  expect(fingerprint({ size_sets: [{ ...a, measurements: { chest: 97, hip: 100 } }, b] })).not.toBe(print)
  expect(fingerprint({})).toBe("[]")
})

it("tells a change to an old size from a new size beside it", () => {
  const start = toForm({ size_sets: [{ size_label: "M", measurements: { chest: 96 } }] }, "Note")
  expect(changesOld(start, start)).toBe(false)
  expect(changesOld(edit(start, (f) => void f.sizes.push({ was: null, name: "L", values: ["1"] })), start)).toBe(false)
  expect(changesOld(edit(start, (f) => void f.measurements.push("hip")), start)).toBe(false)
  expect(changesOld(edit(start, (f) => void (f.sizes[0].name = "Medium")), start)).toBe(true)
  expect(changesOld(edit(start, (f) => void (f.sizes[0].values[0] = "97")), start)).toBe(true)
  expect(changesOld(edit(start, (f) => void (f.sizes = [])), start)).toBe(true)
})
