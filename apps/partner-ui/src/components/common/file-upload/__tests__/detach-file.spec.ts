import { describe, expect, it } from "vitest"

import { DETACH_MAX_BYTES, detachFile } from "../detach-file"

describe("detachFile", () => {
  it("returns a separate file holding the same bytes, name, type and date", async () => {
    const picked = new File([new Uint8Array([1, 2, 3, 4])], "IMG_0791.jpeg", {
      type: "image/jpeg",
      lastModified: 1_700_000_000_000,
    })

    const copy = await detachFile(picked)

    expect(copy).not.toBe(picked)
    expect(copy.name).toBe("IMG_0791.jpeg")
    expect(copy.type).toBe("image/jpeg")
    expect(copy.lastModified).toBe(1_700_000_000_000)
    expect(Array.from(new Uint8Array(await copy.arrayBuffer()))).toEqual([1, 2, 3, 4])
  })

  it("keeps its bytes after the picked file can no longer be read", async () => {
    const picked = new File([new Uint8Array([9, 8, 7])], "a.png", { type: "image/png" })
    const copy = await detachFile(picked)

    // What Safari does once the input is cleared: the picked file reads empty.
    Object.defineProperty(picked, "arrayBuffer", {
      value: async () => new ArrayBuffer(0),
    })

    expect(copy.size).toBe(3)
    expect(Array.from(new Uint8Array(await copy.arrayBuffer()))).toEqual([9, 8, 7])
  })

  it("hands back the picked file when its bytes cannot be read", async () => {
    const picked = new File([new Uint8Array([1])], "a.png", { type: "image/png" })
    Object.defineProperty(picked, "arrayBuffer", {
      value: async () => {
        throw new Error("unreadable")
      },
    })

    expect(await detachFile(picked)).toBe(picked)
  })

  it("leaves a very large file as it is", async () => {
    const picked = new File([new Uint8Array([1])], "film.mp4", { type: "video/mp4" })
    Object.defineProperty(picked, "size", { value: DETACH_MAX_BYTES + 1 })

    expect(await detachFile(picked)).toBe(picked)
  })
})
