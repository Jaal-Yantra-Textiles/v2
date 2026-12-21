import { describe, expect, it, vi } from "vitest"

import { uploadPendingMedia } from "./product-media-upload"

const photo = (name: string) => new File(["x"], name, { type: "image/jpeg" })

type Stored = Array<{ url?: string | null }>

const deps = (
  over: {
    prepare?: (file: File) => Promise<File>
    send?: (file: File) => Promise<Stored>
  } = {}
) => ({
  prepare: vi.fn(over.prepare ?? (async (f: File) => f)),
  send: vi.fn(
    over.send ??
      (async (f: File): Promise<Stored> => [{ url: `https://cdn.test/${f.name}` }])
  ),
  sent: new WeakMap<File, string>(),
})

describe("uploadPendingMedia (product Edit media form)", () => {
  it("shrinks each new photo, sends it on its own, and keeps the order", async () => {
    const a = photo("a.jpg")
    const b = photo("b.jpg")
    const small = photo("a-small.jpg")
    const d = deps({ prepare: async (f) => (f === a ? small : f) })
    const progress = vi.fn()

    const out = await uploadPendingMedia(
      [
        { id: "old", url: "https://cdn.test/old.jpg", isThumbnail: true },
        { url: "blob:a", file: a, isThumbnail: false },
        { url: "blob:b", file: b, isThumbnail: false },
      ],
      { ...d, onProgress: progress }
    )

    // What is sent is the SHRUNK file, one per request.
    expect(d.send.mock.calls.map((c) => c[0])).toEqual([small, b])
    expect(out.map((m) => m.url)).toEqual([
      "https://cdn.test/old.jpg",
      "https://cdn.test/a-small.jpg",
      "https://cdn.test/b.jpg",
    ])
    // The photo already on the product is untouched.
    expect(out[0]).toEqual({ id: "old", url: "https://cdn.test/old.jpg", isThumbnail: true })
    expect(progress.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ])
  })

  it("sends nothing and reports nothing when no photo was added", async () => {
    const d = deps()
    const progress = vi.fn()
    const media = [{ id: "old", url: "https://cdn.test/old.jpg" }]

    expect(await uploadPendingMedia(media, { ...d, onProgress: progress })).toEqual(media)
    expect(d.send).not.toHaveBeenCalled()
    expect(progress).not.toHaveBeenCalled()
  })

  it("stops at the first failure, and a second try does not send again what already went up", async () => {
    const a = photo("a.jpg")
    const b = photo("b.jpg")
    const c = photo("c.jpg")
    const media = [
      { url: "blob:a", file: a },
      { url: "blob:b", file: b },
      { url: "blob:c", file: c },
    ]
    let failB = true
    const d = deps({
      send: async (f) => {
        if (f === b && failB) throw new Error("network")
        return [{ url: `https://cdn.test/${f.name}` }]
      },
    })

    await expect(uploadPendingMedia(media, d)).rejects.toThrow("network")
    // c was never tried.
    expect(d.send.mock.calls.map((x) => x[0].name)).toEqual(["a.jpg", "b.jpg"])

    failB = false
    const progress = vi.fn()
    const out = await uploadPendingMedia(media, { ...d, onProgress: progress })

    // a is not sent a second time; only b and c go.
    expect(d.send.mock.calls.map((x) => x[0].name)).toEqual(["a.jpg", "b.jpg", "b.jpg", "c.jpg"])
    expect(out.map((m) => m.url)).toEqual([
      "https://cdn.test/a.jpg",
      "https://cdn.test/b.jpg",
      "https://cdn.test/c.jpg",
    ])
    expect(progress.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ])
  })

  it("a photo that is too large is refused before anything is sent for it", async () => {
    const big = photo("big.png")
    const d = deps({
      prepare: async () => {
        throw new Error('"big.png" is larger than 10 MB')
      },
    })

    await expect(uploadPendingMedia([{ url: "blob:big", file: big }], d)).rejects.toThrow("larger than 10 MB")
    expect(d.send).not.toHaveBeenCalled()
  })

  it("refuses an answer that does not name exactly one stored photo", async () => {
    const a = photo("a.jpg")
    for (const answer of [[], [{ url: "" }], [{ url: "x" }, { url: "y" }]]) {
      const d = deps({ send: async () => answer })
      await expect(uploadPendingMedia([{ url: "blob:a", file: a }], d)).rejects.toThrow("could not be uploaded")
      expect(d.sent.has(a)).toBe(false)
    }
  })
})
