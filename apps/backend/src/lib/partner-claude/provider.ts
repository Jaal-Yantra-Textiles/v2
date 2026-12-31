/**
 * Whose Claude key answers for a partner, and what a failure means.
 *
 * Order: the partner's own key, then JYT's when staff switched it on. JYT's
 * key lives on ONE External Platform row with the role below and is used on
 * JYT's own server only; a dedicated store never holds it.
 */
import { createHash } from "node:crypto"
import { createAnthropic } from "@ai-sdk/anthropic"

import { isStoreInstance } from "../instance-profile"
import { getAiPlatformForRole } from "../../mastra/services/ai-platforms"
import { SOCIALS_MODULE } from "../../modules/socials"
import { isOwnedBy, pickDefaultAccount } from "../../modules/socials/lib/partner-providers"
import { decryptApiKey } from "../../modules/socials/utils/token-helpers"
import { CLAUDE_MODEL } from "./cost"
import type { PaidBy } from "./ledger"
import { finishRequest } from "./prompt"

/** Role of the shared row in Settings > External Platforms. */
export const JYT_CLAUDE_ROLE = "ai_partner_claude"

export type ClaudeKey = { paidBy: PaidBy; platformId: string; apiKey: string }

/** The partner's own Claude account in use: their default one. */
export async function findOwnClaudeRow(container: any, partnerId: string): Promise<any | null> {
  const own = await listOwnClaudeRows(container, partnerId)
  return pickDefaultAccount(own, "ai") ?? own[0] ?? null
}

export async function listOwnClaudeRows(container: any, partnerId: string): Promise<any[]> {
  const rows = await container
    .resolve(SOCIALS_MODULE)
    .listSocialPlatforms({ category: "ai", metadata: { partner_id: partnerId } }, { take: 50 })
  return (rows ?? []).filter((r: any) => isOwnedBy(r, partnerId) && r.api_config?.provider === "anthropic")
}

/** JYT's shared key, or null when staff have not saved one. */
export async function findJytClaudeKey(container: any): Promise<ClaudeKey | null> {
  if (isStoreInstance()) return null
  const row = await getAiPlatformForRole(container, JYT_CLAUDE_ROLE)
  return row?.providerType === "anthropic"
    ? { paidBy: "jyt", platformId: row.platformId, apiKey: row.apiKey }
    : null
}

/** Keys to try, best first. Whether JYT's may be used is decided at reserve. */
export async function claudeKeysFor(container: any, partnerId: string): Promise<ClaudeKey[]> {
  const keys: ClaudeKey[] = []
  const own = await findOwnClaudeRow(container, partnerId)
  if (own?.status === "active") {
    const apiKey = decryptApiKey(own.api_config ?? {}, container)
    if (apiKey) keys.push({ paidBy: "partner", platformId: own.id, apiKey })
  }
  const jyt = await findJytClaudeKey(container)
  if (jyt) keys.push(jyt)
  return keys.filter((k) => !isResting(k))
}

export function claudeModel(
  key: Pick<ClaudeKey, "apiKey">,
  core: ReadonlySet<string>,
  answerNow: () => boolean = () => false,
  fetchImpl: typeof fetch = fetch
) {
  return createAnthropic({
    apiKey: key.apiKey,
    fetch: (url, init) =>
      fetchImpl(
        url as any,
        typeof init?.body === "string" ? { ...init, body: finishRequest(init.body, core, answerNow()) } : init
      ),
  })(CLAUDE_MODEL)
}

export type ClaudeProblem =
  | "bad_key"
  | "no_credit"
  | "busy"
  | "unavailable"
  | "bad_request"
  | "timeout"
  | "empty"

/** A code only. The provider's message can quote the request, so it stays here. */
export function problemOf(error: any): { code: ClaudeProblem; status: number | null } {
  const e = error?.lastError ?? error?.error ?? error
  const status = Number(e?.statusCode) || null
  const text = `${e?.message ?? ""} ${e?.responseBody ?? ""}`.toLowerCase()
  const code = ((): ClaudeProblem => {
    if (text.includes("credit balance") || status === 402) return "no_credit"
    if (status === 401 || status === 403) return "bad_key"
    if (status === 429) return "busy"
    if (status && status < 500) return "bad_request"
    if (e?.name === "AbortError" || e?.name === "TimeoutError") return "timeout"
    return "unavailable"
  })()
  return { code, status }
}

/** A dead key fails every question the same way: skip it for ten minutes. */
const REST_MS = 10 * 60_000
const resting = new Map<string, number>()
const restKey = (k: ClaudeKey) => createHash("sha256").update(`${k.platformId}:${k.apiKey}`).digest("hex")

export function restKeyAfter(key: ClaudeKey, code: ClaudeProblem): void {
  if (code === "bad_key" || code === "no_credit") resting.set(restKey(key), Date.now() + REST_MS)
}
function isResting(key: ClaudeKey): boolean {
  const until = resting.get(restKey(key))
  if (until === undefined) return false
  if (until > Date.now()) return true
  resting.delete(restKey(key))
  return false
}
export const clearRestingKeys = () => resting.clear()
