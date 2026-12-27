import {
  fileTypeFromMime,
  parseAttachedTo,
  partnerFolderSlug,
  partnerMediaFilters,
} from "../partner-media"

describe("partnerMediaFilters (#3062 slice 5)", () => {
  it("always scopes to the caller", () => {
    expect(partnerMediaFilters("partner_A")).toEqual({ partner_id: "partner_A" })
  })

  it("a query value can never widen the list to another partner", () => {
    const f = partnerMediaFilters("partner_A", { partner_id: "partner_B", q: "x" } as any)
    expect(f.partner_id).toBe("partner_A")
  })

  it("narrows by folder, root, type, dates and text", () => {
    const f = partnerMediaFilters("p", {
      folder_id: "fold_1",
      file_type: "image",
      created_after: "2026-12-01",
      created_before: "2026-12-31",
      q: "kantha",
    })
    expect(f).toMatchObject({ partner_id: "p", folder_id: "fold_1", file_type: "image" })
    expect(f.created_at.$gte).toEqual(new Date("2026-12-01"))
    expect(f.created_at.$lte).toEqual(new Date("2026-12-31"))
    expect(f.$or).toHaveLength(3)
    expect(partnerMediaFilters("p", { folder_id: "root" }).folder_id).toBeNull()
  })

  it("ignores an unknown file type and bad dates", () => {
    const f = partnerMediaFilters("p", { file_type: "exe", created_after: "nope" })
    expect(f).toEqual({ partner_id: "p" })
  })

  it("refuses without a partner", () => {
    expect(() => partnerMediaFilters("")).toThrow(/Partner authentication/)
  })
})

describe("helpers", () => {
  it("files a MIME type like the admin upload does", () => {
    expect(fileTypeFromMime("image/jpeg")).toBe("image")
    expect(fileTypeFromMime("video/mp4")).toBe("video")
    expect(fileTypeFromMime("application/pdf")).toBe("document")
    expect(fileTypeFromMime("application/zip")).toBe("archive")
    expect(fileTypeFromMime("application/octet-stream")).toBe("other")
  })

  it("makes folder slugs unique per partner", () => {
    expect(partnerFolderSlug("01K5RM4ZQ0M2HMWQ120QMSX7AM", "Oshen Tops / Dec", "a1b2c3")).toBe("p-0qmsx7am-oshen-tops-dec-a1b2c3")
    expect(partnerFolderSlug("partner_x", "", "zz")).toBe("p-artner_x-folder-zz")
  })

  it("parses attached_to", () => {
    expect(parseAttachedTo("design:des_1")).toEqual({ target_type: "design", target_id: "des_1" })
    expect(parseAttachedTo("production_run:prun_1")).toEqual({ target_type: "production_run", target_id: "prun_1" })
    expect(parseAttachedTo("order:1")).toBeNull()
    expect(parseAttachedTo("")).toBeNull()
  })
})
