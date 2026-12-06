/**
 * SEO metadata for a website page — ported from the Mastra `seoWorkflow`
 * (#2781). Same two steps, same prompt, same length limits.
 *
 * Calls the AI SDK directly over a short ladder of free models (`tryModels`);
 * the Mastra `seoAgent` is no longer used here.
 */
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { generateText } from "ai"
import { z } from "zod"

import { readModelJson } from "../../lib/ai/model-json"
import { getFreeTextModelIds, openrouterModel } from "../../mastra/providers/dynamic-text-model"
import { parseStepInput } from "./lib/parse-step-input"
import { tryModels } from "./lib/try-models"

export const seoMetadataInputSchema = z.object({
  title: z.string(),
  content: z.string(),
  page_type: z.string(),
})

export const seoMetadataSchema = z.object({
  meta_title: z.string().max(40),
  meta_description: z.string().max(120),
  meta_keywords: z.string().max(100),
  og_title: z.string().max(40).optional(),
  og_description: z.string().max(120).optional(),
  og_image: z.string().max(200).optional(),
  twitter_card: z.string().max(15).optional(),
  twitter_title: z.string().max(40).optional(),
  twitter_description: z.string().max(120).optional(),
  twitter_image: z.string().max(200).optional(),
  schema_markup: z.string().max(500).optional(),
})

export type SeoMetadataInput = z.infer<typeof seoMetadataInputSchema>
export type SeoMetadata = z.infer<typeof seoMetadataSchema>

/** Each field's length cap — the same numbers as `seoMetadataSchema`. */
export const SEO_LIMITS: Record<string, number> = {
  meta_title: 40,
  meta_description: 120,
  meta_keywords: 100,
  og_title: 40,
  og_description: 120,
  og_image: 200,
  twitter_card: 15,
  twitter_title: 40,
  twitter_description: 120,
  twitter_image: 200,
  schema_markup: 500,
}

/**
 * PURE. Keep only the known string fields and cut each to its cap, at a word
 * boundary where one is near. Models overshoot "max 40 chars" routinely; a
 * slightly shorter title beats a failed page save.
 */
export function clampSeoMetadata(raw: unknown): SeoMetadata | null {
  if (!raw || typeof raw !== "object") return null
  const out: Record<string, string> = {}
  for (const [key, max] of Object.entries(SEO_LIMITS)) {
    const v = (raw as Record<string, unknown>)[key]
    if (typeof v !== "string" || !v.trim()) continue
    let t = v.trim()
    if (t.length > max) {
      const cut = t.slice(0, max)
      const space = cut.lastIndexOf(" ")
      t = (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")
    }
    out[key] = t
  }
  if (!out.meta_title || !out.meta_description || !out.meta_keywords) return null
  return out as SeoMetadata
}

const SEO_SYSTEM =
  "You are an expert SEO specialist. Write concise, impactful metadata within strict limits: " +
  "meta_title under 40 characters, meta_description at most 120, meta_keywords at most 100 " +
  "(comma-separated), OpenGraph/Twitter fields under the same limits, schema_markup under 500. " +
  "Reply with ONE JSON object and nothing else — no markdown, no prose."

export const generateSeoMetadataStep = createStep(
  "ai-seo-generate-metadata",
  async (rawInput: SeoMetadataInput) => {
    const input = parseStepInput(seoMetadataInputSchema, rawInput, "generateMetadata")
    const prompt = `Generate SEO metadata for this page as a JSON object with the keys meta_title, meta_description, meta_keywords, and optionally og_title, og_description, twitter_card, twitter_title, twitter_description.

Page context: ${JSON.stringify(input)}`

    // The free pool answers in prose or hits 429s often enough (seen live
    // 2026-12-06, 3 runs out of 3) that one model is not enough: try the next.
    const { value } = await tryModels(
      await getFreeTextModelIds(3),
      async (modelId) => {
        const res = await generateText({ model: openrouterModel(modelId), system: SEO_SYSTEM, prompt })
        const raw = readModelJson(res)
        if (!raw) throw new Error(`no JSON — began: ${String(res.text).slice(0, 60)}`)
        return clampSeoMetadata(raw)
      },
      "seo.generateMetadata"
    )
    return new StepResponse(value)
  }
)

/**
 * The length limits are enforced HERE, exactly as the Mastra engine enforced
 * them when it validated this step's input against `seoMetadataSchema`.
 */
export const validateSeoMetadataStep = createStep(
  "ai-seo-validate-metadata",
  async (metadata: SeoMetadata) => {
    return new StepResponse(parseStepInput(seoMetadataSchema, metadata, "validateMetadata"))
  }
)

export const generateSeoMetadataWorkflow = createWorkflow(
  "ai-seo-metadata",
  (input: SeoMetadataInput) => {
    const generated = generateSeoMetadataStep(input)
    // Gates the run; the caller has always received the GENERATED object
    // (Mastra's `steps.generateMetadata.output`), not the stripped parse.
    validateSeoMetadataStep(generated)
    return new WorkflowResponse(generated)
  }
)
