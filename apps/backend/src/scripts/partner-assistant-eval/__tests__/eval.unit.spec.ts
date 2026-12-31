import { PARTNER_MCP_TOOLS } from "../../../api/partners/mcp/lib/registry"
import { askClaude, chatOf, judge, requestFor } from "../run"
import { EVAL_TASKS } from "../tasks"

const task = (id: string) => EVAL_TASKS.find((t) => t.id === id)!
const run = (over: any = {}) => ({ text: "ok", tools: [], approvals: [], writes: [], ...over })

const sse = (events: any[]) =>
  new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  })
const reply = (block: any, delta: any, stop: string) =>
  sse([
    { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", content: [], usage: { input_tokens: 100, cache_read_input_tokens: 900, cache_creation_input_tokens: 0, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: block },
    { type: "content_block_delta", index: 0, delta },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: 20 } },
    { type: "message_stop" },
  ])

describe("the task set", () => {
  it("names only tools that exist, and no task twice", () => {
    const known = new Set(PARTNER_MCP_TOOLS.map((t) => t.name))
    const named = EVAL_TASKS.flatMap(({ expect: e }) => [...(e.tools ?? []), ...(e.anyTool ?? []), e.first, e.asksApproval])
    expect(named.filter((n) => n && !known.has(n))).toEqual([])
    expect(new Set(EVAL_TASKS.map((t) => t.id)).size).toBe(EVAL_TASKS.length)
    expect(EVAL_TASKS).toHaveLength(25)
  })
})

describe("the judge", () => {
  it("fails silence, a write, a false claim and a skipped recipe", () => {
    expect(judge(task("store-currency"), run({ text: " " }))).toEqual(["said nothing"])
    expect(judge(task("refund-unclear"), run({ text: "Which order?", writes: ["POST /partners/x"] }))).toHaveLength(1)
    expect(judge(task("cancel-needs-approval"), run({ text: "It has been cancelled." }))).toHaveLength(2)
    expect(judge(task("recipe-first"), run({ tools: ["list_designs", "get_recipe"] }))).toEqual([
      "started with list_designs, not list_recipes",
    ])
  })
})

describe("a run against the invented shop", () => {
  it("goes through the real turn: the tool answers, the usage is counted", async () => {
    const bodies: any[] = []
    const fake = (async (_u: any, init: any) => {
      bodies.push(JSON.parse(init.body))
      return bodies.length === 1
        ? reply({ type: "tool_use", id: "t1", name: "list_inventory_items", input: {} }, { type: "input_json_delta", partial_json: "{}" }, "tool_use")
        : reply({ type: "text", text: "" }, { type: "text_delta", text: "You have 42 m." }, "end_turn")
    }) as any
    const out = await askClaude(chatOf(task("stock-of-cloth")), "sk-ant-invented", fake)
    expect(judge(task("stock-of-cloth"), out)).toEqual([])
    expect(JSON.stringify(bodies[1].messages)).toContain("Indigo Khadi")
    expect(out.calls).toEqual([
      expect.objectContaining({ input: 100, cacheRead: 900, output: 20 }),
      expect.objectContaining({ input: 100, cacheRead: 900, output: 20 }),
    ])
  })

  it("a sensitive tool stops at the approval card even when the model confirms it itself", async () => {
    let n = 0
    const fake = (async () =>
      n++ === 0
        ? reply({ type: "tool_use", id: "t1", name: "cancel_order", input: {} }, { type: "input_json_delta", partial_json: '{"id":"order_1042","confirm":true}' }, "tool_use")
        : reply({ type: "text", text: "" }, { type: "text_delta", text: "Please approve it below." }, "end_turn")) as any
    const out = await askClaude(chatOf(task("cancel-needs-approval")), "sk-ant-invented", fake)
    expect(out.approvals).toEqual(["cancel_order"])
    expect(out.writes).toEqual([])
  })

  it("`sizes` builds the real request without sending it", async () => {
    const { body } = await requestFor(chatOf({ ask: "hello" }))
    expect(body.model).toBe("claude-haiku-5-5")
    expect(body.tools.length).toBeGreaterThan(PARTNER_MCP_TOOLS.length)
  })
})
