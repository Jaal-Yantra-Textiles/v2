/**
 * One assistant turn on Claude, or `null` when today's model should answer.
 *
 * Nothing reaches the browser until Claude says something or uses a tool.
 * Before that, any failure returns `null` and the caller goes on exactly as if
 * Claude did not exist. After it, the turn is never started again: a tool may
 * have written something, so the partner gets a plain message instead.
 */
import { stepCountIs, streamText, type ModelMessage, type UIMessageChunk } from "ai"

import { logAiUsage } from "../../mastra/services/ai-platforms"
import type { McpToolDef } from "../mcp-core"
import { callCostMicros, CLAUDE_MODEL, promptTokens, tokensOfStep, type CallTokens } from "./cost"
import { noticeStaff, reserveTurn, settleTurn } from "./ledger"
import { CACHE_5M, coreToolNames, resultForModel, withLoadedTools } from "./prompt"
import { claudeKeysFor, claudeModel, problemOf, restKeyAfter, type ClaudeKey, type ClaudeProblem } from "./provider"

export const MAX_STEPS = 8
const MAX_OUTPUT_TOKENS = 8_000
/** From here the next step must answer: 100K is where the price goes up 5x. */
const ANSWER_NOW_TOKENS = 80_000

/** The load balancer cuts a silent request at 60 s; today's model needs some of it. */
export const TIMES = { silentMs: 20_000, firstWordMs: 35_000, betweenMs: 60_000 }

const STOPPED =
  "I had to stop before finishing. Anything shown as done above did happen. Ask me to check how things stand before repeating a step."
const REFUSED = "I can't help with that one. Try asking for it in a different way."
const CUT = "That answer was cut off because it got too long. Ask me to continue."
const NO_WORDS = "The steps above ran, but I have no summary to add. Ask me about the result if something is unclear."

export type ClaudeTurnInput = {
  container: any
  logger: any
  partnerId: string
  partnerName?: string | null
  feature: string
  messages: ModelMessage[]
  tools: Record<string, any>
  enabled: McpToolDef[]
  onToolResults?: (results: any[]) => Promise<void>
  /** Tests only. */
  fetchImpl?: typeof fetch
  times?: Partial<typeof TIMES>
}

export async function startClaudeTurn(input: ClaudeTurnInput): Promise<ReadableStream<UIMessageChunk> | null> {
  // The newest message must be a question with words in it.
  if (!input.messages.some((m) => m.role === "user")) return null
  try {
    for (const key of await claudeKeysFor(input.container, input.partnerId)) {
      const reserved = await reserveTurn(input.container, {
        partnerId: input.partnerId,
        paidBy: key.paidBy,
        platformId: key.platformId,
        model: CLAUDE_MODEL,
        feature: input.feature,
      })
      if (!reserved.ok) {
        if (reserved.reason !== "not_enabled") {
          input.logger?.info?.(`[partner-claude] ${reserved.reason} for ${input.partnerId}: standard model answers`)
          await noticeStaff(input.container, input.partnerId, input.partnerName).catch(() => {})
        }
        continue
      }
      const attempt = await tryKey(input, key, reserved.id)
      if (attempt.stream) return attempt.stream
      // Only a dead key says nothing about the next one.
      if (attempt.problem !== "bad_key" && attempt.problem !== "no_credit") return null
    }
  } catch (e: any) {
    input.logger?.warn?.(`[partner-claude] not used: ${e?.name ?? "error"}`)
  }
  return null
}

