/**
 * #3068 slice 2 — design-from-prompt and visual-flow-codegen ask the model
 * through the AI SDK, with the instructions their Mastra agents carried.
 */
const generateTextMock = jest.fn()

// Loading Mastra from these workflows is the regression this slice removes.
jest.mock("@mastra/core/agent", () => {
  throw new Error("these workflows must not load @mastra/core/agent")
})
jest.mock("../../../mastra/agents", () => {
  throw new Error("these workflows must not load the Mastra agents file")
})
jest.mock("ai", () => ({
  ...jest.requireActual("ai"),
  generateText: (...args: any[]) => generateTextMock(...args),
}))
jest.mock("../../../mastra/providers/dynamic-text-model", () => ({
  dynamicFreeTextModel: { modelId: "dynamic-free-text" },
}))

import { dynamicFreeTextModel as DYNAMIC_MODEL } from "../../../mastra/providers/dynamic-text-model"
import {
  DESIGN_AGENT_INSTRUCTIONS,
  generateDesignDataFromPrompt,
} from "../design-from-prompt"
import {
  VISUAL_FLOW_CODEGEN_INSTRUCTIONS,
  generateVisualFlowCode,
} from "../visual-flow-codegen"

beforeEach(() => {
  generateTextMock.mockReset()
  jest.spyOn(console, "log").mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

describe("generateDesignDataFromPrompt", () => {
  it("asks the free text model, with the design instructions and the user's prompt", async () => {
    generateTextMock.mockResolvedValue({ text: '{"name":"Indigo Kurta","tags":["Indigo"]}' })

    await generateDesignDataFromPrompt({
      designPrompt: "an indigo block-print kurta",
      existingValues: { priority: "High" },
    })

    const call = generateTextMock.mock.calls[0][0]
    expect(call.model).toBe(DYNAMIC_MODEL)
    expect(call.system).toBe(DESIGN_AGENT_INSTRUCTIONS)
    expect(call.system).toBe("You are a design assitant for the designer")
    expect(call.messages).toHaveLength(1)
    expect(call.messages[0].role).toBe("user")
    expect(call.messages[0].content).toContain('"an indigo block-print kurta"')
    expect(call.messages[0].content).toContain('"priority": "High"')
    expect(call.messages[0].content).toContain("Return the data as a valid JSON object")
  })

  it("reads the design out of an answer written as prose around a JSON block", async () => {
    generateTextMock.mockResolvedValue({
      text: 'Here is your design:\n```json\n{"name":"Indigo Kurta","custom_sizes":{"M":{"chest":38}}}\n```\nEnjoy!',
    })

    const design = await generateDesignDataFromPrompt({ designPrompt: "kurta" })

    expect(design).toEqual({ name: "Indigo Kurta", custom_sizes: { M: { chest: 38 } } })
  })

  it("fails loudly when the model returns no JSON at all", async () => {
    generateTextMock.mockResolvedValue({ text: "I cannot help with that." })

    await expect(generateDesignDataFromPrompt({ designPrompt: "kurta" })).rejects.toThrow(
      /model returned no readable JSON/
    )
  })
})

describe("generateVisualFlowCode", () => {
  const answer = (over: Record<string, any> = {}) => ({
    text: JSON.stringify({
      code: "return { total: $last.count }",
      packages: ["lodash"],
      outputKeys: ["total"],
      notes: ["uses $last"],
      ...over,
    }),
  })

  it("asks the free text model, with the codegen instructions and the user's prompt", async () => {
    generateTextMock.mockResolvedValue(answer())

    await generateVisualFlowCode({
      prompt: "count the rows",
      context: { node: "n1" },
      desiredOutputKeys: ["total"],
    })

    const call = generateTextMock.mock.calls[0][0]
    expect(call.model).toBe(DYNAMIC_MODEL)
    expect(call.system).toBe(VISUAL_FLOW_CODEGEN_INSTRUCTIONS)
    expect(call.system).toContain("You must return ONLY valid JSON with keys: code, packages, outputKeys, notes.")
    expect(call.messages[0].role).toBe("user")
    expect(call.messages[0].content).toContain("count the rows")
    expect(call.messages[0].content).toContain("MUST include these output keys when sensible: total")
    expect(call.messages[0].content).toContain('"node": "n1"')
  })

  it("drops the model's packages unless external packages are allowed", async () => {
    generateTextMock.mockResolvedValue(answer())

    const result = await generateVisualFlowCode({ prompt: "count the rows" })

    expect(result).toEqual({
      code: "return { total: $last.count }",
      packages: [],
      outputKeys: ["total"],
      notes: ["uses $last"],
    })
  })

  it("keeps the model's packages when external packages are allowed", async () => {
    generateTextMock.mockResolvedValue(answer())

    const result = await generateVisualFlowCode({
      prompt: "count the rows",
      allowExternalPackages: true,
    })

    expect(result.packages).toEqual(["lodash"])
  })

  it("returns the safe placeholder snippet when the answer is not JSON", async () => {
    generateTextMock.mockResolvedValue({ text: "Sorry, no." })

    const result = await generateVisualFlowCode({ prompt: "count the rows" })

    expect(result).toEqual({
      code: "return { ok: false, error: 'No code generated' }",
      packages: [],
      outputKeys: [],
      notes: [],
    })
  })
})
