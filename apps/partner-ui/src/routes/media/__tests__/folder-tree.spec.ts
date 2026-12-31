import { describe, expect, it } from "vitest"

import { folderDestinations, folderLabel, folderTrail } from "../common/folder-tree"

const f = (id: string, name: string, parent_folder_id: string | null = null) => ({ id, name, parent_folder_id, path: "" })
const tree = [f("tops", "Tops"), f("dec", "Dec", "tops"), f("raw", "Raw", "dec"), f("bags", "Bags"), f("dec2", "Dec", "bags")]

describe("media folders", () => {
  it("the trail runs from the top down", () => {
    expect(folderTrail(tree, "raw").map((x) => x.id)).toEqual(["tops", "dec", "raw"])
    expect(folderTrail(tree, null)).toEqual([])
    expect(folderTrail(tree, "deleted")).toEqual([])
  })

  it("two folders with one name can be told apart", () => {
    expect([folderLabel(tree, "dec"), folderLabel(tree, "dec2")]).toEqual(["Tops › Dec", "Bags › Dec"])
  })

  it("a folder is never offered itself or a folder inside it", () => {
    expect(folderDestinations(tree, "tops").map((d) => d.value)).toEqual(["bags", "dec2"])
    expect(folderDestinations(tree).length).toBe(5)
  })

  it("a loop in the data ends instead of hanging", () => {
    const loop = [f("a", "A", "b"), f("b", "B", "a")]
    expect(folderTrail(loop, "a").map((x) => x.id)).toEqual(["b", "a"])
  })
})
