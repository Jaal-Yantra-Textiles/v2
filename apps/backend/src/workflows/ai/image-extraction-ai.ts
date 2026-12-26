// @ts-nocheck - carried over from the Mastra file; the agent response and the
// model's item shapes are untyped.
/**
 * Inventory items from an image — ported from the Mastra
 * `imageExtractionWorkflow` (#2781). Same two steps, same prompt.
 *
 * The Mastra runtime had no container, so the Medusa bridge step resolved the
 * vision provider, built the agent and handed it over through a per-run map
 * (`setExtractionAgentForRun` / `takeExtractionAgentForRun`, #769). A Medusa
 * step HAS the container, so the extract step now resolves the provider and
 * logs its usage itself — the hand-off map is no longer used from here.
 *
 * Still calls the Mastra image-extraction agent: this step passes a memory
 * thread and resource to it, so it moves with conversation memory (#3068
 * slice 5), not with the other agents (slice 2).
 */
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { z } from "zod";

import { readModelJson } from "../../lib/ai/model-json";
import { createImageExtractionAgent } from "../../mastra/agents";
import { openrouterModel } from "../../mastra/providers/dynamic-text-model";
import { getFreeVisionModels, getVisionModelId } from "../../mastra/providers/openrouter";
import { logAiUsage, resolveRoleVisionModel } from "../../mastra/services/ai-platforms";
import { parseStepInput } from "./lib/parse-step-input";
import { tryModels } from "./lib/try-models";

/** Prefix the caller uses to tell a validation failure from a provider failure. */
export const IMAGE_EXTRACTION_VALIDATION_FAILED = "Image extraction validation failed";

// Trigger: image to analyze and optional entity type
export const triggerSchema = z.object({
  image_url: z
    .string()
    .refine((s) => {
      if (!s) return false
      if (s.startsWith("data:")) {
        const allowed = ["image/png", "image/jpeg", "image/webp", "image/gif"]
        const mime = s.slice(5, s.indexOf(";")) || ""
        return allowed.includes(mime)
      }
      try { new URL(s); return true } catch { return false }
    }, { message: "image_url must be a valid URL or a data URI of type png/jpeg/webp/gif" }),
  entity_type: z.enum(["raw_material", "inventory_item"]).default("raw_material"),
  notes: z.string().optional(),
  // Optional memory context
  threadId: z.string().optional(),
  resourceId: z.string().optional(),
});

// Item structure extracted from the image
export const itemSchema = z.object({
  name: z.string(),
  quantity: z.number().nonnegative(),
  unit: z.string().optional(),
  sku: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  metadata: z.record(z.string(), z.any()).optional(),
});

export const extractionResultSchema = z.object({
  entity_type: z.string(),
  items: z.array(itemSchema).default([]),
  summary: z.string().optional(),
});

export type ImageExtractionAiInput = z.input<typeof triggerSchema>;
export type ImageExtractionAiResult = z.infer<typeof extractionResultSchema>;

