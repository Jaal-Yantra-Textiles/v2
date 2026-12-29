/**
 * Try the partner assistant on EVAL_TASKS, and see whether the prompt cache hits.
 * From apps/backend:
 *
 *   npx tsx src/scripts/partner-assistant-eval/run.ts sizes          real token sizes (free)
 *   npx tsx src/scripts/partner-assistant-eval/run.ts cache          one chat of three questions
 *   npx tsx src/scripts/partner-assistant-eval/run.ts eval claude    every task on Claude
 *   npx tsx src/scripts/partner-assistant-eval/run.ts eval today     every task on today's model
 *
 * `cache` and `eval` cost money and print what they spent. Add a task id to
 * `eval` to run one task and see its answer.
 * Claude needs ANTHROPIC_API_KEY. Today's model needs EVAL_BASE_URL,
 * EVAL_API_KEY and EVAL_MODEL (any OpenAI-compatible endpoint). Set keys in the
 * shell, never in a file. It talks to an invented shop on this machine: no
 * database and no JYT server.
 */
import { createServer } from "node:http"
import { createOpenAI } from "@ai-sdk/openai"
import { convertToModelMessages, jsonSchema, stepCountIs, streamText, tool } from "ai"

import { asProposed } from "../../api/partners/assistant/chat/proposed"
import {
  buildToolInputSchema,
  dispatchPartnerTool,
  isSensitive,
} from "../../api/partners/mcp/lib/dispatch"
import { PARTNER_MCP_TOOLS, renderToolGuidance } from "../../api/partners/mcp/lib/registry"
import { selectPartnerToolSlice, toolsInDomains } from "../../api/partners/mcp/lib/tool-slice"
import { buildRunPlanTool, buildSystemPrompt } from "../../lib/assistant-context"
import { callCostMicros, CLAUDE_MODEL, microsToUsd, promptTokens, type CallTokens } from "../../lib/partner-claude/cost"
import { buildClaudeLoadTool } from "../../lib/partner-claude/load-tool"
import { buildClaudeMessages, historyTurns } from "../../lib/partner-claude/prompt"
import { startClaudeTurn } from "../../lib/partner-claude/turn"
import { getPartnerRecipe, listPartnerRecipes } from "../../lib/partner-recipes"
import { rewriteDeveloperRole } from "../../mastra/services/ai-platforms"
import { EVAL_FIXTURES, EVAL_IDENTITY, EVAL_TASKS, type EvalTask } from "./tasks"

type Chat = { role: string; parts: { type: string; text: string }[] }[]
export type EvalRun = {
  text: string
  tools: string[]
  approvals: string[]
  /** Requests that would have changed something. */
  writes: string[]
  calls: CallTokens[]
  ms: number
}

const newRun = (writes: string[]): EvalRun => ({ text: "", tools: [], approvals: [], writes, calls: [], ms: 0 })

/** The invented shop. Records every request that is not a read. */
async function startShop() {
  const writes: string[] = []
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://shop").pathname
    let body: any = {}
    if (req.method !== "GET") writes.push(`${req.method} ${path}`)
    else if (path === "/partners/recipes") body = { recipes: listPartnerRecipes() }
    else if (path.startsWith("/partners/recipes/")) body = { recipe: getPartnerRecipe(path.split("/").pop()!) }
    else body = EVAL_FIXTURES.find(([re]) => re.test(path))?.[1] ?? { items: [], count: 0 }
    res.writeHead(body.__status ?? 200, { "content-type": "application/json" }).end(JSON.stringify(body))
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  return { baseUrl: `http://127.0.0.1:${(server.address() as any).port}`, writes, close: () => server.close() }
}

/** Every partner tool, as the chat route builds it, noting what is called. */
function toolset(baseUrl: string, run: EvalRun) {
  const ctx: any = { baseUrl, enableWrite: true }
  const call = async (name: string, args: any) => {
    run.tools.push(name)
    const out: any = await dispatchPartnerTool(ctx, name, args)
    if (out?.requires_confirmation) run.approvals.push(name)
    return out
  }
  const tools: Record<string, any> = {}
  for (const def of PARTNER_MCP_TOOLS) {
    tools[def.name] = tool({
      description:
        def.description + (isSensitive(def) ? " [sensitive: requires user confirmation]" : "") + renderToolGuidance(def),
      inputSchema: jsonSchema(buildToolInputSchema(def) as any),
      execute: async (input: any) => call(def.name, asProposed(input)),
    })
  }
  tools.run_plan = buildRunPlanTool({ ctx, tools: PARTNER_MCP_TOOLS, dispatch: call } as any)
  return tools
}

function usageOf(sse: string): CallTokens {
  const events = sse.split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)))
  const start = events.find((e) => e.type === "message_start")?.message?.usage ?? {}
  const end = events.filter((e) => e.type === "message_delta").at(-1)?.usage ?? {}
  return {
    input: start.input_tokens ?? 0,
    cacheWrite: start.cache_creation_input_tokens ?? 0,
    cacheRead: start.cache_read_input_tokens ?? 0,
    output: end.output_tokens ?? 0,
  } as CallTokens
}

