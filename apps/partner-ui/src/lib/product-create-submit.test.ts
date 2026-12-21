import { describe, expect, it, vi } from "vitest"

import {
  createSingleFlight,
  runCreateSubmit,
  uploadOneByOne,
  type SubmitStage,
} from "./product-create-submit"

const deferred = <T>() => {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe("runCreateSubmit: a save never ends silently", () => {
  it("is busy from the first moment of the photo upload, not only for the create call", async () => {
    const upload = deferred<string[]>()
    const stages: (SubmitStage | null)[] = []
    const create = vi.fn(async () => ({ id: "prod_1" }))

    const run = runCreateSubmit({
      upload: () => upload.promise,
      build: (files) => ({ files }),
      create,
      onStage: (s) => stages.push(s),
      onError: vi.fn(),
    })

    // The upload is still on the wire: the form must already know it is saving.
    expect(stages).toEqual(["upload"])
    expect(create).not.toHaveBeenCalled()

    upload.resolve(["a.jpg"])
    await expect(run).resolves.toEqual({ id: "prod_1" })
    expect(create).toHaveBeenCalledWith({ files: ["a.jpg"] })
    expect(stages).toEqual(["upload", "prepare", "create", null])
  })

  it("an error thrown AFTER the upload and before the create is reported, not swallowed", async () => {
    const onError = vi.fn()
    const create = vi.fn()
    const stages: (SubmitStage | null)[] = []

    const run = runCreateSubmit({
      upload: async () => ["a.jpg"],
      build: () => {
        throw new TypeError("Cannot read properties of undefined (reading 'map')")
      },
      create,
      onStage: (s) => stages.push(s),
      onError,
    })

    // It must not reject: react-hook-form's handleSubmit shows nothing for that.
    await expect(run).resolves.toBeUndefined()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0][0]).toBe("prepare")
    expect(onError.mock.calls[0][1]).toBeInstanceOf(TypeError)
    expect(create).not.toHaveBeenCalled()
    // And the buttons are released, so the partner can try again.
    expect(stages[stages.length - 1]).toBeNull()
  })

  it("a failed upload is reported as an upload failure and nothing is created", async () => {
    const onError = vi.fn()
    const create = vi.fn()

    await runCreateSubmit({
      upload: async () => {
        throw new Error("Failed to fetch")
      },
      build: (files) => files,
      create,
      onError,
    })

    expect(onError).toHaveBeenCalledWith("upload", expect.any(Error))
    expect(create).not.toHaveBeenCalled()
  })

  it("a failed create and a failed follow-up are each reported with their own stage", async () => {
    const onError = vi.fn()
    await runCreateSubmit({
      build: () => ({}),
      create: async () => {
        throw new Error("Product with handle: x, already exists.")
      },
      onError,
    })
    expect(onError).toHaveBeenLastCalledWith("create", expect.any(Error))

    await runCreateSubmit({
      build: () => ({}),
      create: async () => ({ id: "prod_1" }),
      finish: () => {
        throw new Error("navigation failed")
      },
      onError,
    })
    expect(onError).toHaveBeenLastCalledWith("finish", expect.any(Error))
  })

  it("with no photos it goes straight to the create call", async () => {
    const stages: (SubmitStage | null)[] = []
    const result = await runCreateSubmit({
      build: (files: string[]) => ({ files }),
      create: async (p) => p,
      onStage: (s) => stages.push(s),
      onError: vi.fn(),
    })
    expect(result).toEqual({ files: [] })
    expect(stages).toEqual(["prepare", "create", null])
  })
})

describe("createSingleFlight: a second press does not save twice", () => {
  it("ignores presses while a save is running, and accepts one after it ends", async () => {
    const guard = createSingleFlight()
    const upload = deferred<void>()
    const run = vi.fn(() => upload.promise)

    const first = guard(run)
    // Impatient presses while the photo is still uploading.
    await expect(guard(run)).resolves.toBe(false)
    await expect(guard(run)).resolves.toBe(false)
    expect(run).toHaveBeenCalledTimes(1)

    upload.resolve()
    await expect(first).resolves.toBe(true)

    await expect(guard(async () => {})).resolves.toBe(true)
  })

  it("is released when the save throws", async () => {
    const guard = createSingleFlight()
    await expect(
      guard(async () => {
        throw new Error("boom")
      })
    ).rejects.toThrow("boom")
    await expect(guard(async () => {})).resolves.toBe(true)
  })
})

describe("uploadOneByOne", () => {
  it("sends one photo per request, in order, and counts them", async () => {
    const inFlight: number[] = []
    let running = 0
    const progress: string[] = []

    const files = await uploadOneByOne(
      ["thumb", "b", "c"],
      async (name) => {
        running++
        inFlight.push(running)
        await Promise.resolve()
        running--
        return [`${name}.jpg`]
      },
      (done, total) => progress.push(`${done}/${total}`)
    )

    expect(files).toEqual(["thumb.jpg", "b.jpg", "c.jpg"])
    expect(Math.max(...inFlight)).toBe(1)
    expect(progress).toEqual(["0/3", "1/3", "2/3", "3/3"])
  })

  it("stops at the first photo that fails", async () => {
    const send = vi.fn(async (name: string) => {
      if (name === "b") {
        throw new Error("upload failed")
      }
      return [name]
    })
    await expect(uploadOneByOne(["a", "b", "c"], send)).rejects.toThrow("upload failed")
    expect(send).toHaveBeenCalledTimes(2)
  })
})
