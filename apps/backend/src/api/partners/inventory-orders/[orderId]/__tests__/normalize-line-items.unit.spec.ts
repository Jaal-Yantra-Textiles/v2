import { normalizeLineInventoryItems } from "../normalize-line-items"

describe("normalizeLineInventoryItems — the apps decode raw_materials as a list", () => {
  it("turns the 1:1 raw_materials OBJECT into a one-element array (the prod shape that broke Android)", () => {
    const out = normalizeLineInventoryItems([
      { id: "iitem_1", title: "Matka Kethia", raw_materials: { id: "rm_1", name: "Matka Kethia 4-Ply Munga" } },
    ])
    expect(out).toEqual([
      { id: "iitem_1", title: "Matka Kethia", raw_materials: [{ id: "rm_1", name: "Matka Kethia 4-Ply Munga" }] },
    ])
  })

  it("keeps an array, turns null/absent into [], and wraps a single item", () => {
    expect(normalizeLineInventoryItems([{ id: "a", raw_materials: [{ id: "r" }] }])[0].raw_materials).toEqual([{ id: "r" }])
    expect(normalizeLineInventoryItems([{ id: "b", raw_materials: null }])[0].raw_materials).toEqual([])
    expect(normalizeLineInventoryItems([{ id: "c" }])[0].raw_materials).toEqual([])
    expect(normalizeLineInventoryItems({ id: "d" })).toEqual([{ id: "d", raw_materials: [] }])
    expect(normalizeLineInventoryItems(null)).toEqual([])
  })
})