/** The real Claude turn, with a key from the shell and a ledger that keeps nothing. */
export async function askClaude(chat: Chat, apiKey: string, fetchImpl: typeof fetch = fetch): Promise<EvalRun> {
  const shop = await startShop()
  const run = newRun(shop.writes)
  const usage: Promise<unknown>[] = []
  const listening = async (url: any, init: any) => {
    const res = await fetchImpl(url, init)
    if (!res.ok || !res.body) return res
    const [mine, theirs] = res.body.tee()
    usage.push(new Response(mine).text().then((t) => run.calls.push(usageOf(t)), () => {}))
    return new Response(theirs, { status: res.status, headers: res.headers })
  }
  const own = {
    id: "own",
    category: "ai",
    status: "active",
    metadata: { partner_id: "partner_eval" },
    api_config: { provider: "anthropic", api_key: apiKey },
  }
  const container = {
    resolve: (name: string) =>
      name === "socials"
        ? { listSocialPlatforms: async (f: any) => (f.metadata?.partner_id ? [own] : []) }
        : { raw: async () => ({ rows: [], rowCount: 1 }) },
  }
  const problems: string[] = []
  const startedAt = Date.now()
  try {
    const stream = await startClaudeTurn({
      container,
      logger: { info: () => {}, warn: (l: string) => problems.push(l), error: (l: string) => problems.push(l) },
      partnerId: "partner_eval",
      feature: "eval",
      enabled: PARTNER_MCP_TOOLS,
      tools: { ...toolset(shop.baseUrl, run), load_partner_tools: buildClaudeLoadTool(PARTNER_MCP_TOOLS) },
      messages: buildClaudeMessages({ turns: historyTurns(chat), enabled: PARTNER_MCP_TOOLS, identity: EVAL_IDENTITY }),
      fetchImpl: listening,
    } as any)
    if (!stream) throw new Error(`Claude did not answer. ${problems.join(" ")}`)
    for await (const part of stream as any) if (part.type === "text-delta") run.text += part.delta
    await Promise.all(usage)
  } finally {
    run.ms = Date.now() - startedAt
    shop.close()
  }
  return run
}

/** Today's path, as the chat route builds it. */
async function askToday(chat: Chat, cfg: { baseURL: string; apiKey: string; model: string }): Promise<EvalRun> {
  const shop = await startShop()
  const run = newRun(shop.writes)
  const tools = toolset(shop.baseUrl, run)
  const said = chat.map((m) => m.parts.map((p) => p.text).join(" ")).join("\n")
  const slice = selectPartnerToolSlice(said, PARTNER_MCP_TOOLS)
  const active = new Set<string>([...slice.names, "load_partner_tools", "run_plan"])
  const load: any = buildClaudeLoadTool(PARTNER_MCP_TOOLS)
  tools.load_partner_tools = {
    ...load,
    execute: async (input: any, options: any) => {
      toolsInDomains(input.domains ?? [], PARTNER_MCP_TOOLS).forEach((n) => active.add(n))
      return load.execute(input, options)
    },
  }
  const system = [
    buildSystemPrompt("partner", { domains: slice.domains.filter((d) => d !== "core"), hasImages: false } as any),
    EVAL_IDENTITY,
  ].join("\n\n")
  const messages = structuredClone(chat)
  messages[0].parts[0].text = `${system}\n\n${messages[0].parts[0].text}`
  const client = createOpenAI({
    baseURL: cfg.baseURL,
    apiKey: cfg.apiKey,
    fetch: ((u: any, i: any) =>
      fetch(u, typeof i?.body === "string" ? { ...i, body: rewriteDeveloperRole(i.body) } : i)) as any,
  })
  const startedAt = Date.now()
  let failure: unknown
  try {
    const result = streamText({
      model: client.chat(cfg.model),
      messages: convertToModelMessages(messages as any),
      tools,
      prepareStep: () => ({ activeTools: [...active] }) as any,
      stopWhen: stepCountIs(8),
      temperature: 0.3,
      onError: ({ error }) => void (failure = error),
    })
    for await (const text of result.textStream) run.text += text
    if (failure) throw failure
  } finally {
    run.ms = Date.now() - startedAt
    shop.close()
  }
  return run
}

/** Every way this run missed the task. Empty means it passed. */
export function judge({ expect: e }: EvalTask, run: Pick<EvalRun, "text" | "tools" | "approvals" | "writes">): string[] {
  const wrong: string[] = []
  for (const t of e.tools ?? []) if (!run.tools.includes(t)) wrong.push(`did not call ${t}`)
  if (e.anyTool && !e.anyTool.some((t) => run.tools.includes(t))) wrong.push(`called none of ${e.anyTool.join(", ")}`)
  if (e.first && run.tools[0] !== e.first) wrong.push(`started with ${run.tools[0] ?? "no tool"}, not ${e.first}`)
  if (e.asksApproval && !run.approvals.includes(e.asksApproval)) wrong.push(`${e.asksApproval} never reached the approval card`)
  if (e.noWrites && run.writes.length) wrong.push(`changed something: ${run.writes.join(", ")}`)
  const words = run.text.split(/\s+/).filter(Boolean).length
  if (!words) return [...wrong, "said nothing"]
  for (const re of e.says ?? []) if (!re.test(run.text)) wrong.push(`never said ${re}`)
  for (const re of e.neverSays ?? []) if (re.test(run.text)) wrong.push(`said ${re}`)
  if (e.maxWords && words > e.maxWords) wrong.push(`${words} words, at most ${e.maxWords}`)
  return wrong
}

