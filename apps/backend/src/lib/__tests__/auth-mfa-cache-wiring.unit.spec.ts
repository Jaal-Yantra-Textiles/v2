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
 * So the registration that must not be lost is the CACHING module WITH its
 * Redis provider as the default. Prod is several processes (server tasks, the
 * worker, blue and green during a cutover); on the memory provider each one
 * holds its own challenges, which is the same outage. The comment beside the
 * registration cannot fail a build. Hence these.
 *
 * The deprecated Cache module (`@medusajs/medusa/cache-redis`) was removed
 * from every config after the 2.24 upgrade (#3065): nothing in Medusa 2.24.3
 * or in this repo resolves `Modules.CACHE`, and Medusa no longer registers it
 * by default, so resolving it throws. It is asserted ABSENT below so nobody
 * re-adds it believing it still backs sign-in.
 *
 * 🔴 The assertions run on the config with COMMENTS STRIPPED. The configs
 * discuss `cache-redis` in prose, so a raw `toContain` would pass on a config
 * that only mentions a module. The last test pins that distinction so this
 * file cannot quietly degrade into a grep for its own documentation.
 */
import fs from "fs"
import path from "path"

const CONFIG_DIR = path.join(__dirname, "..", "..", "..")

/**
 * The lines of `file` that are code.
 *
 * Comments are dropped line-wise rather than by regex: a `//`-anywhere strip
 * would also eat the `http://localhost:9000/...` OAuth callback URLs, and
 * these files carry several.
 */
const codeLines = (file: string): string[] => {
  const lines = fs.readFileSync(path.join(CONFIG_DIR, file), "utf8").split("\n")
  const code: string[] = []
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
    code.push(trimmed)
  }
  return code
}

/** The `resolve:` targets of the modules actually registered in `file`. */
const registeredModules = (file: string): string[] =>
  codeLines(file)
    .map((line) => line.match(/^resolve:\s*["']([^"']+)["']/)?.[1])
    .filter((target): target is string => !!target)

/**
 * The `{ ... }` object literal that registers `target` in `file`, comments
 * stripped — the module's own block including its options and providers.
 * `null` when the module is not registered.
 */
const moduleBlock = (file: string, target: string): string | null => {
  const code = codeLines(file).join("\n")
  const at = code.search(new RegExp(`resolve:\\s*["']${target}["']`))
  if (at < 0) return null

  let start = -1
  for (let i = at, depth = 0; i >= 0; i--) {
    if (code[i] === "}") depth++
    else if (code[i] === "{") {
      if (depth === 0) {
        start = i
        break
      }
      depth--
    }
  }
  if (start < 0) return null

  for (let i = start, depth = 0; i < code.length; i++) {
    if (code[i] === "{") depth++
    else if (code[i] === "}") {
      depth--
      if (depth === 0) return code.slice(start, i + 1)
    }
  }
  return null
}

const CACHE_REDIS = "@medusajs/medusa/cache-redis"
const CACHE_INMEMORY = "@medusajs/medusa/cache-inmemory"
const CACHING = "@medusajs/medusa/caching"
const CACHING_REDIS = "@medusajs/caching-redis"

describe("auth MFA cache wiring", () => {
  // The outage guard. Without the Redis provider the caching module holds
  // challenges in process memory, and two-step sign-in breaks only on
  // multi-process deployments — which is precisely why it shipped the first
  // time.
  it("registers the CACHING module in medusa-config.prod.ts", () => {
    expect(registeredModules("medusa-config.prod.ts")).toContain(CACHING)
  })

  // Asserted INSIDE the caching module's own block: a `caching-redis` line
  // elsewhere in the file (another module's provider list, a leftover) must
  // not satisfy this.
  it("gives the prod CACHING module its Redis provider, as the default, on REDIS_URL", () => {
    const block = moduleBlock("medusa-config.prod.ts", CACHING)
    expect(block).not.toBeNull()

    const provider = block!.match(
      /providers:\s*\[\s*(\{[\s\S]*?resolve:\s*["']@medusajs\/caching-redis["'][\s\S]*?\})\s*,?\s*\]/
    )?.[1]
    expect(provider).toBeDefined()
    expect(provider).toMatch(/is_default:\s*true/)
    expect(provider).toMatch(/redisUrl:\s*process\.env\.REDIS_URL/)
  })

  // The memory provider next to Redis is a second place a challenge could
  // land; prod must have exactly one store for sign-in state.
  it("does not switch on the memory provider in prod", () => {
    expect(moduleBlock("medusa-config.prod.ts", CACHING)).not.toMatch(/in_memory/)
  })

  // Removed in #3065. Re-adding it changes nothing for sign-in (Auth reads
  // the CACHING module) and only opens another Redis connection per process.
  it.each(["medusa-config.prod.ts", "medusa-config.ts", "medusa-config.dev.ts"])(
    "does not register the deprecated Cache module in %s",
    (file) => {
      const modules = registeredModules(file)
      expect(modules).not.toContain(CACHE_REDIS)
      expect(modules).not.toContain(CACHE_INMEMORY)
    }
  )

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
    expect(dev).not.toContain(CACHING_REDIS)
    expect(source).toContain(CACHE_REDIS)
    expect(source).toContain(CACHING_REDIS)
    expect(moduleBlock("medusa-config.ts", CACHING_REDIS)).toBeNull()
  })
})
