import { STORE_MEDIA_MAX_FILES, assertStoreImages, importedFileName } from "../store-media-rules"

const img = (filename: string, mimeType = "image/jpeg") => ({ filename, mimeType })

describe("store media rules", () => {
  it("takes web images only, and names what it refused", () => {
    expect(() => assertStoreImages([img("a.jpg"), img("b.png", "image/png"), img("c.webp", "image/webp"), img("d.gif", "image/gif")])).not.toThrow()
    for (const bad of ["image/svg+xml", "text/html", "application/pdf", "image/jpeg; charset=x", "", "image/heic"]) {
      expect(() => assertStoreImages([img("a.jpg"), img("evil.svg", bad)])).toThrow(/evil\.svg/)
    }
  })

  it("refuses an empty upload and too many files", () => {
    expect(() => assertStoreImages([])).toThrow(/No files/)
    const many = Array.from({ length: STORE_MEDIA_MAX_FILES + 1 }, (_, i) => img(`${i}.jpg`))
    expect(() => assertStoreImages(many)).toThrow(/Too many/)
    expect(() => assertStoreImages(many.slice(1))).not.toThrow()
  })

  it("names an imported picture from the address, the given name, or 'image'", () => {
    expect(importedFileName("https://cdn.example.com/a/b/Hero%20Banner.JPG?w=1200", "image/jpeg")).toBe("Hero Banner.JPG")
    expect(importedFileName("https://cdn.example.com/photo/12345", "image/webp")).toBe("12345.webp")
    expect(importedFileName("https://cdn.example.com/", "image/png")).toBe("image.png")
    expect(importedFileName("https://cdn.example.com/x.png", "image/jpeg", "home-banner")).toBe("home-banner.jpg")
    expect(importedFileName("not a url", "image/gif")).toBe("image.gif")
  })

  it("never lets a path or markup into the file name", () => {
    const name = importedFileName("https://cdn.example.com/x.png", "image/png", "../../etc/passwd<script>")
    expect(name).not.toMatch(/[\/<>]/)
    expect(name).toMatch(/\.png$/)
    expect(importedFileName("https://cdn.example.com/%2e%2e%2f%2e%2e%2fsecret", "image/png")).not.toMatch(/\//)
    expect(importedFileName("https://x.example/a.png", "image/png", "a".repeat(500)).length).toBeLessThanOrEqual(84)
  })
})
