/**
 * Visual Flow `execute_code` snippet generation — ported from the Mastra
 * `visualFlowCodegenWorkflow` (#2781). One step, same prompt.
 *
 * Still calls the Mastra `visualFlowCodegenAgent`; agents move off Mastra in
 * PR 2 of #2781.
 */
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { z } from "zod"

import { visualFlowCodegenAgent } from "../../mastra/agents"
import { parseStepInput } from "./lib/parse-step-input"

const inputSchema = z.object({
  prompt: z.string().min(1, "prompt is required"),
  // Optional: Provide any structured context about the flow/node/available variables
  context: z.record(z.string(), z.any()).optional().default({}),
  // Optional: force the model to produce certain output keys
  desiredOutputKeys: z.array(z.string()).optional(),
  // Optional: allow the model to declare packages it wants to use
  allowExternalPackages: z.boolean().optional().default(false),
})

const outputSchema = z.object({
  code: z.string(),
  packages: z.array(z.string()).default([]),
  outputKeys: z.array(z.string()).default([]),
  notes: z.array(z.string()).default([]),
})

function tryParseJson(text: string): any {
  if (!text) return null
  const trimmed = String(text).trim()

  // raw JSON
  try {
    return JSON.parse(trimmed)
  } catch {}

  // fenced ```json
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim())
    } catch {}
  }

  // first JSON object substring
  const obj = trimmed.match(/\{[\s\S]*\}/)
  if (obj?.[0]) {
    try {
      return JSON.parse(obj[0])
    } catch {}
  }

  return null
}

export type VisualFlowCodegenInput = z.input<typeof inputSchema>
export type VisualFlowCodegenOutput = z.infer<typeof outputSchema>

export const generateVisualFlowCodeStep = createStep(
  "ai-visual-flow-codegen-generate",
  async (rawInput: VisualFlowCodegenInput) => {
    const inputData = parseStepInput(inputSchema, rawInput, "generate")
    const desired = Array.isArray(inputData.desiredOutputKeys) ? inputData.desiredOutputKeys : []

    const instruction = [
      "Generate JavaScript code for a Visual Flow execute_code node.",
      "Return ONLY JSON with keys: code, packages, outputKeys, notes.",
      "The code must be a single snippet that ends with `return { ... }`.",
      "Use $last for previous node output and $input for multi-node access.",
      "Do NOT include markdown.",
      desired.length ? `The returned object MUST include these output keys when sensible: ${desired.join(", ")}` : "",
      "Context (may be empty):",
      JSON.stringify(inputData.context || {}, null, 2),
      "User prompt:",
      String(inputData.prompt || ""),
    ]
      .filter(Boolean)
      .join("\n")

    const resp = await (visualFlowCodegenAgent as any).generate(
      [{ role: "user", content: instruction }],
      {
        format: "mastra",
        toolChoice: "none",
      }
    )

    const parsed = tryParseJson((resp as any)?.text || "") || {}

    const code = typeof parsed.code === "string" ? parsed.code : "return { ok: false, error: 'No code generated' }"
    const packages = Array.isArray(parsed.packages) ? parsed.packages.map(String) : []
    const outputKeys = Array.isArray(parsed.outputKeys) ? parsed.outputKeys.map(String) : []
    const notes = Array.isArray(parsed.notes) ? parsed.notes.map(String) : []

    // Safety: if external packages are disallowed, force packages=[]
    if (!inputData.allowExternalPackages) {
      return new StepResponse<VisualFlowCodegenOutput>({ code, packages: [], outputKeys, notes })
    }

    return new StepResponse<VisualFlowCodegenOutput>({ code, packages, outputKeys, notes })
  }
)

export const visualFlowCodegenWorkflow = createWorkflow(
  "ai-visual-flow-codegen",
  (input: VisualFlowCodegenInput) => {
    const generated = generateVisualFlowCodeStep(input)
    return new WorkflowResponse(generated)
  }
)
