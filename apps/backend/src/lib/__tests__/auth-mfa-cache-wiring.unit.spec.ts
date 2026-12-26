/**
 * Regression guard for the MFA lockout of #1849.
 *
 * MFA challenges are not in Postgres. `@medusajs/auth` keeps them in a cache
 * under `auth:mfa:challenge:<id>`, and the same cache backs the failed-attempt
 * counter and OAuth `setState`/`getState`.
 *
 * WHICH cache changed in Medusa 2.24:
 *
 *   up to 2.23   the deprecated CACHE module   (`Modules.CACHE`, "cache")
 *   from 2.24    the CACHING module            (`Modules.CACHING`, "caching")
 *
 * They are different keys and neither satisfies the other. Prod once had the
 * one Auth read on the in-memory fallback; with two medusa-server tasks behind
 * the ALB the challenge was written to one task's process memory and verified
 * on the other — a coin flip, 7 lockouts in 2m11s.
 *
 * So on 2.24 the registration that must not be lost is the CACHING module WITH
 * its Redis provider: with no provider listed the module quietly uses its
 * memory provider, which is the same outage. The comment beside it cannot fail
 * a build. Hence these.
 *
 * 🔴 The assertions run on the config with COMMENTS STRIPPED. Both configs
 * discuss `cache-redis` in prose, so a raw `toContain` would pass on a config
 * that only mentions a module. The last test pins that distinction so this
 * file cannot quietly degrade into a grep for its own documentation.
 */
import fs from "fs"
import path from "path"

const CONFIG_DIR = path.join(__dirname, "..", "..", "..")

/**
 * The `resolve:` targets of the modules actually registered in `file`.
 *
 * Comments are dropped line-wise rather than by regex: a `//`-anywhere strip
 * would also eat the `http://localhost:9000/...` OAuth callback URLs, and
 * these files carry several.
 */
const registeredModules = (file: string): string[] => {
  const lines = fs.readFileSync(path.join(CONFIG_DIR, file), "utf8").split("\n")
  const found: string[] = []
  let inBlockComment = false

  for (const line of lines) {
    const trimmed = line.trim()
    if (inBlockComment) {
      if (trimmed.includes("*/")) inBlockComment = false
      continue
    }
    if (trimmed.startsWith("/*")) {
      if (!trimmed.includes("*/")) inBlockComment = true
      continue
    }
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue

    const match = trimmed.match(/^resolve:\s*["']([^"']+)["']/)
    if (match) found.push(match[1])
  }
  return found
}

const CACHE_REDIS = "@medusajs/medusa/cache-redis"
const CACHING = "@medusajs/medusa/caching"
const CACHING_REDIS = "@medusajs/caching-redis"

describe("auth MFA cache wiring", () => {
  // The outage guard. Without the Redis provider the caching module falls back
  // to process memory, and MFA breaks only on multi-task deployments — which
  // is precisely why it shipped the first time.
  it("puts the CACHING module on Redis in medusa-config.prod.ts", () => {
    const modules = registeredModules("medusa-config.prod.ts")
    expect(modules).toContain(CACHING)
    expect(modules).toContain(CACHING_REDIS)
  })

  // Dev is one process: the memory provider is right there, and no Redis
  // provider may be required to boot.
  it("keeps dev on the caching module without a Redis provider", () => {
    const dev = registeredModules("medusa-config.ts")
    expect(dev).toContain(CACHING)
    expect(dev).not.toContain(CACHING_REDIS)
  })

  // Self-test: dev mentions `cache-redis` and `caching-redis` in comments and
  // registers neither. If this ever passes-by-containing, the parser has
  // started reading prose and the assertions above are worthless.
  it("does not count a commented-out registration as registered", () => {
    const dev = registeredModules("medusa-config.ts")
    const source = fs.readFileSync(path.join(CONFIG_DIR, "medusa-config.ts"), "utf8")
    expect(dev).not.toContain(CACHE_REDIS)
    expect(source).toContain(CACHE_REDIS)
    expect(source).toContain(CACHING_REDIS)
  })
})
