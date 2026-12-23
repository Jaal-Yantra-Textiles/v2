import { moveMediaToFolder, planMediaMove } from "../media-move"
import { pageNumber } from "../../api/admin/medias/folders/route"

const files = [
  { id: "m1", folder_id: "f_src" },
  { id: "m2", folder_id: "f_src" },
  { id: "m3", folder_id: "f_other" },
  { id: "m4", folder_id: null },
  { id: "m5", folder_id: "f_dst" },
]
const names = new Map<string, string | null>([["f_src", "Assistant uploads"], ["f_other", "Other"]])
const plan = (media_ids: string[], from_folder_id?: string) =>
  planMediaMove({ target_folder_id: "f_dst", media_ids, from_folder_id, files, folder_names: names })

describe("planMediaMove", () => {
  it("says where each file comes from, with duplicates named once", () => {
    expect(plan(["m1", "m2", "m1", "m3", "m4"])).toEqual({
      ids: ["m1", "m2", "m3", "m4"],
      from: [
        { folder_id: "f_src", name: "Assistant uploads", count: 2 },
        { folder_id: "f_other", name: "Other", count: 1 },
        { folder_id: null, name: null, count: 1 },
      ],
    })
  })

  it("refuses the whole move instead of skipping", () => {
    expect(() => plan([])).toThrow("at least one")
    expect(() => plan(["m1", "nope"])).toThrow("Media file not found: nope")
    expect(() => plan(["m1", "m5"])).toThrow("Already in the target folder: m5")
    expect(() => plan(["m1", "m3"], "f_src")).toThrow("Not in folder f_src: m3")
    expect(() => plan(["m4"], "f_src")).toThrow("Not in folder f_src: m4") // no folder is not that folder
    expect(() => plan(["m5"], "f_dst")).toThrow("same folder")
    expect(plan(["m1", "m2"], "f_src").ids).toEqual(["m1", "m2"])
  })
})

/** In-memory media service over the same rows. */
function fakeScope() {
  const rows = files.map((f) => ({ ...f, file_path: `https://cdn/${f.id}.jpg` }))
  const updates: any[][] = []
  const media = {
    retrieveFolder: async (id: string) => {
      if (!["f_src", "f_dst", "f_other"].includes(id)) throw new Error("nope")
      return { id, name: id === "f_dst" ? "Weaver" : names.get(id) }
    },
    listMediaFiles: async (f: any) => rows.filter((r) => f.id.includes(r.id)).map((r) => ({ ...r })),
    listFolders: async (f: any) => f.id.map((id: string) => ({ id, name: names.get(id) ?? null })),
    listAlbumReviewAnswers: async (f: any) => (f.media_file_id.includes("m2") ? [{ id: "aans_1" }] : []),
    updateMediaFiles: async (list: any[]) => {
      updates.push(list)
      list.forEach((u) => Object.assign(rows.find((r) => r.id === u.id)!, u))
    },
    listAndCountMediaFiles: async (f: any) => [[], rows.filter((r) => r.folder_id === f.folder_id).length],
  }
  return { rows, updates, scope: { resolve: () => media } }
}

describe("moveMediaToFolder", () => {
  it("preview answers what would move and writes nothing", async () => {
    const { scope, rows, updates } = fakeScope()
    const out = await moveMediaToFolder(scope, { folder_id: "f_dst", media_ids: ["m1", "m2"], from_folder_id: "f_src", preview: true })
    expect(out).toEqual({
      preview: true,
      moved: 2,
      folder: { id: "f_dst", name: "Weaver", files: 3 },
      from: [{ folder_id: "f_src", name: "Assistant uploads", count: 2 }],
      review_answers_on_moved: 1,
    })
    expect(updates).toEqual([])
    expect(rows.find((r) => r.id === "m1")!.folder_id).toBe("f_src")
  })

  it("moves in one write and changes only the folder", async () => {
    const { scope, rows, updates } = fakeScope()
    const out = await moveMediaToFolder(scope, { folder_id: "f_dst", media_ids: ["m1", "m2"] })
    expect(out).toMatchObject({ preview: false, moved: 2, folder: { files: 3 } })
    expect(updates).toEqual([[{ id: "m1", folder_id: "f_dst" }, { id: "m2", folder_id: "f_dst" }]])
    expect(rows.find((r) => r.id === "m1")).toEqual({ id: "m1", folder_id: "f_dst", file_path: "https://cdn/m1.jpg" })
  })

  it("an unknown folder or a wrong source writes nothing", async () => {
    const { scope, updates } = fakeScope()
    await expect(moveMediaToFolder(scope, { folder_id: "f_missing", media_ids: ["m1"] })).rejects.toThrow("Folder f_missing not found")
    await expect(moveMediaToFolder(scope, { folder_id: "f_dst", media_ids: ["m1"], from_folder_id: "f_gone" })).rejects.toThrow("Folder f_gone not found")
    await expect(moveMediaToFolder(scope, { folder_id: "f_dst", media_ids: ["m1", "m3"], from_folder_id: "f_src" })).rejects.toThrow("Not in folder")
    expect(updates).toEqual([])
  })
})

describe("folder list paging", () => {
  it("keeps the old whole-list default and clamps what is asked", () => {
    expect(pageNumber(undefined, 1000, 1, 1000)).toBe(1000)
    expect(pageNumber("", 1000, 1, 1000)).toBe(1000)
    expect(pageNumber("abc", 1000, 1, 1000)).toBe(1000)
    expect(pageNumber("0", 1000, 1, 1000)).toBe(1)
    expect(pageNumber("20", 1000, 1, 1000)).toBe(20)
    expect(pageNumber("5000", 1000, 1, 1000)).toBe(1000)
    expect(pageNumber("0", 0, 0, 100)).toBe(0)
  })
})
