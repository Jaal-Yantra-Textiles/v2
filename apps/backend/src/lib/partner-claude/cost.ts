/**
 * What a Claude call costs, and which month it belongs to. Pure.
 *
 * Prices: https://platform.claude.com/docs/en/about-claude/pricing (read
 * 2026-12-29). Haiku 5.5 has two cards, chosen per request by prompt length:
 * above 100K tokens everything in that request costs 5x.
 */
export const CLAUDE_MODEL = "claude-haiku-5-5"
export const LONG_PROMPT_TOKENS = 100_000

/** USD per million tokens = micro-dollars per token. */
const CARD = {
  short: { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5 },
  long: { input: 0.5, cacheWrite: 0.625, cacheRead: 0.05, output: 2.5 },
}

export type CallTokens = {
  /** Not read from and not written to the cache. */
  input: number
  cacheWrite: number
  cacheRead: number
  output: number
}

export const promptTokens = (t: CallTokens) => t.input + t.cacheWrite + t.cacheRead

/** Cost of ONE request in micro-dollars, rounded up. */
export function callCostMicros(t: CallTokens): number {
  const card = promptTokens(t) > LONG_PROMPT_TOKENS ? CARD.long : CARD.short
  const micros =
    t.input * card.input + t.cacheWrite * card.cacheWrite + t.cacheRead * card.cacheRead + t.output * card.output
  // The small step back keeps float dust (12500.000000002) from adding one.
  return Math.max(0, Math.ceil(micros - 1e-6))
}

/** An AI SDK step's numbers. Anthropic's `input_tokens` leaves the cache out. */
export function tokensOfStep(step: { usage?: any; providerMetadata?: any }): CallTokens {
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0)
  return {
    input: n(step.usage?.inputTokens),
    output: n(step.usage?.outputTokens),
    cacheRead: n(step.usage?.cachedInputTokens),
    cacheWrite: n(step.providerMetadata?.anthropic?.cacheCreationInputTokens),
  }
}

/**
 * The billing month `now` falls in, in UTC. A reset day the month does not
 * have (31 in February) becomes its last day.
 */
export function billingPeriod(resetDay: number, now = new Date()): { start: Date; end: Date } {
  const day = Math.min(31, Math.max(1, Math.trunc(resetDay) || 1))
  const at = (y: number, m: number) => {
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
    return new Date(Date.UTC(y, m, Math.min(day, last)))
  }
  const [y, m] = [now.getUTCFullYear(), now.getUTCMonth()]
  const here = at(y, m)
  return now >= here ? { start: here, end: at(y, m + 1) } : { start: at(y, m - 1), end: here }
}

export const microsToUsd = (m: number) => Math.round(m / 100) / 10_000
export const usdToMicros = (usd: number) => Math.round(usd * 1_000_000)
