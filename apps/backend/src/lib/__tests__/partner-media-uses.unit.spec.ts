import { planFolderChange } from "../partner-media"
import { containsUrl, describeUses, mergeUses } from "../partner-media-uses"

const URL = "https://cdn.test/partners/a.jpg"

describe("containsUrl (#3116)", () => {
  it.each([
    ["a bare value", URL, true],
    ["deep in a theme", { hero: { slides: [{ image: URL }] } }, true],
    ["with a size on the end", { image: `${URL}?w=200` }, true],
    ["inside page text", `<img src="${URL}">`, true],
    ["a different, longer file", { image: `${URL}.webp` }, false],
    ["the longer file first, then this one", { a: `${URL}.webp`, b: URL }, true],
    ["another file", { image: "https://cdn.test/partners/b.jpg" }, false],
    ["nothing", null, false],
  ])("%s", (_, value, found) => {
    expect(containsUrl(value, URL)).toBe(found)
  })

  it("an empty address is never found", () => {
    expect(containsUrl("anything", "")).toBe(false)
  })
})

describe("mergeUses", () => {
  const names = new Map([["run_1", "Indigo stole"], ["des_1", "Indigo stole"]])

  it("a photo attached to a run is not listed again for the run's design", () => {
    const att = { target_type: "production_run", target_id: "run_1", metadata: { design_id: "des_1" } }
    expect(mergeUses([att], [{ id: "des_1", name: "Indigo stole" }], [], [], names)).toEqual([
      { type: "production_run", id: "run_1", name: "Indigo stole", attached: true },
    ])
  })

  it("a photo on a design without an attachment is a use of its own", () => {
    expect(mergeUses([], [{ id: "des_2", name: "Kantha top" }], [], [], names)).toEqual([
      { type: "design", id: "des_2", name: "Kantha top", attached: false },
    ])
  })
})

describe("describeUses", () => {
  it("names the places, and counts the ones left out", () => {
    const use = (i: number) => ({ type: "product" as const, id: `p${i}`, name: `Stole ${i}`, attached: false })
    expect(describeUses([{ type: "storefront", id: "w", name: "store design", attached: false }, use(1)])).toBe(
      'your online store (store design), product "Stole 1"'
    )
    expect(describeUses([1, 2, 3, 4, 5, 6, 7].map(use))).toMatch(/ and 2 more$/)
  })
})

describe("planFolderChange", () => {
  const tree = [
    { id: "tops", name: "Tops", path: "/Tops", level: 0, parent_folder_id: null },
    { id: "dec", name: "Dec", path: "/Tops/Dec", level: 1, parent_folder_id: "tops" },
    { id: "raw", name: "Raw", path: "/Tops/Dec/Raw", level: 2, parent_folder_id: "dec" },
    { id: "bags", name: "Bags", path: "/Bags", level: 0, parent_folder_id: null },
  ]
  const paths = (writes: any[]) => Object.fromEntries(writes.map((w) => [w.id, [w.path, w.level]]))

  it("a rename carries to every folder inside", () => {
    expect(paths(planFolderChange(tree, "tops", { name: "Blouses/2027" }))).toEqual({
      tops: ["/Blouses-2027", 0],
      dec: ["/Blouses-2027/Dec", 1],
      raw: ["/Blouses-2027/Dec/Raw", 2],
    })
  })

  it("a move carries to every folder inside; null is the top level", () => {
    expect(paths(planFolderChange(tree, "dec", { parent_folder_id: "bags" }))).toEqual({
      dec: ["/Bags/Dec", 1],
      raw: ["/Bags/Dec/Raw", 2],
    })
    expect(paths(planFolderChange(tree, "dec", { parent_folder_id: null }))).toEqual({
      dec: ["/Dec", 0],
      raw: ["/Dec/Raw", 1],
    })
  })

  it.each(["tops", "dec", "raw"])("refuses to put a folder inside itself (%s)", (into) => {
    expect(() => planFolderChange(tree, "tops", { parent_folder_id: into })).toThrow(/into itself/)
  })

  it("a parent outside the partner's own tree is not found", () => {
    expect(() => planFolderChange(tree, "dec", { parent_folder_id: "someone_elses" })).toThrow(/not found/)
  })
})
