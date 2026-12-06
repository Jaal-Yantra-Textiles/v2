/**
 * SEO metadata for a website page — ported from the Mastra `seoWorkflow`
 * (#2781). Same two steps, same prompt, same length limits.
 *
 * Still calls the Mastra `seoAgent`; agents move off Mastra in PR 2 of #2781.
 */
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { z } from "zod"

import { readModelJsonOrThrow } from "../../lib/ai/model-json"
import { seoAgent } from "../../mastra/agents"
import { parseStepInput } from "./lib/parse-step-input"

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

export const generateSeoMetadataStep = createStep(
  "ai-seo-generate-metadata",
  async (rawInput: SeoMetadataInput) => {
    const input = parseStepInput(seoMetadataInputSchema, rawInput, "generateMetadata")
    const response = await (seoAgent as any).generate(
      [
        {
          role: "user",
          content: `Generate concise SEO metadata for this page. Keep it brief but impactful.

Requirements:
- Meta title: Max 40 chars
- Meta description: Max 120 chars
- Keywords: Max 100 chars, comma-separated
- Optional: Short OpenGraph and Twitter metadata (same length limits)

Page context: ${JSON.stringify(input)}`,
        },
      ],
      { output: seoMetadataSchema }
    )
    // The free model pool does not reliably honour a schema, so the response
    // is read tolerantly rather than trusted.
    return new StepResponse(
      readModelJsonOrThrow(response, "seo.generateMetadata") as SeoMetadata
    )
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
