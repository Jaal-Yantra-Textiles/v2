import {
  STORE_MEDIA_MAX_FILES,
  STORE_MEDIA_MAX_INLINE_BYTES,
  assertStoreImages,
  decodeStoreImage,
  importedFileName,
} from "../store-media-rules"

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

describe("a picture sent as base64", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")

  it("knows what it is by its bytes, with or without a data: address", () => {
    const b64 = png.toString("base64")
    expect(decodeStoreImage(b64)).toEqual({ mimeType: "image/png", content: b64 })
    // The type claimed in the address is not believed.
    expect(decodeStoreImage(`data:image/svg+xml;base64,${b64}`).mimeType).toBe("image/png")
    const pad = Buffer.alloc(12)
    expect(decodeStoreImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), pad]).toString("base64")).mimeType).toBe("image/jpeg")
    expect(decodeStoreImage(Buffer.concat([Buffer.from("GIF89a"), pad]).toString("base64")).mimeType).toBe("image/gif")
    expect(decodeStoreImage(Buffer.from("RIFF0000WEBPVP8 ").toString("base64")).mimeType).toBe("image/webp")
  })

  it("🔴 refuses markup, a cut-off string and a picture that is too big", () => {
    expect(() => decodeStoreImage(Buffer.from("<svg onload=alert(1)></svg>").toString("base64"))).toThrow(/none of those/)
    expect(() => decodeStoreImage(png.toString("base64").slice(0, 41))).toThrow(/not complete base64/)
    expect(() => decodeStoreImage("not base64 at all!!!")).toThrow(/not complete base64/)
    expect(() => decodeStoreImage(png.toString("base64").replace("A", "!"))).toThrow(/not complete base64/)
    // The largest one allowed is taken whole.
    const full = Buffer.concat([png, Buffer.alloc(STORE_MEDIA_MAX_INLINE_BYTES - png.length)]).toString("base64")
    expect(decodeStoreImage(full).content.length).toBe(full.length)
    const big = Buffer.concat([png, Buffer.alloc(STORE_MEDIA_MAX_INLINE_BYTES)])
    expect(() => decodeStoreImage(big.toString("base64"))).toThrow(/5 MB at most/)
  })
})