async function tryKey(
  input: ClaudeTurnInput,
  key: ClaudeKey,
  callId: string
): Promise<{ stream: ReadableStream<UIMessageChunk>; problem?: undefined } | { stream?: undefined; problem: ClaudeProblem }> {
  const times = { ...TIMES, ...input.times }
  const startedAt = Date.now()
  const abort = new AbortController()
  const calls: CallTokens[] = []
  const toolResults: any[] = []
  let problem: { code: ClaudeProblem; status: number | null } | null = null
  let finishReason: string | undefined
  let answerNow = false
  let toolStarted = false
  let toolsRunning = 0
  /** A request is out whose usage we have not been told. */
  let open: { promptChars: number; outputChars: number } | null = null

  // ---- timers ----
  let idle: any
  const giveUp = () => {
    problem ??= { code: "timeout", status: null }
    abort.abort()
  }
  const firstWord = setTimeout(giveUp, times.firstWordMs)
  let committed = false
  const touch = () => {
    clearTimeout(idle)
    // A tool has its own limits; its running time is not Claude's silence.
    if (toolsRunning === 0) idle = setTimeout(giveUp, committed ? times.betweenMs : times.silentMs)
  }

  const tools = Object.fromEntries(
    Object.entries(input.tools).map(([name, t]) => [
      name,
      {
        ...t,
        toModelOutput: resultForModel,
        execute: async (...args: any[]) => {
          toolStarted = true
          toolsRunning++
          clearTimeout(idle)
          try {
            return await t.execute(...args)
          } finally {
            toolsRunning--
            touch()
          }
        },
      },
    ])
  )

  touch()
  const result = streamText({
    model: claudeModel(key, coreToolNames(input.enabled), () => answerNow, input.fetchImpl),
    messages: input.messages,
    tools,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    maxRetries: 1,
    abortSignal: abort.signal,
    stopWhen: stepCountIs(MAX_STEPS),
    providerOptions: { anthropic: { effort: "low", cacheControl: CACHE_5M } },
    prepareStep: ({ messages, stepNumber }) => {
      const last = calls.at(-1)
      open = { promptChars: JSON.stringify(messages).length, outputChars: 0 }
      answerNow =
        stepNumber === MAX_STEPS - 1 || (!!last && promptTokens(last) + last.output > ANSWER_NOW_TOKENS)
      return { messages: withLoadedTools(messages, input.enabled) }
    },
    onStepFinish: (step) => {
      toolResults.push(...(step.toolResults ?? []))
      const used = tokensOfStep(step)
      // A cut stream still "finishes" its step, with no usage: it stays open.
      if (!promptTokens(used)) return
      open = null
      calls.push(used)
      finishReason = step.finishReason
    },
    onError: ({ error }) => {
      problem ??= problemOf(error)
    },
  })
  const reader = result.toUIMessageStream({ sendReasoning: false, onError: () => "stopped" }).getReader()

  const close = async () => {
    clearTimeout(idle)
    clearTimeout(firstWord)
    // Cut off mid-answer: Claude bills it but told us nothing. Count high.
    const unknown = open && !(problem?.status && !open.outputChars) ? open : null
    const extraMicros = unknown
      ? callCostMicros({
          input: 0,
          cacheRead: 0,
          cacheWrite: Math.max(calls.length ? promptTokens(calls.at(-1)!) : 0, 20_000 + Math.ceil(unknown.promptChars / 3)),
          output: 500 + Math.ceil(unknown.outputChars / 3),
        })
      : 0
    const settle = () => settleTurn(input.container, callId, { calls, extraMicros, errorCode: problem?.code ?? null })
    await settle()
      .catch(settle)
      .catch(() => input.logger?.warn?.(`[partner-claude] ${callId} not settled; its reserve stays counted`))
    logAiUsage(input.logger, {
      feature: input.feature,
      role: key.paidBy === "jyt" ? "partner-claude:jyt" : "partner-claude:own",
      provider: "anthropic",
      source: "platform",
      platformId: key.platformId,
      model: CLAUDE_MODEL,
      ok: !problem,
      ms: Date.now() - startedAt,
      tokens: calls.reduce((n, c) => n + promptTokens(c) + c.output, 0),
      ...(problem ? { error: `${problem.code}${problem.status ? ` (${problem.status})` : ""}` } : {}),
    } as any)
    if (key.paidBy === "jyt") {
      await noticeStaff(input.container, input.partnerId, input.partnerName).catch(() => {})
    }
    if (toolResults.length) await input.onToolResults?.(toolResults).catch(() => {})
  }

  // ---- before the first word: still free to step aside ----
  const held: UIMessageChunk[] = []
  let ended = false
  while (!committed && !ended) {
    const { value, done } = await reader.read()
    touch()
    if (done || value.type === "error" || value.type === "abort") {
      ended = true
      break
    }
    held.push(value)
    committed = toolStarted || value.type === "tool-input-available" || (value.type === "text-delta" && !!value.delta)
  }
  clearTimeout(firstWord)
  if (ended && !toolStarted) {
    if (!problem && finishReason === "content-filter") {
      await close()
      return { stream: sayOnly(REFUSED) }
    }
    problem ??= { code: "empty", status: null }
    abort.abort()
    await close()
    restKeyAfter(key, problem.code)
    return { problem: problem.code }
  }

  // ---- committed: pass it on, and settle even if the browser goes away ----
  let gone = false
  const stream = new ReadableStream<UIMessageChunk>({
    start: async (controller) => {
      let wrote = false
      const send = (c: UIMessageChunk) => {
        if (c.type === "text-delta" && c.delta) {
          wrote = true
          if (open) open.outputChars += c.delta.length
        }
        if (!gone) controller.enqueue(c)
      }
      let finish: UIMessageChunk = { type: "finish" }
      held.forEach(send)
      try {
        while (!ended) {
          const { value, done } = await reader.read()
          touch()
          if (done || value.type === "error" || value.type === "abort") break
          if (value.type === "finish") finish = value
          else send(value)
        }
      } catch (e) {
        problem ??= problemOf(e)
      }
      const note = problem
        ? STOPPED
        : finishReason === "content-filter"
          ? REFUSED
          : finishReason === "length"
            ? CUT
            : wrote
              ? null
              : NO_WORDS
      if (note) say(note).forEach(send)
      send(finish)
      if (!gone) controller.close()
      await close()
      if (problem) restKeyAfter(key, problem.code)
    },
    cancel: () => {
      gone = true
    },
  })
  return { stream }
}

const say = (text: string): UIMessageChunk[] => [
  { type: "text-start", id: "note" },
  { type: "text-delta", id: "note", delta: text },
  { type: "text-end", id: "note" },
]

function sayOnly(text: string): ReadableStream<UIMessageChunk> {
  return new ReadableStream({
    start(controller) {
      const all: UIMessageChunk[] = [{ type: "start" }, ...say(text), { type: "finish" }]
      all.forEach((c) => controller.enqueue(c))
      controller.close()
    },
  })
}
