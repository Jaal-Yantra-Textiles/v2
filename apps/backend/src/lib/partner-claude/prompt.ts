/**
 * The Claude request for the partner assistant, laid out so the prompt cache
 * works. Pure.
 *
 * Claude caches a byte-identical prefix, in the order tools, system, messages.
 * So nothing that varies may sit near the front:
 *
 *   tools     every tool, always, in registry order. All but a small core are
 *             marked `defer_loading`: declared, but not shown to the model.
 *   system    one fixed text for every partner.        <- cache breakpoint
 *   messages  the conversation. What a question adds (who the partner is, the
 *             tools of a domain, that domain's instructions) goes in a system
 *             message AFTER the question that brought it, and is worked out
 *             from the history alone, so the next turn rebuilds it exactly.
 *             What is true for this turn only (photos, what earlier chats
 *             found) goes at the end of the newest question.
 *
 * https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages
 */
import type { ModelMessage } from "ai"

import type { McpToolDef } from "../mcp-core"
import { PARTNER_BASE_PROMPT, PARTNER_IMAGE_SOP, domainSop } from "../assistant-context/sops"
import {
  LOAD_TOOLS_TOOL_NAME,
  matchDomains,
  selectPartnerToolSlice,
  toolsInDomains,
  widenedDomainsFromHistory,
} from "../../api/partners/mcp/lib/tool-slice"

/** About 40K tokens: far from the 100K where every token costs 5x. */
export const MAX_HISTORY_CHARS = 120_000
/** The window moves this many messages at a time, so it rarely moves. */
const WINDOW_STEP = 10
/** One tool result, as the model sees it. The screen still gets all of it. */
export const MAX_TOOL_RESULT_CHARS = 40_000

export const CLAUDE_SYSTEM = `${PARTNER_BASE_PROMPT}

${PARTNER_IMAGE_SOP}`

export const CACHE_5M = { type: "ephemeral" as const }

export type HistoryTurn = { role: "user" | "assistant"; text: string; domains: string[] }

/**
 * The conversation as plain turns, each with the tool domains it brought in:
 * a question by its words, an answer by what it loaded.
 */
export function historyTurns(raw: unknown): HistoryTurn[] {
  const turns: HistoryTurn[] = []
  let carried: string[] = []
  for (const m of Array.isArray(raw) ? raw : []) {
    const text = (
      Array.isArray(m?.parts)
        ? m.parts.filter((p: any) => p?.type === "text" && typeof p.text === "string").map((p: any) => p.text)
        : [String(m?.content ?? "")]
    )
      .join("\n")
      .trim()
    if (m?.role === "assistant") {
      // Its loaded domains take effect with the next question.
      carried = [...carried, ...widenedDomainsFromHistory([m])]
      if (text) turns.push({ role: "assistant", text, domains: [] })
      continue
    }
    // A `system` message from the browser is the partner's text, not ours.
    if (!text) continue
    turns.push({ role: "user", text, domains: [...new Set([...carried, ...matchDomains(text)])] })
    carried = []
  }

  const size = (from: number) => turns.slice(from).reduce((n, t) => n + t.text.length, 0)
  let from = 0
  while (from + WINDOW_STEP < turns.length && size(from) > MAX_HISTORY_CHARS) from += WINDOW_STEP
  const kept = turns.slice(from)
  while (kept.length && kept[0].role !== "user") kept.shift()
  return kept.map((t) =>
    t.text.length > MAX_HISTORY_CHARS ? { ...t, text: `${t.text.slice(0, MAX_HISTORY_CHARS)}\n[cut: too long]` } : t
  )
}

/** Tools the model sees from the first token. Everything else is deferred. */
export function coreToolNames(enabled: McpToolDef[]): Set<string> {
  return new Set([...selectPartnerToolSlice("", enabled).names, LOAD_TOOLS_TOOL_NAME, "run_plan"])
}

const additionMessage = (text: string, names: string[]): ModelMessage => ({
  role: "system",
  content: text,
  providerOptions: {
    anthropic: { toolChanges: names.map((toolName) => ({ type: "tool_addition", toolName })) },
  },
})

const offeredIn = (m: ModelMessage): string[] =>
  ((m.providerOptions?.anthropic as any)?.toolChanges ?? []).map((c: any) => c.toolName)

