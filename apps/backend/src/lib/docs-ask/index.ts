import { generateText } from "ai"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { buildChatModel, getAiPlatformsForRole, logAiUsage } from "../../mastra/services/ai-platforms"
import { providerGateKey, resolveMaxConcurrency, withProviderSlot } from "../ai/provider-gate"
import { getGuideIndex } from "./guide-index"
import { askHourLimiter, takeFromDailyBudget } from "./limits"
import {
  answerInstructions,
  answerPrompt,
  ANSWER_MAX_TOKENS,
  cacheKeyOf,
  isCloudflareModel,
  pickPrompt,
  PICK_INSTRUCTIONS,
  PICK_MAX_TOKENS,
  readAnswer,
  readPick,
  redactQuestion,
  withOutputCap,
  type AskLanguage,
  type GuideSource,
} from "./pure"

export * from "./pure"
export * from "./limits"

const ROLE = "ai_search_chat"
const FEATURE = "web/docs/ask"
const CACHE_SECONDS = 7 * 24 * 60 * 60
const STEP_TIMEOUT_MS = 15_000

export type AskResult =
  | { status: "answered"; answer: string; language: AskLanguage; sources: GuideSource[] }
  | { status: "not_covered"; language: AskLanguage; sources: GuideSource[] }
  | { status: "busy" }
  | { status: "unavailable" }

/**
 * Answer one question from the published partner guides, or say they do not
 * cover it. Two small model calls: pick the sections, then answer from them.
 * No tools, no account data, no retries (a retry would be spent twice).
 */
export const askGuides = async (container: MedusaContainer, rawQuestion: string): Promise<AskResult> => {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const question = redactQuestion(rawQuestion)

  const index = await getGuideIndex((m) => logger?.warn?.(m))
  if (!index?.sections.length) return { status: "unavailable" }

  let cache: any = null
  try {
    cache = container.resolve(Modules.CACHING)
  } catch {
    /* answers are then just not remembered */
  }
  const key = cacheKeyOf(index.hash, question)
  const hit = (await cache?.get({ key }).catch(() => null)) as AskResult | null
  if (hit?.status === "answered" || hit?.status === "not_covered") return hit

  const platform = (await getAiPlatformsForRole(container, ROLE)).find((p) => !isCloudflareModel(p))
  if (!platform) {
    logger?.warn?.(`[docs-ask] no usable AI platform for ${ROLE}`)
    return { status: "unavailable" }
  }

  if (!askHourLimiter.hit("all").allowed) return { status: "busy" }
  const budget = await takeFromDailyBudget()
  if (budget !== "ok") {
    logger?.warn?.(`[docs-ask] not asked: daily budget ${budget}`)
    return { status: budget === "spent" ? "busy" : "unavailable" }
  }

  const ask = async (system: string, prompt: string, maxOutputTokens: number): Promise<string> => {
    const started = Date.now()
    const usage = {
      feature: FEATURE,
      role: ROLE,
      provider: platform.providerType,
      source: "platform" as const,
      model: platform.defaultModel ?? undefined,
      platformId: platform.platformId,
    }
    try {
      const res = await generateText({
        model: buildChatModel(withOutputCap(platform, maxOutputTokens)),
        system,
        messages: [{ role: "user", content: prompt }],
        maxOutputTokens,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(STEP_TIMEOUT_MS),
      })
      logAiUsage(logger, { ...usage, ok: true, ms: Date.now() - started, tokens: res.usage?.totalTokens })
      return res.text
    } catch (error) {
      logAiUsage(logger, { ...usage, ok: false, ms: Date.now() - started, error })
      throw error
    }
  }

  let result: AskResult
  try {
    result = await withProviderSlot(
      container,
      providerGateKey(platform),
      async (): Promise<AskResult> => {
        const pick = readPick(
          await ask(PICK_INSTRUCTIONS, pickPrompt(index.sections, question), PICK_MAX_TOKENS),
          index.sections
        )
        if (!pick) return { status: "unavailable" }
        if (!pick.sections.length) return { status: "not_covered", language: pick.language, sources: [] }

        const read = readAnswer(
          await ask(answerInstructions(pick.language), answerPrompt(pick.sections, question), ANSWER_MAX_TOKENS),
          pick.sections
        )
        if (!read) return { status: "unavailable" }
        if (read.known) {
          return { status: "answered", answer: read.answer, language: pick.language, sources: read.sources }
        }
        // Not an answer, but the nearest guides are still worth a look.
        return {
          status: "not_covered",
          language: pick.language,
          sources: pick.sections.slice(0, 3).map(({ title, heading, href }) => ({ title, heading, href })),
        }
      },
      { maxConcurrency: resolveMaxConcurrency(platform.providerType), waitMs: 4_000, ttlSeconds: 60, label: FEATURE }
    )
  } catch {
    return { status: "unavailable" }
  }

  if (result.status === "answered" || result.status === "not_covered") {
    await cache?.set({ key, data: result, ttl: CACHE_SECONDS }).catch(() => {})
  }
  // Only what the guides are missing, with emails and numbers already out.
  if (result.status === "not_covered") logger?.info?.(`[docs-ask] not covered: ${JSON.stringify(question)}`)
  return result
}
