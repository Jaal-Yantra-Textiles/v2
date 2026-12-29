import { getMarketingRedis } from "../../modules/marketing/cache"
import {
  clientIpOf,
  createFixedWindowLimiter,
  createKeyedRateLimitMiddleware,
  type RateLimitConfig,
} from "../design-access/rate-limits"

/**
 * Limits for the public "ask the guides" box. Every new question is two paid
 * model calls, so the daily ceiling is the one that decides the bill.
 */
export const ASK_LIMIT_PER_VISITOR: RateLimitConfig = { windowMs: 10 * 60_000, max: 8 }
export const ASK_LIMIT_PER_VISITOR_DAY: RateLimitConfig = { windowMs: 24 * 60 * 60_000, max: 40 }
/** So one bad hour cannot use up everyone's day. */
export const ASK_LIMIT_PER_HOUR: RateLimitConfig = { windowMs: 60 * 60_000, max: 60 }
export const ASK_DAILY_LIMIT = 300

export const askVisitorLimiter = createFixedWindowLimiter(ASK_LIMIT_PER_VISITOR)
export const askVisitorDayLimiter = createFixedWindowLimiter(ASK_LIMIT_PER_VISITOR_DAY)
export const askHourLimiter = createFixedWindowLimiter(ASK_LIMIT_PER_HOUR)

/**
 * Who is asking. The API is reachable only through Cloudflare, which sets
 * `cf-connecting-ip` itself, so a caller cannot make it up the way they can
 * the first `x-forwarded-for` entry. One IPv6 line is a whole /64, so it
 * counts as one visitor.
 */
export const visitorKeyOf = (req: any): string => {
  const cf = req?.headers?.["cf-connecting-ip"]
  const ip = String((Array.isArray(cf) ? cf[0] : cf) || clientIpOf(req)).trim().toLowerCase()
  if (!ip.includes(":") || ip.includes(".")) return `ip:${ip.slice(0, 64)}`
  const [head, tail] = ip.split("::")
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const full =
    tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
  return `ip:${full.slice(0, 4).map((h) => h.replace(/^0+(?=.)/, "")).join(":")}::/64`
}

export const docsAskRateLimitMiddleware = createKeyedRateLimitMiddleware([
  { limiter: askVisitorLimiter, keyOf: visitorKeyOf },
  { limiter: askVisitorDayLimiter, keyOf: visitorKeyOf },
])

/** `DOCS_ASK_DAILY_LIMIT` changes the ceiling; 0 switches asking off. */
export const dailyLimit = (env: Record<string, string | undefined> = process.env): number => {
  const raw = env.DOCS_ASK_DAILY_LIMIT?.trim()
  if (!raw) return ASK_DAILY_LIMIT
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : ASK_DAILY_LIMIT
}

type Counter = { incr: (key: string) => Promise<number>; expire: (key: string, s: number) => Promise<unknown> }

const REDIS_WAIT_MS = 1_500
let local = { day: "", count: 0 }

const within = <T>(p: Promise<T>, ms: number): Promise<T> => {
  let t: ReturnType<typeof setTimeout>
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      t = setTimeout(() => reject(new Error("redis did not answer")), ms)
    }),
  ]).finally(() => clearTimeout(t))
}

/**
 * Count one paid question against today, for every server together (Redis).
 * Counted BEFORE the model is called. If the count cannot be kept in
 * production the answer is no: an uncounted question is an unlimited bill.
 */
export const takeFromDailyBudget = async (
  opts: { redis?: Counter | null; env?: Record<string, string | undefined>; now?: () => number } = {}
): Promise<"ok" | "spent" | "unknown"> => {
  const env = opts.env ?? process.env
  const max = dailyLimit(env)
  if (max === 0) return "spent"
  const day = new Date((opts.now ?? Date.now)()).toISOString().slice(0, 10)
  const redis = opts.redis !== undefined ? opts.redis : (getMarketingRedis() as Counter | null)
  if (!redis) {
    if (env.NODE_ENV === "production") return "unknown"
    if (local.day !== day) local = { day, count: 0 }
    return ++local.count > max ? "spent" : "ok"
  }
  try {
    const key = `docs-ask:day:${day}`
    const count = await within(redis.incr(key), REDIS_WAIT_MS)
    if (count === 1) void redis.expire(key, 2 * 24 * 60 * 60).catch(() => {})
    return count > max ? "spent" : "ok"
  } catch {
    return "unknown"
  }
}
