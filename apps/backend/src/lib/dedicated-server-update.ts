/**
 * JYT side of the nightly update of dedicated servers (founder, 2026-12-29).
 *
 * A dedicated server updates itself (`deploy/tenant/self-update.sh`). JYT
 * answers one question for it, "may I take this version?", and keeps how each
 * try ended for the Dedicated server page.
 *
 * The rule: the SAME version has run on JYT's main server for a full day,
 * without a break, and still runs there. Anything else is a no:
 *  - a version pulled back is no longer what main runs;
 *  - one that came back after being pulled starts its day again;
 *  - so does one main was down with, for longer than `GAP_MS`.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, generateEntityId, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { buildInfo } from "./build-info"

export const FULL_DAY_MS = 24 * 60 * 60 * 1000
/** Main writes itself down every 10 minutes. Silent for longer than this, the stretch is over. */
export const GAP_MS = 60 * 60 * 1000

export type MainRun = { commit: string; started_at: Date | string; last_seen_at: Date | string }
export type UpdateAnswer = { allowed: boolean; reason: "ok" | "not_known" | "main_runs_another" | "not_a_day_yet" }

const ms = (v: Date | string) => new Date(v).getTime()

/** PURE: the rule above. `run` is main's newest stretch. */
export function mayTakeBuild(run: MainRun | null | undefined, commit: string, now = new Date()): UpdateAnswer {
  const no = (reason: UpdateAnswer["reason"]): UpdateAnswer => ({ allowed: false, reason })
  if (!run || !(now.getTime() - ms(run.last_seen_at) <= GAP_MS)) return no("not_known")
  if (run.commit !== commit) return no("main_runs_another")
  // Seen there a day after it started, not merely started a day ago.
  if (!(ms(run.last_seen_at) - ms(run.started_at) >= FULL_DAY_MS)) return no("not_a_day_yet")
  return { allowed: true, reason: "ok" }
}

const pgOf = (container: MedusaContainer): any => container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

async function newestRun(container: MedusaContainer): Promise<(MainRun & { id: string }) | null> {
  const out = await pgOf(container).raw(
    `select id, commit, started_at, last_seen_at from main_build_run where deleted_at is null order by started_at desc, id desc limit 1`
  )
  return out?.rows?.[0] ?? null
}

/** Main writes down which version it runs. A build that does not know its commit writes nothing. */
export async function noteMainBuild(container: MedusaContainer, opts: { commit?: string | null; now?: Date } = {}) {
  const commit = opts.commit === undefined ? buildInfo().commit : opts.commit
  if (!commit) return { noted: false }
  const now = opts.now ?? new Date()
  const run = await newestRun(container)
  if (run && run.commit === commit && now.getTime() - ms(run.last_seen_at) <= GAP_MS) {
    await pgOf(container).raw(`update main_build_run set last_seen_at = greatest(last_seen_at, ?), updated_at = now() where id = ?`, [
      now.toISOString(),
      run.id,
    ])
  } else {
    await pgOf(container).raw(`insert into main_build_run (id, commit, started_at, last_seen_at) values (?, ?, ?, ?)`, [
      generateEntityId("", "mbr"),
      commit,
      now.toISOString(),
      now.toISOString(),
    ])
  }
  return { noted: true }
}

export const askMayTakeBuild = async (container: MedusaContainer, commit: string, now?: Date) =>
  mayTakeBuild(await newestRun(container), commit, now)

/** How a try ended. `stopped`: nothing was changed. `unclear`: it was cut off, so nobody knows. */
export const UPDATE_RESULTS = ["updated", "went_back", "stopped", "down", "unclear"] as const
export const UPDATE_REASONS = [
  "signature", "backup", "disk", "image", "settings", "shop_not_working", "another_update", "pulled_back", "not_healthy", "shop_page", "unknown",
] as const
/** What the new version did to the database, as far as its tables show. */
export const UPDATE_DB = ["unchanged", "added", "changed", "not_known"] as const

const FullCommit = z.string().regex(/^[0-9a-f]{40}$/)
export const LinkServerUpdateQuerySchema = z.object({ commit: FullCommit })
export const LinkServerUpdateSchema = z
  .object({
    result: z.enum(UPDATE_RESULTS),
    reason: z.enum(UPDATE_REASONS).nullable(),
    from: FullCommit.nullable(),
    to: FullCommit.nullable(),
    db: z.enum(UPDATE_DB),
    at: z.string().datetime(),
  })
  .strict()
