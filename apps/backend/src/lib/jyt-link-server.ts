/**
 * JYT side: what a partner's dedicated server says about itself, and how its
 * last real calls went (`link_server`). Read by `dedicated-server-status.ts`.
 *
 * Both writes are one upsert each, so two calls landing together cannot lose
 * one another's part of the row.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, generateEntityId } from "@medusajs/framework/utils"

import { cleanBuildInfo } from "./build-info"
import { linkCaller, type LinkCaller } from "./jyt-link"

/** The parts of the server's 10-minute link job (`jobs/sync-jyt-maker-orders.ts`). */
export const SYNC_PARTS = ["maker_orders", "referrals", "stock", "network", "listings", "production"] as const
export type SyncPart = (typeof SYNC_PARTS)[number]
export type SyncResult = "ok" | "failed"

export type ServerReport = {
  commit: string | null
  built_at: string | null
  link_version: number
  sync: Partial<Record<SyncPart, SyncResult>>
  maker_products: number | null
}

const pgOf = (container: MedusaContainer): any => container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

export async function recordServerReport(
  container: MedusaContainer,
  caller: LinkCaller,
  report: ServerReport,
  now = new Date()
) {
  const build = cleanBuildInfo(report)
  // A build from the future is a wrong clock or a made-up report: keep the
  // commit, do not show the date.
  const builtAt = build.built_at && Date.parse(build.built_at) <= now.getTime() + 86_400_000 ? build.built_at : null
  await pgOf(container).raw(
    `insert into link_server (id, partner_id, commit, built_at, link_version, sync, maker_products, reported_at)
     values (?, ?, ?, ?, ?, ?::jsonb, ?, ?)
     on conflict (partner_id) where deleted_at is null do update set
       commit = excluded.commit, built_at = excluded.built_at, link_version = excluded.link_version,
       sync = excluded.sync, maker_products = excluded.maker_products, reported_at = excluded.reported_at,
       updated_at = now()`,
    [
      generateEntityId("", "lsrv"),
      caller.partner_id,
      build.commit,
      builtAt,
      report.link_version,
      JSON.stringify(report.sync ?? {}),
      report.maker_products,
      now.toISOString(),
    ]
  )
  return { recorded: true }
}

export type LinkArea = "production" | "payments" | "couriers" | "maker_orders" | "updates"

/**
 * PURE: which part of the maker flow this call belongs to. Only calls that DO
 * something (or carry JYT's news to the server) count: a price lookup for a
 * mistyped pincode says nothing about whether couriers work.
 */
export function linkAreaOf(method: string, url: string): LinkArea | null {
  const path = url.split("?")[0].replace(/\/+$/, "")
  if (method === "GET") return path === "/link/production/status" ? "updates" : null
  if (method !== "POST") return null
  if (path === "/link/shipping/book") return "couriers"
  if (path === "/link/payu/session" || path === "/link/deposit/topup") return "payments"
  if (/^\/link\/production\/bills\/[^/]+\/pay$/.test(path)) return "payments"
  if (path === "/link/maker-orders") return "maker_orders"
  if (path === "/link/production/designs" || path === "/link/production/estimate-requests") return "production"
  if (/^\/link\/production\/estimate-requests\/[^/]+\/accept$/.test(path)) return "production"
  return null
}

/** PURE: true worked, false failed, null says nothing (a repeat, or something already gone). */
export function linkCallOutcome(status: number): boolean | null {
  if (status < 400) return true
  if (status === 401 || status === 404 || status === 409) return null
  return false
}

export async function recordLinkCall(container: MedusaContainer, partnerId: string, area: LinkArea, ok: boolean, now = new Date()) {
  await pgOf(container).raw(
    `insert into link_server (id, partner_id, last_calls) values (?, ?, ?::jsonb)
     on conflict (partner_id) where deleted_at is null do update set
       last_calls = coalesce(link_server.last_calls, '{}'::jsonb) || excluded.last_calls, updated_at = now()`,
    [generateEntityId("", "lsrv"), partnerId, JSON.stringify({ [area]: { ok, at: now.toISOString() } })]
  )
}

/** Middleware after `requireJytLink`: remember how the call ended. Never delays or fails the call itself. */
export function noteLinkCall(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const area = linkAreaOf(String(req.method || "GET").toUpperCase(), String(req.originalUrl || req.url || ""))
  if (area) {
    const { partner_id } = linkCaller(req)
    res.on("finish", () => {
      const ok = linkCallOutcome(res.statusCode)
      if (ok === null) return
      recordLinkCall(req.scope, partner_id, area, ok).catch((e: any) => {
        ;(req.scope.resolve(ContainerRegistrationKeys.LOGGER) as any)?.warn?.(
          `[jyt-link] could not note a ${area} call: ${e?.message || e}`
        )
      })
    })
  }
  next()
}
