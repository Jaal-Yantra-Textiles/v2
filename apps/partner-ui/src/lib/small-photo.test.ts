import { describe, expect, it } from "vitest"

import { smallPhoto } from "./small-photo"

const HOST = "https://automatic.jaalyantra.com"

describe("smallPhoto", () => {
  it("asks our media host for a smaller copy, HEIC too, keeping the query", () => {
    expect(smallPhoto(`${HOST}/a/IMG 1.heic?v=2`, 480)).toBe(
      `${HOST}/cdn-cgi/image/width=480,fit=scale-down,quality=75,format=auto/a/IMG%201.heic?v=2`
    )
  })

  it("leaves every other address alone: another host, a drawing, one already resized, not a URL", () => {
    for (const url of [
      "https://files.example.com/a.jpg",
      "https://automatic.jaalyantra.com.example.com/a.jpg",
      `${HOST}/a.svg`,
      `${HOST}/cdn-cgi/image/width=1/a.jpg`,
      "/static/a.jpg",
      "",
    ]) {
      expect(smallPhoto(url, 960)).toBe(url)
    }
  })
})
