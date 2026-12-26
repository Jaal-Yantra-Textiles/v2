import { Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import type { CompiledPlan } from "./compiler"

/**
 * #459 P1 — Redis-backed cache for compiled flow plans.
 *
 * The column on `visual_flow` is the source of truth; this is a read-through
 * accelerator so the executor doesn't re-load + re-derive the plan from
 * Postgres on every execution. Keyed by `flowId:hash` so a save (which changes
 * the hash) implicitly invalidates stale entries.
 *
 * Everything here is BEST-EFFORT: we resolve with `allowUnregistered` and
 * swallow all errors — a missing/broken cache must never break a save or an
 * execution.
 *
 * Uses the CACHING module (`Modules.CACHING`): Redis in prod, memory in dev.
 * Since Medusa 2.24 the deprecated Cache module (`Modules.CACHE`) is no longer
 * registered by default, so resolving it would silently turn this cache off
 * wherever a config does not list it. The API is an options object —
 * get({ key }) / set({ key, data, ttl }) — and `tags: []` with
 * `autoInvalidate: false` keeps entity events from clearing a plan: the hash
 * in the key is what invalidates.
 */

const TTL_SECONDS = 60 * 60 * 24 // 24h; correctness comes from the hash, not TTL

export const planCacheKey = (flowId: string, hash: string): string =>
  `vflow:plan:${flowId}:${hash}`

function resolveCache(container: MedusaContainer): any | null {
  try {
    return container.resolve(Modules.CACHING, { allowUnregistered: true } as any) ?? null
  } catch {
    return null
  }
}

export async function cacheCompiledPlan(
  container: MedusaContainer,
  flowId: string,
  plan: CompiledPlan
): Promise<void> {
  const cache = resolveCache(container)
  if (!cache) return
  try {
    await cache.set({
      key: planCacheKey(flowId, plan.hash),
      data: plan,
      ttl: TTL_SECONDS,
      tags: [],
      options: { autoInvalidate: false },
    })
  } catch {
    // best-effort
  }
}

export async function getCachedCompiledPlan(
  container: MedusaContainer,
  flowId: string,
  hash: string
): Promise<CompiledPlan | null> {
  const cache = resolveCache(container)
  if (!cache) return null
  try {
    return (await cache.get({ key: planCacheKey(flowId, hash) })) ?? null
  } catch {
    return null
  }
}
