import {
  clientIpOf,
  createFixedWindowLimiter,
  createKeyedRateLimitMiddleware,
  type RateLimitConfig,
} from "../design-access/rate-limits"

/**
 * Limits for the public sign-up box.
 *
 * In-process, like the other public limiters: each server counts on its own.
 *
 * The IP comes from the leftmost `x-forwarded-for` (the storefront forwards
 * the shopper's address there), which a direct caller can make up. The
 * per-website ceiling is the one no caller can dodge: it has no key they
 * choose, so a script cannot fill one store's list without end.
 */
export const SIGNUP_LIMIT_PER_IP: RateLimitConfig = { windowMs: 10 * 60_000, max: 8 }
export const SIGNUP_LIMIT_PER_WEBSITE: RateLimitConfig = { windowMs: 60 * 60_000, max: 400 }

export const signupIpLimiter = createFixedWindowLimiter(SIGNUP_LIMIT_PER_IP)
export const signupWebsiteLimiter = createFixedWindowLimiter(SIGNUP_LIMIT_PER_WEBSITE)

/** POST /web/website/:domain/signup — per client IP, per site address. */
export const signupRateLimitMiddleware = createKeyedRateLimitMiddleware([
  {
    limiter: signupIpLimiter,
    keyOf: (req) => `ip:${clientIpOf(req)}:${String(req?.params?.domain || "").toLowerCase().slice(0, 120)}`,
  },
])