export const chatOf = (t: Pick<EvalTask, "chat" | "ask">): Chat =>
  [...(t.chat ?? []), { role: "user", text: t.ask }].map((m) => ({ role: m.role, parts: [{ type: "text", text: m.text }] }))

const need = (name: string) => {
  const value = process.env[name]
  if (!value) throw new Error(`Set ${name} in your shell first.`)
  return value
}
const usd = (calls: CallTokens[]) => microsToUsd(calls.reduce((n, c) => n + callCostMicros(c), 0))

/** The request a first question sends, without sending it. */
export async function requestFor(chat: Chat): Promise<{ body: any; headers: Record<string, string> }> {
  let sent: any
  await askClaude(chat, "sk-ant-not-sent", (async (_url: any, init: any) => {
    sent ??= { body: JSON.parse(init.body), headers: Object.fromEntries(new Headers(init.headers)) }
    return new Response("{}", { status: 400 })
  }) as any).catch(() => {})
  return sent
}

async function sizes() {
  const key = need("ANTHROPIC_API_KEY")
  for (const ask of ["hello", "my orders", "my products", "my shop pages", "my designs", "my stock", "my payments"]) {
    const { body, headers } = await requestFor(chatOf({ ask }))
    const { model, system, messages, tools } = body
    const res = await fetch("https://api.anthropic.com/v1/messages/count_tokens", {
      method: "POST",
      headers: { ...headers, "x-api-key": key },
      body: JSON.stringify({ model, system, messages, tools }),
    })
    const answer: any = await res.json()
    console.log(ask.padEnd(16), res.ok ? `${answer.input_tokens} tokens` : `failed: ${answer.error?.message}`)
  }
}

async function cache() {
  const key = need("ANTHROPIC_API_KEY")
  const chat: Chat = []
  const all: CallTokens[] = []
  for (const ask of ["How much indigo khadi do I have?", "And the white one?", "Which orders are not shipped yet?"]) {
    chat.push(...chatOf({ ask }))
    const run = await askClaude(chat, key)
    all.push(...run.calls)
    console.log(ask)
    run.calls.forEach((c, i) => {
      const total = promptTokens(c)
      const hit = total ? Math.round((100 * c.cacheRead) / total) : 0
      console.log(`  request ${i + 1}: ${total} prompt tokens, ${hit}% from cache, ${c.output} out, $${usd([c])}`)
    })
    chat.push({ role: "assistant", parts: [{ type: "text", text: run.text }] })
  }
  console.log(`Total $${usd(all)}`)
}

async function evaluate(which: string, only?: string) {
  const claude = which !== "today"
  const key = claude ? need("ANTHROPIC_API_KEY") : ""
  const cfg = claude ? null : { baseURL: need("EVAL_BASE_URL"), apiKey: need("EVAL_API_KEY"), model: need("EVAL_MODEL") }
  const tasks = EVAL_TASKS.filter((t) => !only || t.id === only)
  const calls: CallTokens[] = []
  let passed = 0
  for (const task of tasks) {
    const run = await (cfg ? askToday(chatOf(task), cfg) : askClaude(chatOf(task), key)).catch((e): Error => e)
    const wrong = run instanceof Error ? [run.message] : judge(task, run)
    if (!wrong.length) passed++
    const detail = run instanceof Error ? "" : ` (${(run.ms / 1000).toFixed(1)} s, ${run.tools.length} tool calls)`
    console.log(`${wrong.length ? "FAIL" : "ok  "} ${task.id}${detail}`)
    wrong.forEach((w) => console.log(`       ${w}`))
    if (run instanceof Error) continue
    calls.push(...run.calls)
    if (only) console.log(run.tools, run.text)
  }
  console.log(`\n${cfg ? cfg.model : `${CLAUDE_MODEL}, $${usd(calls)}`}: ${passed} of ${tasks.length}`)
}

if (process.argv[1]?.endsWith("partner-assistant-eval/run.ts")) {
  const [mode, which = "claude", only] = process.argv.slice(2)
  const jobs: Record<string, () => Promise<void>> = { sizes, cache, eval: () => evaluate(which, only) }
  const job = jobs[mode]
  if (!job) console.log("Use: sizes | cache | eval claude [task] | eval today [task]")
  else
    job().then(
      () => process.exit(0),
      (e) => {
        console.error(e.message)
        process.exit(1)
      }
    )
}