// Step: Ask the vision-capable agent to extract structured data
export const extractImageItemsStep = createStep(
  "ai-image-extract-items",
  async (rawInput: ImageExtractionAiInput, { container }) => {
    const inputData = parseStepInput(triggerSchema, rawInput, "extractItems");
    let logger: any
    try { logger = container.resolve("logger") } catch { /* optional */ }
    const system =
      "Extract a structured list of items from the provided image. " +
      "Return JSON that matches the output schema. " +
      "If uncertain about an item, estimate conservatively and include a confidence field.";

    // Use structured multimodal content (image + text)
    const imageRef = inputData.image_url
    const inferMime = (u: string): string => {
      try {
        const lower = u.toLowerCase()
        if (lower.startsWith("data:")) {
          const semi = lower.indexOf(";")
          return lower.slice(5, semi >= 0 ? semi : undefined)
        }
        if (lower.endsWith(".png")) return "image/png"
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg"
        if (lower.endsWith(".webp")) return "image/webp"
        if (lower.endsWith(".gif")) return "image/gif"
      } catch {}
      return ""
    }
    let mimeType = inferMime(imageRef)
    if (!mimeType && imageRef.startsWith("http")) {
      try {
        const head = await fetch(imageRef, { method: "HEAD" })
        const ct = head.headers.get("content-type") || head.headers.get("Content-Type") || ""
        if (ct && ct.startsWith("image/")) {
          mimeType = ct.split(";")[0].trim()
        }
      } catch {}
    }
    if (!mimeType) mimeType = "image/jpeg"

    // Ensure provider receives an embeddable image
    let imageForAgent = imageRef
    if (imageRef.startsWith("http")) {
      try {
        const resp = await fetch(imageRef)
        let ct = resp.headers.get("content-type") || resp.headers.get("Content-Type") || ""
        const buf = Buffer.from(await resp.arrayBuffer())
        // Detect from magic bytes
        const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47
        const isJpeg = buf[0] === 0xFF && buf[1] === 0xD8 && buf[buf.length - 2] === 0xFF && buf[buf.length - 1] === 0xD9
        const isGif = buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38
        const isWebp = buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP"
        if (isPng) mimeType = "image/png"
        else if (isJpeg) mimeType = "image/jpeg"
        else if (isGif) mimeType = "image/gif"
        else if (isWebp) mimeType = "image/webp"
        else if (ct && ct.startsWith("image/")) mimeType = (ct.split(";")[0].trim())
        const b64 = buf.toString("base64")
        imageForAgent = `data:${mimeType};base64,${b64}`
      } catch {}
    }
    console.log(mimeType)
    // Coerce resourceId to a stable constant to avoid URL-derived IDs
    const stableResourceId = inputData.resourceId && !String(inputData.resourceId).startsWith('image-extraction:http')
      ? inputData.resourceId
      : 'image-extraction:inventory-extraction'
      console.log(stableResourceId)

    // Resolve the vision provider via the role-based AI platform registry
    // (#769) — admin-configured "External Platform" for ai_image_extraction,
    // else the auto-rotating OpenRouter free vision model.
    let providerType: any = "openrouter"
    let source: any = "free"
    let modelId: string | undefined
    let platformId: string | undefined
    const started = Date.now()
    let agent: any
    try {
      const resolved = await resolveRoleVisionModel(container, "ai_image_extraction")
      providerType = resolved.providerType
      source = resolved.source
      modelId = resolved.modelId
      platformId = resolved.platformId
      agent = await createImageExtractionAgent(resolved.model)
    } catch (e: any) {
      // Provider resolution itself failed — fall back to the free-vision
      // factory rather than blocking extraction.
      console.warn(
        `[image-extraction] vision provider resolution failed, using free fallback: ${e?.message ?? e}`
      )
    }

    let ok = false
    let response: any
    try {
      if (!agent) {
        // Name the free model up front, so the fallbacks below skip it.
        modelId = await getVisionModelId()
        agent = await createImageExtractionAgent(openrouterModel(modelId))
      }
      const firstAgent = agent
      const ask = (a: any) => a.generate(
        [
          {
            role: "user",
            content: [
              { type: "image", image: imageForAgent, mimeType },
              {
                type: "text",
                text:
                  `You are given an inventory image.\n` +
                  `Entity Type: ${inputData.entity_type}\n` +
                  `Notes: ${inputData.notes || ""}\n\n` +
                  `Extract a structured list of items from the image. Return JSON that matches the schema: ` +
                  `{ entity_type: string, items: Array<{ name: string, quantity: number, unit?: string, sku?: string, confidence?: number, metadata?: object }>, summary?: string }.`,
              },
            ],
          },
        ],
        {
          output: extractionResultSchema,
          // Pass through optional memory context
          threadId: inputData.threadId,
          resourceId: stableResourceId,
        } as any
      )
      /**
       * A free vision model is often rate-limited upstream (429 from
       * particle-ai/particle-1:free, 3 runs out of 3 on 2026-12-06). Before
       * failing, try two OTHER free vision models.
       */
      const fallbackIds = (await getFreeVisionModels().catch(() => []))
        .map((m) => m.id)
        .filter((id) => id !== modelId)
        .slice(0, 2)
      const won = await tryModels(
        ["(configured)", ...fallbackIds],
        async (id) =>
          id === "(configured)"
            ? await ask(firstAgent)
            : await ask(await createImageExtractionAgent(openrouterModel(id))),
        "image-extraction"
      )
      response = won.value
      if (won.modelId !== "(configured)") {
        source = "free"
        providerType = "openrouter"
        modelId = won.modelId
        platformId = undefined
      }
      ok = true
    } finally {
      logAiUsage(logger, {
        feature: "inventory/image-extraction",
        role: "ai_image_extraction",
        provider: providerType,
        source,
        model: modelId,
        platformId,
        ok,
        ms: Date.now() - started,
      })
    }

    // Widen and normalize possible shapes
    // `response.object || {}` turned a model that answered in prose into a
    // silently EMPTY extraction — indistinguishable downstream from "the image
    // contained nothing". Read the text too before concluding that.
    const raw: any = readModelJson(response) ?? {}
    const candidateLists = [
      raw.items,
      raw.list,
      raw.list_of_items,
      raw.item_list,
      raw.products,
      raw.entries,
      raw.inventory,
    ].find((v) => Array.isArray(v) && v.length)

    const normalizeItem = (it: any) => {
      if (!it || typeof it !== "object") return null
      const name = it.name || it.title || it.item || it.product || it.material || ""
      const qty = it.quantity ?? it.qty ?? it.count ?? it.amount ?? it.quantity_value
      const unit = it.unit || it.units || it.uom || it.measure || undefined
      const sku = it.sku || it.code || undefined
      const confidence = it.confidence
      const metadata = it.metadata || it.meta || undefined
      if (!name && qty == null) return null
      return {
        name,
        quantity: typeof qty === "number" ? qty : Number(qty) || 0,
        unit,
        sku,
        confidence,
        metadata,
      }
    }

    const items = (candidateLists || []).map(normalizeItem).filter(Boolean)

    const object = {
      entity_type: inputData.entity_type,
      items: items.length ? items : (raw.items || []),
      summary: raw.summary,
    }

    console.log("[imageExtraction] extractItems output:", JSON.stringify(object, null, 2))
    return new StepResponse(object)
  }
);

// Step: Extra validations/normalizations
export const validateImageExtractionStep = createStep(
  "ai-image-validate-extraction",
  async (rawData: ImageExtractionAiResult) => {
    let inputData: ImageExtractionAiResult
    try {
      inputData = parseStepInput(extractionResultSchema, rawData, "validateExtraction");
    } catch (e: any) {
      throw new Error(`${IMAGE_EXTRACTION_VALIDATION_FAILED}: ${e?.message ?? e}`)
    }
    const normalized = {
      ...inputData,
      items: (inputData.items || []).map((i) => ({
        ...i,
        quantity: typeof i.quantity === "number" ? i.quantity : Number(i.quantity) || 0,
        unit: i.unit || undefined,
      })),
    };
    console.log("[imageExtraction] validateExtraction normalized:", JSON.stringify(normalized, null, 2));
    return new StepResponse(normalized);
  }
);

export const imageExtractionAiWorkflow = createWorkflow(
  "ai-image-extraction",
  (input: ImageExtractionAiInput) => {
    const extracted = extractImageItemsStep(input);
    const validated = validateImageExtractionStep(extracted);
    return new WorkflowResponse(validated);
  }
);
