/** What the partner gets when Claude works, fails early, or fails half way. */
jest.mock("../ledger", () => ({ reserveTurn: jest.fn(), settleTurn: jest.fn(), noticeStaff: jest.fn() }))
jest.mock("../provider", () => ({ ...jest.requireActual("../provider"), claudeKeysFor: jest.fn() }))

import { jsonSchema, tool } from "ai"

import * as ledgerModule from "../ledger"
import * as providerModule from "../provider"
import { startClaudeTurn } from "../turn"
import { buildClaudeMessages, historyTurns, MAX_TOOL_RESULT_CHARS, resultForModel } from "../prompt"
import { fakeClaude, type FakeStep } from "./fake-claude"

const ledger = ledgerModule as unknown as Record<"reserveTurn" | "settleTurn" | "noticeStaff", jest.Mock>
const claudeKeysFor = providerModule.claudeKeysFor as jest.Mock

const OWN = { paidBy: "partner", platformId: "plat_own", apiKey: "sk-ant-own-secret" }
const JYT = { paidBy: "jyt", platformId: "plat_jyt", apiKey: "sk-ant-jyt-secret" }

const lines: string[] = []
const logger = { info: (l: string) => lines.push(l), warn: (l: string) => lines.push(l) }
let write: jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  lines.length = 0
  ledger.reserveTurn.mockImplementation(async (_c: any, i: any) => ({ ok: true, id: `call_${i.paidBy}` }))
  ledger.settleTurn.mockResolvedValue(true)
  ledger.noticeStaff.mockResolvedValue(undefined)
  claudeKeysFor.mockResolvedValue([JYT])
  write = jest.fn(async () => ({ ok: true, id: "x_1" }))
})

async function turn(steps: FakeStep[] | ((b: any, n: number) => FakeStep), opts: any = {}) {
  const fake = fakeClaude(steps)
  const stream = await startClaudeTurn({
    container: {},
    logger,
    partnerId: "partner_test",
    feature: "test",
    enabled: [],
    tools: {
      save_thing: tool({ inputSchema: jsonSchema({ type: "object", properties: {} }), execute: write as any }),
    },
    messages: buildClaudeMessages({ turns: historyTurns([{ role: "user", content: "save it" }]), enabled: [] }),
    fetchImpl: fake.fetchImpl,
    times: { silentMs: 80, firstWordMs: 200, betweenMs: 80 },
    ...opts,
  })
  const chunks: any[] = []
  if (stream) {
    const reader = stream.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      chunks.push(value)
    }
  }
  await new Promise((r) => setTimeout(r, 10))
  const text = chunks.filter((c) => c.type === "text-delta").map((c) => c.delta).join("|")
  return { stream, chunks, text, requests: fake.requests }
}
const settled = () => ledger.settleTurn.mock.calls.map(([, id, r]: any) => ({ id, ...r }))

it("answers, and settles once with what each step used", async () => {
  const r = await turn([
    { call: { name: "save_thing", input: {} }, usage: { input: 10, read: 900, write: 50, output: 30 } },
    { say: "Saved.", usage: { input: 5, read: 950, write: 40, output: 6 } },
  ])
  expect(r.text).toBe("Saved.")
  expect(r.chunks.at(-1).type).toBe("finish")
  expect(settled()).toEqual([
    {
      id: "call_jyt",
      extraMicros: 0,
      errorCode: null,
      calls: [
        { input: 10, cacheRead: 900, cacheWrite: 50, output: 30 },
        { input: 5, cacheRead: 950, cacheWrite: 40, output: 6 },
      ],
    },
  ])
})

describe("before Claude has said or done anything, today's model takes over", () => {
  it.each<[string, FakeStep, string]>([
    ["a key that is refused", { status: 401, message: "invalid x-api-key" }, "bad_key"],
    ["no credit left", { status: 400, message: "Your credit balance is too low to access the Anthropic API." }, "no_credit"],
    ["a request it does not take", { status: 400, message: "messages: bad shape" }, "bad_request"],
    ["silence", "hang", "timeout"],
    ["an empty answer", { say: "" }, "empty"],
  ])("%s", async (_n, step, code) => {
    const r = await turn([step])
    expect(r.stream).toBeNull()
    expect(settled()).toMatchObject([{ id: "call_jyt", errorCode: code }])
    // An early refusal costs nothing; silence may have been billed.
    if (code === "timeout") expect(settled()[0].extraMicros).toBeGreaterThan(0)
    else expect(settled()[0].extraMicros).toBe(0)
  })

  it("an overloaded service, after one retry", async () => {
    const r = await turn(() => ({ status: 529, message: "Overloaded" }), { times: {} })
    expect(r.stream).toBeNull()
    expect(r.requests).toHaveLength(2)
    expect(ledger.reserveTurn).toHaveBeenCalledTimes(1)
    expect(settled()).toMatchObject([{ errorCode: "unavailable", extraMicros: 0 }])
  }, 15_000)

  it("a limit that is reached: Claude is not asked at all", async () => {
    ledger.reserveTurn.mockResolvedValue({ ok: false, reason: "partner_limit" })
    const r = await turn([])
    expect(r.stream).toBeNull()
    expect(r.requests).toHaveLength(0)
    expect(ledger.noticeStaff).toHaveBeenCalled()
  })

  it("a database that is down", async () => {
    ledger.reserveTurn.mockRejectedValue(new Error("connection refused"))
    expect((await turn([])).stream).toBeNull()
  })
})

