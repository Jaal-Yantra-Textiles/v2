/**
 * #3068 slice 2 — the AI SDK call that replaced the Mastra `Agent`.
 *
 * Three things the old agents gave their callers, each pinned here:
 * instructions arrive as the system prompt, the message shapes callers already
 * send are accepted, and a rate limit still looks like a rate limit after the
 * AI SDK has finished retrying.
 */
const generateTextMock = jest.fn()

jest.mock("ai", () => ({
  ...jest.requireActual("ai"),
  generateText: (...args: any[]) => generateTextMock(...args),
}))

import { RetryError } from "ai"

import {
  generateAgentText,
  toModelMessages,
  unwrapRetryError,
} from "../generate-agent-text"

const MODEL: any = { modelId: "test-model" }

beforeEach(() => {
  generateTextMock.mockReset()
  generateTextMock.mockResolvedValue({ text: "hello" })
})

describe("generateAgentText", () => {
  it("sends the instructions as the system prompt, on the model it was given", async () => {
    const result = await generateAgentText({
      model: MODEL,
      instructions: "You are a design assistant",
      messages: [{ role: "user", content: "make a kurta" }],
    })

    expect(result.text).toBe("hello")
    expect(generateTextMock).toHaveBeenCalledTimes(1)
    expect(generateTextMock).toHaveBeenCalledWith({
      model: MODEL,
      system: "You are a design assistant",
      messages: [{ role: "user", content: "make a kurta" }],
    })
  })

  it("sends no tools and no schema — the answer is plain text", async () => {
    await generateAgentText({ model: MODEL, instructions: "x", messages: "hi" })

    const call = generateTextMock.mock.calls[0][0]
    expect(Object.keys(call).sort()).toEqual(["messages", "model", "system"])
  })

  it("rethrows the provider's error, not the AI SDK retry wrapper", async () => {
    const providerError: any = new Error("Too Many Requests")
    providerError.statusCode = 429
    providerError.responseBody = '{"error":"rate-limited upstream"}'
    generateTextMock.mockRejectedValue(
      new RetryError({
        message: "Failed after 3 attempts. Last error: Too Many Requests",
        reason: "maxRetriesExceeded",
        errors: [new Error("first"), providerError],
      })
    )

    const caught: any = await generateAgentText({
      model: MODEL,
      instructions: "x",
      messages: "hi",
    }).catch((e) => e)

    expect(caught).toBe(providerError)
    expect(caught.statusCode).toBe(429)
    expect(caught.responseBody).toContain("rate-limited")
  })

  it("leaves any other error alone", async () => {
    const boom = new Error("boom")
    generateTextMock.mockRejectedValue(boom)

    await expect(
      generateAgentText({ model: MODEL, instructions: "x", messages: "hi" })
    ).rejects.toBe(boom)
  })
})

describe("toModelMessages", () => {
  it("turns a bare string into one user message", () => {
    expect(toModelMessages("summarise this")).toEqual([
      { role: "user", content: "summarise this" },
    ])
  })

  it("wraps a single message in a list", () => {
    expect(
      toModelMessages({ role: "user", content: [{ type: "text", text: "a" }] })
    ).toEqual([{ role: "user", content: [{ type: "text", text: "a" }] }])
  })

  it("renames an image part's mimeType to mediaType and keeps the image", () => {
    const [message] = toModelMessages([
      {
        role: "user",
        content: [
          { type: "image", image: "data:image/png;base64,AAAA", mimeType: "image/png" },
          { type: "text", text: "what is this?" },
        ],
      },
    ])

    expect(message.content).toEqual([
      { type: "image", image: "data:image/png;base64,AAAA", mediaType: "image/png" },
      { type: "text", text: "what is this?" },
    ])
  })

  it("does not overwrite a mediaType the caller already set", () => {
    const [message] = toModelMessages([
      {
        role: "user",
        content: [
          { type: "image", image: "x", mimeType: "image/png", mediaType: "image/webp" },
        ],
      },
    ])

    expect(message.content).toEqual([
      { type: "image", image: "x", mediaType: "image/webp" },
    ])
  })
})

describe("unwrapRetryError", () => {
  it("returns a non-retry error unchanged", () => {
    const e = new Error("plain")
    expect(unwrapRetryError(e)).toBe(e)
    expect(unwrapRetryError("text")).toBe("text")
    expect(unwrapRetryError(undefined)).toBeUndefined()
  })
})
