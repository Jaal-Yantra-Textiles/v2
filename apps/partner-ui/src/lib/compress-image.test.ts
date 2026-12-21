import { describe, expect, it } from "vitest"

import {
  fitWithin,
  jpegName,
  pickLimitFor,
  prepareForUpload,
  shouldShrink,
  shrinkPhoto,
} from "./compress-image"

describe("fitWithin", () => {
  it("brings a phone photo down to 2400 on its longest edge, keeping its shape", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 2400, height: 1800 })
    expect(fitWithin(3000, 4000)).toEqual({ width: 1800, height: 2400 })
  })

  it("never makes a small photo bigger", () => {
    expect(fitWithin(1200, 800)).toEqual({ width: 1200, height: 800 })
    expect(fitWithin(2400, 2400)).toEqual({ width: 2400, height: 2400 })
  })

  it("keeps at least one pixel on a very thin image", () => {
    expect(fitWithin(24000, 2)).toEqual({ width: 2400, height: 1 })
  })
})

describe("shouldShrink", () => {
  it("shrinks a large JPEG or WebP photo", () => {
    expect(shouldShrink({ type: "image/jpeg", size: 9.2 * 1024 * 1024 })).toBe(true)
    expect(shouldShrink({ type: "image/webp", size: 3 * 1024 * 1024 })).toBe(true)
  })

  it("leaves a small photo, and formats that can be see-through or animated, alone", () => {
    expect(shouldShrink({ type: "image/jpeg", size: 300 * 1024 })).toBe(false)
    expect(shouldShrink({ type: "image/png", size: 9 * 1024 * 1024 })).toBe(false)
    expect(shouldShrink({ type: "image/gif", size: 9 * 1024 * 1024 })).toBe(false)
    expect(shouldShrink({ type: "", size: 9 * 1024 * 1024 })).toBe(false)
  })
})

describe("jpegName", () => {
  it("keeps a .jpg name and renames anything else", () => {
    expect(jpegName("IMG_1234.JPG")).toBe("IMG_1234.JPG")
    expect(jpegName("photo.final.webp")).toBe("photo.final.jpg")
    expect(jpegName("noextension")).toBe("noextension.jpg")
  })
})

describe("shrinkPhoto", () => {
  it("hands back the original file when the browser cannot redraw it", async () => {
    // No createImageBitmap / canvas in this test run: the photo must still go.
    const file = new File([new Uint8Array(1024 * 1024)], "big.jpg", { type: "image/jpeg" })
    await expect(shrinkPhoto(file)).resolves.toBe(file)
  })
})

describe("prepareForUpload", () => {
  it("refuses a file the server would refuse, in plain words that name the file", async () => {
    // A PNG is not redrawn, so an 11 MB one is still 11 MB.
    const file = new File([new Uint8Array(11 * 1024 * 1024)], "poster.png", { type: "image/png" })
    await expect(prepareForUpload(file)).rejects.toThrow(
      '"poster.png" is larger than 10 MB, so it cannot be uploaded.'
    )
  })

  it("passes a file under the limit through", async () => {
    const file = new File([new Uint8Array(2 * 1024 * 1024)], "ok.png", { type: "image/png" })
    await expect(prepareForUpload(file)).resolves.toBe(file)
  })
})

describe("pickLimitFor", () => {
  it("lets a big phone JPEG be picked, because it will be shrunk", () => {
    expect(pickLimitFor({ type: "image/jpeg" })).toBe(40 * 1024 * 1024)
    expect(pickLimitFor({ type: "image/webp" })).toBe(40 * 1024 * 1024)
  })

  it("keeps the 10 MB limit for files that are sent as they are", () => {
    expect(pickLimitFor({ type: "image/png" })).toBe(10 * 1024 * 1024)
    expect(pickLimitFor({ type: "image/gif" })).toBe(10 * 1024 * 1024)
  })
})