describe("the order of keys", () => {
  it("their own first; JYT's only when their key is dead", async () => {
    claudeKeysFor.mockResolvedValue([OWN, JYT])
    const r = await turn([{ status: 401, message: "no" }, { say: "Hello" }])
    expect(r.requests.map((q) => q.headers["x-api-key"])).toEqual([OWN.apiKey, JYT.apiKey])
    expect(settled().map((s) => [s.id, s.errorCode])).toEqual([["call_partner", "bad_key"], ["call_jyt", null]])
  })
  it("a slow own key does not make the partner wait twice", async () => {
    claudeKeysFor.mockResolvedValue([OWN, JYT])
    const r = await turn(["hang", { say: "never" }])
    expect(r.stream).toBeNull()
    expect(r.requests).toHaveLength(1)
  })
})

describe("after something was shown or done, the turn is never started again", () => {
  it.each<[string, FakeStep]>([
    ["an error", { status: 400, message: "bad" }],
    ["silence", "hang"],
    ["a cut stream", { say: "I sav", then: "error" }],
    ["a frozen stream", { say: "I sav", then: "hang" }],
  ])("a tool ran, then %s", async (_n, second) => {
    const r = await turn([{ call: { name: "save_thing", input: {} } }, second])
    expect(r.stream).not.toBeNull()
    expect(write).toHaveBeenCalledTimes(1)
    expect(r.text).toMatch(/I had to stop before finishing/)
    // An `error` part would show a Retry button, and Retry would save it again.
    expect(r.chunks.map((c) => c.type)).not.toContain("error")
    expect(settled()).toHaveLength(1)
    expect(settled()[0].calls).toHaveLength(1)
  })

  it("words, then a break: the words stay and the cut answer is counted", async () => {
    const r = await turn([{ say: "You have two", then: "error" }])
    expect(r.text).toMatch(/^You have two\|I had to stop/)
    expect(settled()[0].errorCode).toBe("unavailable")
    expect(settled()[0].extraMicros).toBeGreaterThan(0)
  })

  it("a slow tool is not mistaken for a silent Claude", async () => {
    write.mockImplementation(() => new Promise((r) => setTimeout(() => r({ ok: true }), 250)))
    const r = await turn([{ call: { name: "save_thing", input: {} } }, { say: "Saved." }])
    expect(r.text).toBe("Saved.")
  })

  it("the browser goes away: the turn still settles", async () => {
    const fake = fakeClaude([{ call: { name: "save_thing", input: {} } }, { say: "Saved." }])
    const stream = await startClaudeTurn({
      container: {}, logger, partnerId: "partner_test", feature: "test", enabled: [],
      tools: { save_thing: tool({ inputSchema: jsonSchema({ type: "object", properties: {} }), execute: write as any }) },
      messages: [{ role: "user", content: "save it" }],
      fetchImpl: fake.fetchImpl,
    })
    await stream!.cancel()
    await new Promise((r) => setTimeout(r, 100))
    expect(settled()).toMatchObject([{ errorCode: null }])
    expect(settled()[0].calls).toHaveLength(2)
  })
})

describe("how an answer ends", () => {
  it("a refusal is said plainly and is not passed to another model", async () => {
    const r = await turn([{ stop: "refusal" }])
    expect(r.text).toMatch(/can't help with that/)
    expect(r.requests).toHaveLength(1)
  })
  it("an answer that got too long says so", async () => {
    expect((await turn([{ say: "One, two", stop: "max_tokens" }])).text).toMatch(/One, two\|That answer was cut off/)
  })
  it("the last step has to answer, so a turn never ends on a silent tool", async () => {
    const r = await turn((body, n) =>
      body.tool_choice?.type === "none" ? { say: "Here is what I have." } : { call: { name: "save_thing", input: { n } } }
    )
    expect(r.requests).toHaveLength(8)
    expect(r.text).toBe("Here is what I have.")
    // Its tools stay in the request, or the cache and the tool changes break.
    expect(r.requests[7].body.tools).toEqual(r.requests[0].body.tools)
  })
  it("a prompt near the 5x price has to answer now", async () => {
    const r = await turn((body) =>
      body.tool_choice?.type === "none"
        ? { say: "Enough." }
        : { call: { name: "save_thing", input: {} }, usage: { input: 1000, read: 85_000 } }
    )
    expect(r.requests).toHaveLength(2)
  })
})

it("keeps keys and provider messages out of the log and the stream", async () => {
  const a = await turn([{ status: 401, message: "invalid x-api-key sk-ant-jyt-secret" }])
  const b = await turn([{ say: "Hi", then: "error" }])
  const all = JSON.stringify([lines, a.chunks, b.chunks, settled()])
  expect(lines.length).toBeGreaterThan(0)
  expect(all).not.toContain("sk-ant")
  expect(all).not.toContain("Overloaded")
})

it("cuts a huge tool result for the model and says so", () => {
  expect(resultForModel({ a: 1 })).toEqual({ type: "json", value: { a: 1 } })
  const big = resultForModel({ rows: "x".repeat(MAX_TOOL_RESULT_CHARS + 10) })
  expect(big.type).toBe("text")
  expect(big.value).toMatch(/cut: the result was longer/)
})
