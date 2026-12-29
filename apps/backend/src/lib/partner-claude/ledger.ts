/**
 * The money side of Claude for partners: reserve before a turn, settle after.
 *
 * Every reserve on JYT's credit takes one database lock, reads what this
 * billing month already holds (settled AND reserved) and adds its own row
 * before letting go, so parallel turns cannot pass a limit together.
 */
import { ContainerRegistrationKeys, generateEntityId, Modules } from "@medusajs/framework/utils"

import { billingPeriod, callCostMicros, microsToUsd, type CallTokens } from "./cost"

/**
 * Held for a turn until its real cost is known. A full turn on the short card,
 * 8 requests of 100K prompt tokens and 8K output, is $0.132; a turn is made to
 * answer before its prompt gets that long.
 */
export const TURN_RESERVE_MICROS = 150_000

export type PaidBy = "jyt" | "partner"
export type Budget = { total_micros: number; partner_micros: number; reset_day: number }
export const DEFAULT_BUDGET: Budget = { total_micros: 100_000_000, partner_micros: 45_000_000, reset_day: 1 }

const pgOf = (container: any) => container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
const rowsOf = (r: any): any[] => r?.rows ?? []

export async function readBudget(pg: any): Promise<Budget> {
  const [row] = rowsOf(
    await pg.raw(`select total_micros, partner_micros, reset_day from ai_budget where id = 'default' and deleted_at is null`)
  )
  return row
    ? { total_micros: Number(row.total_micros), partner_micros: Number(row.partner_micros), reset_day: Number(row.reset_day) }
    : { ...DEFAULT_BUDGET }
}

async function spent(pg: any, since: Date, partnerId: string) {
  const [row] = rowsOf(
    await pg.raw(
      `select coalesce(sum(cost_micros), 0) as total,
              coalesce(sum(cost_micros) filter (where partner_id = ?), 0) as partner
         from ai_model_call
        where paid_by = 'jyt' and created_at >= ? and deleted_at is null`,
      [partnerId, since]
    )
  )
  return { total: Number(row.total), partner: Number(row.partner) }
}

export type ReserveInput = {
  partnerId: string
  paidBy: PaidBy
  platformId?: string | null
  model: string
  feature: string
}
export type Reservation = { ok: true; id: string } | { ok: false; reason: "not_enabled" | "total_limit" | "partner_limit" }

export async function reserveTurn(container: any, input: ReserveInput): Promise<Reservation> {
  const id = generateEntityId("", "aicall")
  const add = (trx: any, micros: number) =>
    trx.raw(
      `insert into ai_model_call (id, partner_id, paid_by, platform_id, model, feature, status, cost_micros)
       values (?, ?, ?, ?, ?, ?, 'reserved', ?)`,
      [id, input.partnerId, input.paidBy, input.platformId ?? null, input.model, input.feature, micros]
    )
  const pg = pgOf(container)
  // Their own key, their own bill: recorded, never limited by us.
  if (input.paidBy === "partner") {
    await add(pg, 0)
    return { ok: true, id }
  }
  return await pg.transaction(async (trx: any) => {
    await trx.raw(`select pg_advisory_xact_lock(hashtext('ai-budget:jyt'))`)
    // Read inside the lock: staff may have switched them off a moment ago.
    const [access] = rowsOf(
      await trx.raw(`select enabled, limit_micros from ai_partner_access where partner_id = ? and deleted_at is null`, [
        input.partnerId,
      ])
    )
    if (access?.enabled !== true) return { ok: false, reason: "not_enabled" } as const
    const budget = await readBudget(trx)
    const used = await spent(trx, billingPeriod(budget.reset_day).start, input.partnerId)
    if (used.total + TURN_RESERVE_MICROS > budget.total_micros) return { ok: false, reason: "total_limit" } as const
    const partnerLimit = access.limit_micros === null ? budget.partner_micros : Number(access.limit_micros)
    if (used.partner + TURN_RESERVE_MICROS > partnerLimit) return { ok: false, reason: "partner_limit" } as const
    await add(trx, TURN_RESERVE_MICROS)
    return { ok: true, id } as const
  })
}

/**
 * Replace the reserve by the real cost. Only a row still `reserved` changes,
 * so settling twice (a retry, a late callback) cannot count a turn twice.
 */
