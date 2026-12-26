/**
 * #3068 slice 2 — the Mistral image provider calls Mistral through the AI SDK
 * instead of a Mastra `Agent`. Same endpoint, same model, same key; and every
 * failure is still reported as a result the provider ladder can act on.
 */
const generateTextMock = jest.fn()
const createOpenAIMock = jest.fn()

// Loading Mastra from this provider is the regression this slice removes.
jest.mock("@mastra/core/agent", () => {
  throw new Error("mistral-flux must not load @mastra/core/agent")
})
jest.mock("ai", () => ({
  ...jest.requireActual("ai"),
  generateText: (...args: any[]) => generateTextMock(...args),
}))
jest.mock("@ai-sdk/openai", () => ({
  createOpenAI: (...args: any[]) => createOpenAIMock(...args),
}))

import { RetryError } from "ai"

import { MISTRAL_IMAGE_INSTRUCTIONS, generateWithMistralFlux } from "../mistral-flux"

const PREVIOUS_KEY = process.env.MISTRAL_API_KEY

beforeEach(() => {
  process.env.MISTRAL_API_KEY = "test-mistral-key"
  generateTextMock.mockReset()
  generateTextMock.mockResolvedValue({ text: "ok", toolCalls: [], toolResults: [] })
  createOpenAIMock.mockReset()
  createOpenAIMock.mockReturnValue({ chat: (id: string) => ({ mistralChatModel: id }) })
  jest.spyOn(console, "log").mockImplementation(() => {})
  jest.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
  if (PREVIOUS_KEY === undefined) delete process.env.MISTRAL_API_KEY
  else process.env.MISTRAL_API_KEY = PREVIOUS_KEY
})

describe("generateWithMistralFlux", () => {
  it("calls mistral-medium-latest on Mistral's own endpoint with the Mistral key", async () => {
    await generateWithMistralFlux("a red silk saree")

    expect(createOpenAIMock).toHaveBeenCalledWith({
      baseURL: "https://api.mistral.ai/v1",
      apiKey: "test-mistral-key",
    })
    const call = generateTextMock.mock.calls[0][0]
    expect(call.model).toEqual({ mistralChatModel: "mistral-medium-latest" })
    expect(call.system).toBe(MISTRAL_IMAGE_INSTRUCTIONS)
    expect(call.messages).toEqual([
      {
        role: "user",
        content: [{ type: "text", text: "You are to produce an image using a red silk saree" }],
      },
    ])
  })

  it("makes no call at all without a Mistral key (it must never fall back to another provider's key)", async () => {
    delete process.env.MISTRAL_API_KEY

    const result = await generateWithMistralFlux("a red silk saree")

    expect(createOpenAIMock).not.toHaveBeenCalled()
    expect(generateTextMock).not.toHaveBeenCalled()
    expect(result).toEqual({
      success: false,
      provider: "mistral",
      error: "MISTRAL_API_KEY is not set",
      errorCode: "UNKNOWN",
    })
  })

  it("reports no image when the answer carries no tool results", async () => {
    const result = await generateWithMistralFlux("a red silk saree")

    expect(result).toEqual({
      success: false,
      provider: "mistral",
      error: "No image generated in response",
      errorCode: "UNKNOWN",
    })
  })

  it("returns the image URL when a tool result carries one", async () => {
    generateTextMock.mockResolvedValue({
      text: "",
      toolCalls: [],
      toolResults: [
        { output: { error: "first tool failed" } },
        { output: { imageUrl: "https://files.example/img.png" } },
      ],
    })

    const result = await generateWithMistralFlux("a red silk saree")

    expect(result).toEqual({
      success: true,
      imageUrl: "https://files.example/img.png",
      provider: "mistral",
    })
  })

  it("reports a rate limit when Mistral answers 429, even after the AI SDK's retries", async () => {
    const providerError: any = new Error("Requests quota exceeded")
    providerError.statusCode = 429
    generateTextMock.mockRejectedValue(
      new RetryError({
        message: "Failed after 3 attempts. Last error: Requests quota exceeded",
        reason: "maxRetriesExceeded",
        errors: [providerError],
      })
    )

    const result = await generateWithMistralFlux("a red silk saree")

    expect(result).toEqual({
      success: false,
      provider: "mistral",
      error: "Mistral rate limit exceeded",
      errorCode: "RATE_LIMITED",
    })
  })

  it("reports a server error when Mistral answers 5xx", async () => {
    const providerError: any = new Error("Service unavailable")
    providerError.statusCode = 503
    generateTextMock.mockRejectedValue(providerError)

    const result = await generateWithMistralFlux("a red silk saree")

    expect(result).toEqual({
      success: false,
      provider: "mistral",
      error: "Mistral server error: Service unavailable",
      errorCode: "SERVER_ERROR",
    })
  })

  it("reports any other failure as unknown, with the provider's message", async () => {
    generateTextMock.mockRejectedValue(new Error("model not found"))

    const result = await generateWithMistralFlux("a red silk saree")

    expect(result).toEqual({
      success: false,
      provider: "mistral",
      error: "model not found",
      errorCode: "UNKNOWN",
    })
  })
})
