/**
 * One text answer from a model, given standing instructions and a message list.
 *
 * This is what a Mastra `Agent` was to us for every agent that had no memory
 * and no tools: a system prompt, a model, and `generate(messages)`. It is the
 * AI SDK `generateText` call with the three things callers relied on kept:
 *
 *   1. the instructions go in as the SYSTEM prompt;
 *   2. messages may be a plain string, one message or a list, and an image part
 *      may still carry the old `mimeType` key (the AI SDK calls it `mediaType`);
 *   3. the error a caller catches is the PROVIDER's error. The AI SDK retries a
 *      retryable failure twice and then throws a `RetryError` that has no
 *      `statusCode` and no `responseBody` — so a caller testing for a 429
 *      would stop seeing rate limits. We rethrow the last underlying error.
 *
 * The result is the AI SDK result: read `.text`. There is no `.object`; a
 * caller that wants JSON reads the text through `lib/ai/model-json`, which is
 * what every caller already did (the pool of free models does not reliably
 * honour structured output).
 */
import { generateText, RetryError } from "ai"
import type { LanguageModel, ModelMessage } from "ai"

export type AgentMessage = { role: string; content: unknown }

export type AgentMessageInput = string | AgentMessage | AgentMessage[]

export type GenerateAgentTextInput = {
  /** A built AI SDK model. Resolve it where the container is; never hardcode one here. */
  model: LanguageModel
  /** The standing instructions, sent as the system prompt. */
  instructions: string
  messages: AgentMessageInput
}

/** PURE. An image part written for Mastra (`mimeType`) as the AI SDK reads it (`mediaType`). */
function toModelPart(part: unknown): unknown {
  if (!part || typeof part !== "object") return part
  const { mimeType, ...rest } = part as Record<string, unknown>
  if (mimeType === undefined) return part
  return rest.mediaType === undefined ? { ...rest, mediaType: mimeType } : rest
}

/** PURE. A string, one message or a list of messages, as an AI SDK message list. */
export function toModelMessages(input: AgentMessageInput): ModelMessage[] {
  if (typeof input === "string") {
    return [{ role: "user", content: input }]
  }
  const list = Array.isArray(input) ? input : [input]
  return list.map((message) => ({
    ...message,
    content: Array.isArray(message.content)
      ? message.content.map(toModelPart)
      : message.content,
  })) as ModelMessage[]
}

/** PURE. The provider error behind an AI SDK `RetryError`; any other error unchanged. */
export function unwrapRetryError(error: unknown): unknown {
  if (RetryError.isInstance(error) && error.lastError) return error.lastError
  return error
}

export async function generateAgentText(input: GenerateAgentTextInput) {
  try {
    return await generateText({
      model: input.model,
      system: input.instructions,
      messages: toModelMessages(input.messages),
    })
  } catch (error) {
    throw unwrapRetryError(error)
  }
}
