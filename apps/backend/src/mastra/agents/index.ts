// @ts-nocheck - Ignore all TypeScript errors in this file
/**
 * The two agents still on Mastra (#3068).
 *
 *   - image extraction: its caller passes a memory thread and resource, so it
 *     moves with conversation memory (slice 5);
 *   - general chat: it carries the answer scorers (slice 3) and memory.
 *
 * Every other agent that lived here is a plain AI SDK call now (slice 2):
 * design-from-prompt and visual-flow-codegen call `lib/ai/generate-agent-text`
 * from their own workflow step, and the SEO, model and product-description
 * agents were deleted because nothing called them.
 */
import { Agent } from "@mastra/core/agent";
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { createAnswerRelevancyScorer, createPromptAlignmentScorerLLM } from "@mastra/evals/scorers/prebuilt";
import { memory } from "../memory";
import { getVisionModelId } from "../providers/openrouter";
import { dynamicFreeTextModel } from "../providers/dynamic-text-model";

// OpenRouter provider (the image-extraction agent's default vision model)
const openrouter = createOpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY,
});

const scorerSampleRate = (() => {
  const rateRaw = Number(process.env.MASTRA_SCORING_SAMPLE_RATE ?? "0.1")
  if (!Number.isFinite(rateRaw)) {
    return 0.1
  }
  return Math.max(0, Math.min(1, rateRaw))
})()

// Judge model for scorers — uses the dynamic free model so expired models are
// handled automatically without redeployment.
const judgeModel = dynamicFreeTextModel

// Default vision model (fallback, will be dynamically updated)
const DEFAULT_VISION_MODEL = "google/gemini-2.0-flash-exp:free"

// Agent specialized for extracting structured item lists from images (receipts, labels, manifests)
export const imageExtractionAgent = new Agent({
  name: "image-extraction-agent",
  model: openrouter(DEFAULT_VISION_MODEL),
  instructions:
    "You are an expert vision analyst that converts images of inventory lists, bills of materials, and packaging labels into clean, structured JSON. " +
    "Return only data that is visible or clearly implied. Use conservative estimates if uncertain and mark items with confidence scores. " +
    "Normalize units (e.g., pcs, m, kg) and include quantity as a number.",
  memory,
})

/**
 * Factory function to create an ImageExtractionAgent.
 *
 * Pass a `model` (resolved via the role-based AI provider registry,
 * `resolveRoleVisionModel("ai_image_extraction")`, #769) to use the
 * admin-configured vision provider. When omitted, falls back to the
 * auto-rotating OpenRouter free vision model so the feature keeps working
 * without any External Platform configured.
 */
export async function createImageExtractionAgent(model?: any): Promise<Agent> {
  const visionModel = model ?? openrouter(await getVisionModelId())
  return new Agent({
    name: "image-extraction-agent",
    model: visionModel as any,
    instructions:
      "You are an expert vision analyst that converts images of inventory lists, bills of materials, and packaging labels into clean, structured JSON. " +
      "Return only data that is visible or clearly implied. Use conservative estimates if uncertain and mark items with confidence scores. " +
      "Normalize units (e.g., pcs, m, kg) and include quantity as a number.",
    memory,
  })
}

/**
 * Per-run hand-off registry for the image-extraction agent (#769).
 *
 * The Mastra workflow has no Medusa container, so the provider is resolved in
 * the Medusa `run-mastra-extraction` step (which does) and the built agent is
 * stashed here keyed by Mastra runId — a non-secret handle passed through the
 * workflow input. The Mastra step `take`s it (read-once, race-free across
 * concurrent extractions). Falls back to the free-vision factory when absent.
 */
const _extractionAgentByRun = new Map<string, Agent>()

export function setExtractionAgentForRun(runId: string, agent: Agent): void {
  if (runId) _extractionAgentByRun.set(runId, agent)
}

export function takeExtractionAgentForRun(runId?: string): Agent | undefined {
  if (!runId) return undefined
  const agent = _extractionAgentByRun.get(runId)
  if (agent) _extractionAgentByRun.delete(runId)
  return agent
}

// General chat agent for conversational tasks (text-only)
export const generalChatAgent = new Agent({
  name: "general-chat-agent",
  model: dynamicFreeTextModel,
  instructions:
    "You are a concise, helpful assistant for a textile commerce platform. " +
    "Answer briefly and propose actions when appropriate.",
  scorers: {
    answerRelevancy: {
      scorer: createAnswerRelevancyScorer({ model: judgeModel }),
      sampling: { type: "ratio", rate: scorerSampleRate },
    },
    promptAlignment: {
      scorer: createPromptAlignmentScorerLLM({ model: judgeModel }),
      sampling: { type: "ratio", rate: scorerSampleRate },
    },
  },
  memory,
})

// Note: When calling .generate/.stream, pass threadId/resourceId in context to leverage working memory