export async function settleTurn(
  container: any,
  id: string,
  result: { calls: CallTokens[]; extraMicros?: number; errorCode?: string | null }
): Promise<boolean> {
  const sum = (k: keyof CallTokens) => result.calls.reduce((n, c) => n + Math.round(c[k]), 0)
  const cost = result.calls.reduce((n, c) => n + callCostMicros(c), 0) + (result.extraMicros ?? 0)
  const r = await pgOf(container).raw(
    `update ai_model_call
        set status = ?, error_code = ?, cost_micros = ?, requests = ?, input_tokens = ?,
            cache_write_tokens = ?, cache_read_tokens = ?, output_tokens = ?, updated_at = now()
      where id = ? and status = 'reserved'`,
    [
      result.errorCode ? "failed" : "done",
      result.errorCode ?? null,
      cost,
      result.calls.length,
      sum("input"),
      sum("cacheWrite"),
      sum("cacheRead"),
      sum("output"),
      id,
    ]
  )
  return (r?.rowCount ?? 0) > 0
}

export type Usage = {
  questions: number
  cost_micros: number
  input_tokens: number
  cache_read_tokens: number
  cache_write_tokens: number
  output_tokens: number
  /** Code of the newest failure when nothing has worked since. */
  problem: string | null
}

/** This billing month's usage by partner, for one payer. */
export async function usageByPartner(
  container: any,
  paidBy: PaidBy,
  since: Date,
  partnerId?: string
): Promise<Map<string, Usage>> {
  const rows = rowsOf(
    await pgOf(container).raw(
      `select partner_id, count(*) filter (where status <> 'failed') as questions,
              sum(cost_micros) as cost_micros, sum(input_tokens) as input_tokens,
              sum(cache_read_tokens) as cache_read_tokens, sum(cache_write_tokens) as cache_write_tokens,
              sum(output_tokens) as output_tokens,
              (array_agg(error_code order by created_at desc) filter (where status <> 'reserved'))[1] as problem
         from ai_model_call
        where paid_by = ? and created_at >= ? and deleted_at is null ${partnerId ? "and partner_id = ?" : ""}
        group by partner_id`,
      [paidBy, since, ...(partnerId ? [partnerId] : [])]
    )
  )
  const n = (v: unknown) => Number(v ?? 0)
  return new Map(
    rows.map((r) => [
      r.partner_id,
      {
        questions: n(r.questions),
        cost_micros: n(r.cost_micros),
        input_tokens: n(r.input_tokens),
        cache_read_tokens: n(r.cache_read_tokens),
        cache_write_tokens: n(r.cache_write_tokens),
        output_tokens: n(r.output_tokens),
        problem: r.problem ?? null,
      },
    ])
  )
}

/**
 * Tell staff once at 80% and once at the limit, for the whole budget and for
 * one partner. The `last_notice` update is the claim: only one caller wins it.
 */
export async function noticeStaff(container: any, partnerId: string, partnerName?: string | null): Promise<void> {
  const pg = pgOf(container)
  const budget = await readBudget(pg)
  const start = billingPeriod(budget.reset_day).start
  const used = await spent(pg, start, partnerId)
  const [access] = rowsOf(
    await pg.raw(`select limit_micros from ai_partner_access where partner_id = ? and deleted_at is null`, [partnerId])
  )
  const partnerLimit = access?.limit_micros == null ? budget.partner_micros : Number(access.limit_micros)
  const month = start.toISOString().slice(0, 10)

  const check = async (table: "ai_budget" | "ai_partner_access", key: string, value: string, amount: number, limit: number, who: string) => {
    // "Reached" when another turn would no longer be let through.
    const level = amount + TURN_RESERVE_MICROS > limit ? "100" : amount >= limit * 0.8 ? "80" : null
    if (!level) return
    const mark = `${month}:${level}`
    const passed = level === "80" ? [mark, `${month}:100`] : [mark]
    const claimed = await pg.raw(
      `update ${table} set last_notice = ?, updated_at = now()
        where ${key} = ? and (last_notice is null or last_notice not in (${passed.map(() => "?").join(", ")}))`,
      [mark, value, ...passed]
    )
    if (!(claimed?.rowCount > 0)) return
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      data: {
        title: level === "80" ? `Claude: ${who} used 80% of the month` : `Claude: ${who} reached the monthly limit`,
        description:
          `$${microsToUsd(amount).toFixed(2)} of $${microsToUsd(limit).toFixed(2)} used.` +
          (level === "100" ? " The assistant now answers with the standard model until the credit renews." : ""),
        metadata: { kind: "ai_budget", level, scope: table === "ai_budget" ? "total" : "partner", partner_id: partnerId },
      },
    })
  }
  await pg.raw(`insert into ai_budget (id) values ('default') on conflict (id) do nothing`)
  await check("ai_budget", "id", "default", used.total, budget.total_micros, "all partners together")
  await check("ai_partner_access", "partner_id", partnerId, used.partner, partnerLimit, partnerName || "one partner")
}
