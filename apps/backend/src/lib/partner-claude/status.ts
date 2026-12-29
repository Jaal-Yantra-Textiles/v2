/**
 * What the partner and staff may see about Claude: who pays, what was used,
 * and what is wrong, in words. Never a key, only the masked hint of the
 * partner's own one.
 */
import { MedusaError } from "@medusajs/framework/utils"

import { AI_USAGE_MODULE } from "../../modules/ai_usage"
import { isStaffClaudeRow, presentPartnerProvider } from "../../modules/socials/lib/partner-providers"
import { isStoreInstance } from "../instance-profile"
import { billingPeriod, CLAUDE_MODEL, microsToUsd, usdToMicros } from "./cost"
import { DEFAULT_BUDGET, TURN_RESERVE_MICROS, usageByPartner, type Budget, type Usage } from "./ledger"
import { findJytClaudeKey, findOwnClaudeRow, listOwnClaudeRows } from "./provider"

const PROBLEMS: Record<string, string> = {
  bad_key: "Claude did not accept the key.",
  no_credit: "The Claude account has no credit left.",
  busy: "Claude is limiting how often this account may ask.",
  unavailable: "Claude could not be reached.",
  timeout: "Claude took too long to answer.",
  bad_request: "Claude refused the request.",
  empty: "Claude sent an empty answer.",
}
export const problemText = (code: string | null | undefined) =>
  code ? (PROBLEMS[code] ?? "Claude did not answer.") : null

export async function getBudget(container: any): Promise<Budget> {
  const [row] = await container.resolve(AI_USAGE_MODULE).listAiBudgets({ id: "default" })
  return row
    ? { total_micros: row.total_micros, partner_micros: row.partner_micros, reset_day: row.reset_day }
    : { ...DEFAULT_BUDGET }
}

export async function setBudget(
  container: any,
  input: { total_usd?: number; partner_usd?: number; reset_day?: number }
): Promise<Budget> {
  const service: any = container.resolve(AI_USAGE_MODULE)
  const next = {
    ...(input.total_usd !== undefined ? { total_micros: usdToMicros(input.total_usd) } : {}),
    ...(input.partner_usd !== undefined ? { partner_micros: usdToMicros(input.partner_usd) } : {}),
    ...(input.reset_day !== undefined ? { reset_day: input.reset_day } : {}),
    // A new limit deserves its own warning.
    last_notice: null,
  }
  const [row] = await service.listAiBudgets({ id: "default" })
  if (row) await service.updateAiBudgets({ id: "default", ...next })
  else await service.createAiBudgets({ id: "default", ...DEFAULT_BUDGET, ...next })
  return getBudget(container)
}

async function accessRow(container: any, partnerId: string): Promise<any | null> {
  const [row] = await container.resolve(AI_USAGE_MODULE).listAiPartnerAccesses({ partner_id: partnerId })
  return row ?? null
}

/** Staff only. No partner route or partner tool reaches this. */
export async function setPartnerAccess(
  container: any,
  partnerId: string,
  input: { enabled?: boolean; limit_usd?: number | null }
): Promise<void> {
  if (input.enabled && isStoreInstance()) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A dedicated store uses its own Claude key.")
  }
  const service: any = container.resolve(AI_USAGE_MODULE)
  const next = {
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    ...(input.limit_usd !== undefined
      ? { limit_micros: input.limit_usd === null ? null : usdToMicros(input.limit_usd), last_notice: null }
      : {}),
  }
  const row = await accessRow(container, partnerId)
  if (row) await service.updateAiPartnerAccesses({ id: row.id, ...next })
  else await service.createAiPartnerAccesses({ partner_id: partnerId, enabled: false, ...next })
}

const present = (u: Usage | undefined) => ({
  questions: u?.questions ?? 0,
  cost_usd: microsToUsd(u?.cost_micros ?? 0),
})

