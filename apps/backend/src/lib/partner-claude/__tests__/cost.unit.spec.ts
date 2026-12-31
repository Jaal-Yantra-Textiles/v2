import { billingPeriod, callCostMicros, tokensOfStep } from "../cost"

const t = (o: any) => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, ...o })

describe("what a call costs", () => {
  it.each([
    ["1M in small prompts of 100K", t({ input: 100_000 }), 10_000],
    ["cache write is 1.25x", t({ cacheWrite: 100_000 }), 12_500],
    ["cache read is a tenth", t({ cacheRead: 100_000 }), 1_000],
    ["output", t({ output: 100_000 }), 50_000],
    ["one token over 100K moves everything to the 5x card", t({ input: 100_001 }), 50_001],
    ["the cache counts towards the 100K", t({ input: 1, cacheRead: 100_000, output: 1000 }), 7_501],
    ["output does not", t({ input: 100_000, output: 8_000 }), 14_000],
    ["never rounds a paid call to nothing", t({ input: 1 }), 1],
    ["nothing used, nothing owed", t({}), 0],
  ])("%s", (_n, tokens, micros) => expect(callCostMicros(tokens)).toBe(micros))

  it("reads the SDK's step and survives missing numbers", () => {
    expect(
      tokensOfStep({
        usage: { inputTokens: 5, outputTokens: 7, cachedInputTokens: 9 },
        providerMetadata: { anthropic: { cacheCreationInputTokens: 11 } },
      })
    ).toEqual({ input: 5, output: 7, cacheRead: 9, cacheWrite: 11 })
    expect(tokensOfStep({ usage: { inputTokens: NaN, outputTokens: -4 } })).toEqual(t({}))
  })
})

describe("the billing month", () => {
  const at = (day: number, now: string) => {
    const p = billingPeriod(day, new Date(now))
    return [p.start.toISOString().slice(0, 10), p.end.toISOString().slice(0, 10)]
  }
  it.each([
    [1, "2026-12-29T10:00:00Z", ["2026-12-01", "2027-01-01"]],
    [17, "2026-12-16T23:59:59Z", ["2026-11-17", "2026-12-17"]],
    [17, "2026-12-17T00:00:00Z", ["2026-12-17", "2027-01-17"]],
    [31, "2027-02-27T12:00:00Z", ["2027-01-31", "2027-02-28"]],
    [31, "2027-02-28T00:00:00Z", ["2027-02-28", "2027-03-31"]],
    [30, "2027-01-05T00:00:00Z", ["2026-12-30", "2027-01-30"]],
  ])("day %s at %s", (day, now, want) => expect(at(day as number, now as string)).toEqual(want))
})
