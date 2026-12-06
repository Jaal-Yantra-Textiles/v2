import { clampSeoMetadata, seoMetadataSchema } from "../seo-metadata"

describe("clampSeoMetadata", () => {
  it("cuts over-long fields at a word and then passes the schema", () => {
    const out = clampSeoMetadata({
      meta_title: "Hand-Stitched Indigo Cotton Aprons from Dharamshala Makers",
      meta_description: "x ".repeat(100),
      meta_keywords: "aprons, canvas",
      og_title: 42,
      unknown_key: "dropped",
    })!
    expect(out.meta_title.length).toBeLessThanOrEqual(40)
    expect(out.meta_title).toBe("Hand-Stitched Indigo Cotton Aprons from")
    expect(out).not.toHaveProperty("og_title")
    expect(out).not.toHaveProperty("unknown_key")
    expect(seoMetadataSchema.safeParse(out).success).toBe(true)
  })

  it.each([null, "text", {}, { meta_title: "a", meta_description: "b" }])(
    "returns null without the three required fields (%p)",
    (raw) => {
      expect(clampSeoMetadata(raw)).toBeNull()
    }
  )
})