export type ServerUpdate = z.infer<typeof LinkServerUpdateSchema>

const REASON: Record<(typeof UPDATE_REASONS)[number], string> = {
  signature: "The new version's signature could not be checked.",
  backup: "The database could not be backed up first.",
  disk: "The server's disk is almost full.",
  image: "The new version could not be fetched, or would not change the database the safe way.",
  settings: "The server's update settings are not complete.",
  shop_not_working: "The shop was not working properly before the update.",
  another_update: "An earlier update never finished.",
  pulled_back: "JYT pulled the version back.",
  not_healthy: "The new version did not start properly.",
  shop_page: "The shop's page did not work on the new version.",
  unknown: "It ended without saying how.",
}

/** PURE: what staff read when a try did not end in an update. Null = nothing to tell. */
export function staffUpdateNotice(name: string, u: ServerUpdate): { title: string; description: string; severity: "error" | "warning" } | null {
  if (u.result === "updated") return null
  const why = u.reason ? REASON[u.reason] : ""
  if (u.result === "stopped") {
    return {
      severity: "warning",
      title: `${name}'s server did not update`,
      description: `${why} Nothing was changed: it still runs the previous version.`,
    }
  }
  if (u.result === "unclear") {
    return {
      severity: "error",
      title: `${name}'s server: an update did not end properly`,
      description: `${why} It is not known which version runs or whether the shop works: check it now. It will not update again until this is cleared.`,
    }
  }
  const db =
    u.db === "changed"
      ? "The new version changed the database in a way the previous version may not expect, so going back is not safe on its own: check the shop's orders now. The backup from before is on the server."
      : u.db === "not_known"
        ? "It could not be read whether the new version changed the database: check the shop now. The backup from before is on the server."
        : u.db === "added"
          ? "The new version only added to the database, which the previous version does not mind."
          : "The database was not changed."
  return u.result === "went_back"
    ? { severity: u.db === "changed" || u.db === "not_known" ? "error" : "warning", title: `${name}'s server went back to the previous version`, description: `${why} ${db}` }
    : { severity: "error", title: `${name}'s server is DOWN after an update`, description: `${why} The previous version does not work either. ${db}` }
}

/** Keep the newest result, and tell staff once when it was not an update. */
export async function recordServerUpdate(container: MedusaContainer, partnerId: string, update: ServerUpdate, now = new Date()) {
  // A clock ahead of ours would keep every later result out.
  const at = new Date(Math.min(Date.parse(update.at), now.getTime())).toISOString()
  const kept = { ...update, at }
  const out = await pgOf(container).raw(
    `insert into link_server (id, partner_id, last_update) values (?, ?, ?::jsonb)
     on conflict (partner_id) where deleted_at is null do update set last_update = excluded.last_update, updated_at = now()
       where link_server.last_update is null or (link_server.last_update->>'at')::timestamptz <= (excluded.last_update->>'at')::timestamptz
     returning id`,
    [generateEntityId("", "lsrv"), partnerId, JSON.stringify(kept)]
  )
  const recorded = (out?.rows?.length ?? 0) > 0

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: partnerId } })
  const notice = staffUpdateNotice(data?.[0]?.name || partnerId, kept)
  if (notice) {
    // The server sends a result again until it is answered: one notice per try.
    await (container.resolve(Modules.NOTIFICATION) as any).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      idempotency_key: `dedicated_server_update:${partnerId}:${update.at}`,
      data: {
        title: notice.title,
        description: notice.description,
        metadata: { kind: "dedicated_server_update", partner_id: partnerId, result: kept.result, severity: notice.severity, action_required: true },
      },
    })
  }
  return { recorded }
}

/**
 * PURE: what the Dedicated server page says about the last try. Null when there
 * was none, or when the server runs something else by now (updated by hand):
 * "still on the previous version" would then be untrue.
 */
export function lastUpdateShown(update: ServerUpdate | null | undefined, running: string | null): { result: ServerUpdate["result"]; at: string } | null {
  if (!update?.result || !update.at) return null
  if (update.result === "unclear") return { result: update.result, at: update.at }
  const should = update.result === "updated" ? update.to : update.from
  if (running && should && !should.startsWith(running) && !running.startsWith(should)) return null
  return { result: update.result, at: update.at }
}
