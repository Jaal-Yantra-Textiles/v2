import { readFileSync, readdirSync, statSync } from "fs"
import { join } from "path"
import { config } from "../visual-flow-event-trigger"

/**
 * Every payment_submission.* event the backend emits must be one the
 * visual-flow trigger subscribes to. `config.event` is an allowlist: an event
 * missing from it is dropped silently, which is how the partner payout
 * WhatsApp flow sat inert until 2026-11-29.
 */
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (name === "__tests__" || name === "node_modules") return []
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : []
  })

describe("payment submission events reach visual flows", () => {
  const subscribed = new Set((config as any).event as string[])
  const emitted = new Set<string>()
  for (const file of walk(join(__dirname, "../../workflows"))) {
    for (const m of readFileSync(file, "utf8").matchAll(/"(payment_submission\.(?:created|drafted|submitted|paid|rejected))"/g)) {
      emitted.add(m[1])
    }
  }

  it("finds the emitters (guards the scan itself)", () => {
    expect(emitted.has("payment_submission.created")).toBe(true)
    expect(emitted.has("payment_submission.paid")).toBe(true)
  })

  it.each(["created", "drafted", "submitted", "paid", "rejected"])("subscribes payment_submission.%s", (e) => {
    expect(subscribed.has(`payment_submission.${e}`)).toBe(true)
  })

  it("subscribes every emitted payment_submission event", () => {
    expect([...emitted].filter((e) => !subscribed.has(e))).toEqual([])
  })
})