export function buildClaudeMessages(input: {
  turns: HistoryTurn[]
  enabled: McpToolDef[]
  /** Who the partner is. Fixed for a conversation. */
  identity?: string
  /** True for this turn only; may hold text from outside, so never `system`. */
  extras?: string[]
}): ModelMessage[] {
  const offered = coreToolNames(input.enabled)
  const seen = new Set<string>()
  const out: ModelMessage[] = [
    { role: "system", content: CLAUDE_SYSTEM, providerOptions: { anthropic: { cacheControl: CACHE_5M } } },
  ]
  let texts: string[] = input.identity ? [input.identity] : []
  let names: string[] = []

  input.turns.forEach((turn, i) => {
    const last = i === input.turns.length - 1
    const extras = last && turn.role === "user" ? (input.extras ?? []).filter(Boolean) : []
    out.push(
      extras.length
        ? {
            role: "user",
            content: [
              // The next turn has this text but not the extras: cache up to here.
              { type: "text", text: turn.text, providerOptions: { anthropic: { cacheControl: CACHE_5M } } },
              { type: "text", text: extras.join("\n\n") },
            ],
          }
        : ({ role: turn.role, content: turn.text } as ModelMessage)
    )
    for (const domain of turn.domains) {
      if (seen.has(domain)) continue
      seen.add(domain)
      const sop = domainSop("partner", domain)
      if (sop) texts.push(sop)
      for (const name of toolsInDomains([domain], input.enabled)) {
        if (!offered.has(name)) {
          offered.add(name)
          names.push(name)
        }
      }
    }
    // The API takes a system message only between a question and its answer.
    const answered = last || input.turns[i + 1].role === "assistant"
    if (turn.role === "user" && answered && (texts.length || names.length)) {
      out.push(additionMessage(texts.join("\n\n"), names))
      texts = []
      names = []
    }
  })
  return out
}

/**
 * Between steps: put the tools of a domain the model just loaded right after
 * that result. Worked out from the messages each time, because the SDK does
 * not carry a step's changed messages to the next one.
 */
export function withLoadedTools(messages: ModelMessage[], enabled: McpToolDef[]): ModelMessage[] {
  const offered = coreToolNames(enabled)
  messages.forEach((m) => offeredIn(m).forEach((n) => offered.add(n)))
  const out: ModelMessage[] = []
  for (const m of messages) {
    out.push(m)
    if (m.role !== "tool") continue
    const domains = m.content
      .filter((p: any) => p.type === "tool-result" && p.toolName === LOAD_TOOLS_TOOL_NAME)
      .flatMap((p: any) => (Array.isArray(p.output?.value?.domains) ? p.output.value.domains : []))
    const names = toolsInDomains(domains, enabled).filter((n) => !offered.has(n))
    if (!names.length) continue
    names.forEach((n) => offered.add(n))
    out.push(additionMessage("", names))
  }
  return out
}

/**
 * What the SDK has no option for: `defer_loading` on every tool outside the
 * core, and "answer without tools" that keeps the tools in the request. (The
 * SDK's own `toolChoice: "none"` drops them: the whole cached prefix is lost,
 * and the tool changes in the messages then point at nothing.)
 */
export function finishRequest(body: string, core: ReadonlySet<string>, answerNow: boolean): string {
  const parsed = JSON.parse(body)
  if (!Array.isArray(parsed.tools)) return body
  parsed.tools = parsed.tools.map((t: any) => (core.has(t.name) ? t : { ...t, defer_loading: true }))
  if (answerNow) parsed.tool_choice = { type: "none" }
  return JSON.stringify(parsed)
}

/** What the model reads of a tool result. */
export function resultForModel(output: unknown): { type: "json"; value: any } | { type: "text"; value: string } {
  const json = JSON.stringify(output ?? null)
  if (json.length <= MAX_TOOL_RESULT_CHARS) return { type: "json", value: JSON.parse(json) }
  return {
    type: "text",
    value:
      json.slice(0, MAX_TOOL_RESULT_CHARS) +
      "\n[cut: the result was longer. Ask for fewer rows, or for one record, to see the rest.]",
  }
}
