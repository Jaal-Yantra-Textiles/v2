// @ts-nocheck - Ignore all TypeScript errors in this file
/**
 * The textile-extraction "agent": one set of instructions, asked of whichever
 * vision model the caller hands over.
 *
 * No Mastra here any more (#3068 slice 2). An agent is now a plain object with
 * `generate(messages)`, backed by the AI SDK through `lib/ai/generate-agent-text`.
 * The two factories keep their names because the textile workflow builds one
 * per attempt.
 */
import { createOpenRouter } from "@openrouter/ai-sdk-provider";

import { generateAgentText } from "../../lib/ai/generate-agent-text";
import { getFreeVisionModels } from "../providers/openrouter";

// Rate limit handling config
const MAX_RETRIES = 3;
const INITIAL_RETRY_DELAY_MS = 5000; // 5 seconds
const MAX_RETRY_DELAY_MS = 60000; // 60 seconds

// Helper to check if error is rate limit
export function isRateLimitError(error: any): boolean {
  return (
    error?.statusCode === 429 ||
    error?.cause?.statusCode === 429 ||
    error?.message?.includes("429") ||
    error?.message?.includes("rate-limited") ||
    error?.responseBody?.includes("rate-limited")
  );
}

// Helper to sleep
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Instructions for the textile extraction agent
 */
const TEXTILE_EXTRACTION_INSTRUCTIONS = `You are an expert textile product analyst specializing in fashion and fabric analysis.
Given an image of a textile product, extract comprehensive information for e-commerce cataloging.

You MUST respond with ONLY a JSON object in this exact format, no other text:
{
  "title": "Product title",
  "description": "Detailed product description (2-3 sentences)",
  "designer": "Designer or brand name if visible",
  "model_name": "Model/style name if identifiable",
  "cloth_type": "Type of fabric (e.g., Silk, Cotton, Linen, Wool, Polyester)",
  "pattern": "Pattern type (e.g., Solid, Floral, Geometric, Stripes, Abstract)",
  "fabric_weight": "Fabric weight category (Light, Medium, Heavy)",
  "care_instructions": ["Array of care instructions"],
  "season": ["Appropriate seasons (Spring, Summer, Fall, Winter)"],
  "occasion": ["Suitable occasions (Casual, Formal, Party, Wedding, Office)"],
  "colors": ["Array of identified colors"],
  "category": "Product category",
  "suggested_price": {"amount": 0, "currency": "USD"},
  "seo_keywords": ["Array of SEO keywords"],
  "target_audience": "Target demographic description",
  "confidence": 0.0
}

Guidelines:
- Be specific and accurate based on what's visible in the image
- For fields that cannot be determined, use null or empty arrays
- Confidence score should reflect overall certainty (0.0 to 1.0)
- Price estimates should be reasonable for the product category
- SEO keywords should be relevant for e-commerce search`;

/** What the textile workflow calls: instructions + a model, asked one message list. */
export type TextileAgent = {
  name: string;
  generate: (messages: any) => Promise<{ text: string }>;
};

const textileAgent = (model: any): TextileAgent => ({
  name: "textile-extraction-agent",
  generate: (messages) =>
    generateAgentText({
      model,
      instructions: TEXTILE_EXTRACTION_INSTRUCTIONS,
      messages,
    }),
});

/**
 * Create agent with a specific OpenRouter model ID (the free fallback ladder).
 * @param modelId - The model ID to use
 */
export async function createTextileAgentWithModel(modelId: string): Promise<TextileAgent> {
  const openrouter = createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });
  console.log(`[TextileExtractionAgent] Creating agent with model: ${modelId}`);
  return textileAgent(openrouter(modelId));
}

/**
 * Get fallback vision models for retry logic
 */
export async function getTextileFallbackModels(): Promise<string[]> {
  try {
    const visionModels = await getFreeVisionModels();
    return visionModels.map((m) => m.id);
  } catch {
    // Fallback list if API fails
    return [
      "google/gemini-2.0-flash-exp:free",
      "google/gemma-3-27b-it:free",
      "nvidia/nemotron-nano-12b-v2-vl:free",
      "mistralai/mistral-small-3.1-24b-instruct:free",
      "meta-llama/llama-3.2-11b-vision-instruct:free",
    ];
  }
}

/**
 * Create a textile agent from an already-built AI-SDK model.
 *
 * The Medusa layer resolves the admin-configured vision providers
 * (Cloudflare / Groq / custom OpenAI-compatible) and hands the built models
 * down to the extraction steps via the per-run registry below.
 */
export async function createTextileAgentFromModel(model: any): Promise<TextileAgent> {
  return textileAgent(model);
}

/**
 * Per-run hand-off registry for resolved vision MODELS (not agents).
 *
 * Stores the raw model list so BOTH extraction passes (observation +
 * derivation) in a single run can build their own agent off the same resolved
 * providers.
 */
const _textileModelsByRun = new Map<string, any[]>()

export function setTextileModelsForRun(runId: string, models: any[]): void {
  if (runId) _textileModelsByRun.set(runId, models ?? [])
}

export function getTextileModelsForRun(runId?: string): any[] {
  if (!runId) return []
  return _textileModelsByRun.get(runId) ?? []
}

export function clearTextileModelsForRun(runId?: string): void {
  if (runId) _textileModelsByRun.delete(runId)
}

/**
 * Per-run cooldown of configured vision providers (by index into the models
 * list). A provider that answers 429 after its retries is skipped for the rest
 * of THIS run (both observation + derivation passes), so a rate-limited
 * provider stops being hammered and the next provider in the ladder takes over.
 */
const _textileCooldownByRun = new Map<string, Set<number>>()

export function getTextileCooldownForRun(runId?: string): Set<number> {
  if (!runId) return new Set()
  return _textileCooldownByRun.get(runId) ?? new Set()
}

export function setTextileCooldownForRun(runId: string, indices: Set<number>): void {
  if (runId) _textileCooldownByRun.set(runId, indices)
}

export function clearTextileCooldownForRun(runId?: string): void {
  if (runId) _textileCooldownByRun.delete(runId)
}

export { MAX_RETRIES, INITIAL_RETRY_DELAY_MS, MAX_RETRY_DELAY_MS };
