/**
 * #3068 slice 2 — the textile-extraction agent is an AI SDK call, not a Mastra
 * `Agent`. The textile workflow builds one per attempt and tells a rate limit
 * from any other failure by the error it catches, so both are pinned here.
 */
const generateTextMock = jest.fn()
const createOpenRouterMock = jest.fn()

// Loading Mastra from this module is the regression this slice removes.
jest.mock("@mastra/core/agent", () => {
  throw new Error("textileExtractionAgent must not load @mastra/core/agent")
})
jest.mock("../../memory", () => {
  throw new Error("textileExtractionAgent must not load Mastra memory")
})
jest.mock("ai", () => ({
  ...jest.requireActual("ai"),
  generateText: (...args: any[]) => generateTextMock(...args),
}))
jest.mock("@openrouter/ai-sdk-provider", () => ({
  createOpenRouter: (...args: any[]) => createOpenRouterMock(...args),
}))
jest.mock("../../providers/openrouter", () => ({
  getFreeVisionModels: jest.fn(),
}))

import { RetryError } from "ai"

import {
  createTextileAgentFromModel,
  createTextileAgentWithModel,
  isRateLimitError,
} from "../textileExtractionAgent"

const MESSAGES = [
  {
    role: "user",
    content: [
      { type: "text", text: "Report what is visible" },
      { type: "image", image: "data:image/jpeg;base64,AAAA", mimeType: "image/jpeg" },
    ],
  },
]

beforeEach(() => {
  generateTextMock.mockReset()
  generateTextMock.mockResolvedValue({ text: '{"title":"Silk scarf"}' })
  createOpenRouterMock.mockReset()
  createOpenRouterMock.mockReturnValue((id: string) => ({ openrouterModelId: id }))
  jest.spyOn(console, "log").mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

describe("createTextileAgentFromModel", () => {
  it("asks the model it was handed, with the textile instructions as the system prompt", async () => {
    const configured = { modelId: "admin-configured-vision" }
    const agent = await createTextileAgentFromModel(configured)

    const response = await agent.generate(MESSAGES)

    expect(response.text).toBe('{"title":"Silk scarf"}')
    const call = generateTextMock.mock.calls[0][0]
    expect(call.model).toBe(configured)
    expect(call.system).toContain("You are an expert textile product analyst")
    expect(call.system).toContain('"suggested_price": {"amount": 0, "currency": "USD"}')
    expect(call.messages[0].content[1]).toEqual({
      type: "image",
      image: "data:image/jpeg;base64,AAAA",
      mediaType: "image/jpeg",
    })
    // An admin-configured provider never goes through OpenRouter.
    expect(createOpenRouterMock).not.toHaveBeenCalled()
  })
})

describe("createTextileAgentWithModel", () => {
  it("builds the OpenRouter model for exactly the id it was given", async () => {
    const agent = await createTextileAgentWithModel("google/gemma-3-27b-it:free")

    await agent.generate(MESSAGES)

    expect(generateTextMock.mock.calls[0][0].model).toEqual({
      openrouterModelId: "google/gemma-3-27b-it:free",
    })
    expect(generateTextMock.mock.calls[0][0].system).toContain(
      "You are an expert textile product analyst"
    )
  })
})

describe("a rate limit after the AI SDK's own retries", () => {
  it("still reads as a rate limit to the workflow's retry ladder", async () => {
    const providerError: any = new Error("Provider returned error")
    providerError.statusCode = 429
    generateTextMock.mockRejectedValue(
      new RetryError({
        // Deliberately a message with no "429" in it: the status code is the
        // only thing that marks this as a rate limit.
        message: "Failed after 3 attempts. Last error: Provider returned error",
        reason: "maxRetriesExceeded",
        errors: [providerError],
      })
    )
    const agent = await createTextileAgentFromModel({ modelId: "m" })

    const caught = await agent.generate(MESSAGES).catch((e) => e)

    expect(isRateLimitError(caught)).toBe(true)
  })

  it("does not call a plain failure a rate limit", async () => {
    generateTextMock.mockRejectedValue(new Error("unrecognized image format"))
    const agent = await createTextileAgentFromModel({ modelId: "m" })

    const caught = await agent.generate(MESSAGES).catch((e) => e)

    expect(isRateLimitError(caught)).toBeFalsy()
  })
})