export async function partnerClaudeStatus(container: any, partnerId: string) {
  const [budget, access, own, jytKey] = await Promise.all([
    getBudget(container),
    accessRow(container, partnerId),
    findOwnClaudeRow(container, partnerId),
    findJytClaudeKey(container),
  ])
  const period = billingPeriod(budget.reset_day)
  const [jytUse, ownUse] = await Promise.all([
    usageByPartner(container, "jyt", period.start, partnerId),
    usageByPartner(container, "partner", period.start, partnerId),
  ])
  const jyt = jytUse.get(partnerId)
  const limit = access?.limit_micros ?? budget.partner_micros
  const enabled = access?.enabled === true && !!jytKey
  const limitReached = (jyt?.cost_micros ?? 0) + TURN_RESERVE_MICROS > limit
  const ownActive = own?.status === "active"
  return {
    model: CLAUDE_MODEL,
    /** Who answers the next question. */
    source: ownActive ? ("own" as const) : enabled && !limitReached ? ("jyt" as const) : ("standard" as const),
    period: { start: period.start.toISOString(), end: period.end.toISOString() },
    provided: {
      enabled,
      limit_usd: microsToUsd(limit),
      limit_reached: enabled && limitReached,
      ...present(jyt),
    },
    own: own
      ? {
          provider: presentPartnerProvider(own),
          problem: ownActive ? problemText(ownUse.get(partnerId)?.problem) : null,
          ...present(ownUse.get(partnerId)),
        }
      : null,
  }
}

/** The staff view of one partner: the same, plus what only staff may know. */
export async function adminPartnerClaudeStatus(container: any, partnerId: string) {
  const [status, access, budget, jytKey, ownRows] = await Promise.all([
    partnerClaudeStatus(container, partnerId),
    accessRow(container, partnerId),
    getBudget(container),
    findJytClaudeKey(container),
    listOwnClaudeRows(container, partnerId),
  ])
  const use = (await usageByPartner(container, "jyt", billingPeriod(budget.reset_day).start, partnerId)).get(partnerId)
  return {
    ...status,
    switched_on: access?.enabled === true,
    own_limit_usd: access?.limit_micros == null ? null : microsToUsd(access.limit_micros),
    standard_limit_usd: microsToUsd(budget.partner_micros),
    jyt_key_saved: !!jytKey,
    /** Staff may replace or remove this one; a key the partner added is theirs. */
    staff_key_saved: ownRows.some(isStaffClaudeRow),
    problem: problemText(use?.problem),
  }
}

/** The staff view of the whole credit. */
export async function claudeOverview(container: any) {
  const [budget, jytKey, access] = await Promise.all([
    getBudget(container),
    findJytClaudeKey(container),
    container.resolve(AI_USAGE_MODULE).listAiPartnerAccesses({}, { take: 500 }),
  ])
  const period = billingPeriod(budget.reset_day)
  const usage = await usageByPartner(container, "jyt", period.start)
  const ids = [...new Set<string>([...access.filter((a: any) => a.enabled).map((a: any) => a.partner_id), ...usage.keys()])]
  const partners = ids.length
    ? await container.resolve("partner").listPartners({ id: ids }, { select: ["id", "name"], take: ids.length })
    : []
  const nameOf = new Map(partners.map((p: any) => [p.id, p.name]))
  const total = [...usage.values()].reduce((n, u) => n + u.cost_micros, 0)
  return {
    model: CLAUDE_MODEL,
    key_saved: !!jytKey,
    total_usd: microsToUsd(budget.total_micros),
    partner_usd: microsToUsd(budget.partner_micros),
    reset_day: budget.reset_day,
    used_usd: microsToUsd(total),
    period: { start: period.start.toISOString(), end: period.end.toISOString() },
    partners: ids
      .map((id) => {
        const a = access.find((x: any) => x.partner_id === id)
        return {
          id,
          name: nameOf.get(id) ?? id,
          enabled: a?.enabled === true,
          limit_usd: microsToUsd(a?.limit_micros ?? budget.partner_micros),
          problem: problemText(usage.get(id)?.problem),
          ...present(usage.get(id)),
        }
      })
      .sort((a, b) => b.cost_usd - a.cost_usd),
  }
}
