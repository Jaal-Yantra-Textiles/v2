/**
 * Store visitor analytics for a partner (#3062 slice 7).
 *
 * Reads the in-house tracker's raw events (`analytics_event`, keyed by
 * `website_id`) and the partner's own orders, and answers AGGREGATES only:
 * counts per day, per page, per source… Never a visitor id, an IP, an email or
 * a full referrer URL (domain only). Every number is computed in SQL; no raw
 * event rows are loaded into the process.
 *
 * Scope: the partner's websites (`partner.website_id`, plus any website whose
 * domain is their storefront or custom domain) and the default sales channels
 * of their stores. On a dedicated store (store profile) the server is the
 * partner's own, so every website and every order on it counts.
 */
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { WEBSITE_MODULE } from "../modules/website"
import { isStoreInstance } from "./instance-profile"

export const MAX_RANGE_DAYS = 366
export const DEFAULT_RANGE_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

export const AnalyticsQuery = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  website_id: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  bucket: z.enum(["day", "week"]).default("day"),
  metric: z.enum(["pageviews", "visitors", "sessions", "orders"]).default("pageviews"),
})
export type AnalyticsQueryInput = z.infer<typeof AnalyticsQuery>

export type AnalyticsRange = { from: Date; to: Date }

/**
 * PURE — the date range asked for. `to` defaults to now, `from` to 30 days
 * before `to`. A bare date (`2026-12-01`) means that whole day: `from` at its
 * start, `to` at its end. Refuses an unreadable date, from after to, and a range
 * longer than 366 days (the queries stay bounded).
 */
export function parseRange(input: { from?: string; to?: string }, now = new Date()): AnalyticsRange {
  const read = (value: string | undefined, endOfDay: boolean): Date | null => {
    if (!value) return null
    const bareDate = /^\d{4}-\d{2}-\d{2}$/.test(value)
    const d = new Date(bareDate ? `${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z` : value)
    if (Number.isNaN(d.getTime())) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `"${value}" is not a date (use YYYY-MM-DD or an ISO time).`)
    }
    return d
  }
  const to = read(input.to, true) ?? now
  const from = read(input.from, false) ?? new Date(to.getTime() - DEFAULT_RANGE_DAYS * DAY_MS)
  if (from.getTime() > to.getTime()) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "`from` must be before `to`.")
  }
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY_MS) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `A range can be at most ${MAX_RANGE_DAYS} days.`)
  }
  return { from, to }
}

/** PURE — the start (UTC) of the day or ISO week (Monday) holding `d`. */
export function bucketStart(d: Date, bucket: "day" | "week"): Date {
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  if (bucket === "week") {
    const dow = (start.getUTCDay() + 6) % 7 // Monday = 0
    start.setUTCDate(start.getUTCDate() - dow)
  }
  return start
}

/**
 * PURE — every bucket in the range, oldest first, so a quiet day still shows
 * as 0 instead of a gap. Bounded by the 366-day range.
 */
export function bucketKeys(range: AnalyticsRange, bucket: "day" | "week"): string[] {
  const keys: string[] = []
  const step = bucket === "week" ? 7 * DAY_MS : DAY_MS
  for (let t = bucketStart(range.from, bucket).getTime(); t <= range.to.getTime(); t += step) {
    keys.push(new Date(t).toISOString().slice(0, 10))
  }
  return keys
}

/** PURE — orders ÷ sessions as a percentage, two decimals; 0 with no sessions. */
export function conversionRate(orders: number, sessions: number): number {
  if (!sessions) return 0
  return Math.round((orders / sessions) * 10000) / 100
}

/**
 * PURE: of the websites on a partner's storefront domain, the ones that are
 * theirs — none when another partner claims the same domain, and never one
 * another partner owns by its typed `website_id`.
 */
export function websiteIdsOwnedByDomain(
  partner: { id: string; storefront_domain?: string | null },
  websitesOnDomain: Array<{ id: string }>,
  claimants: Array<{ id: string; website_id?: string | null; storefront_domain?: string | null }>
): string[] {
  const others = claimants.filter((c) => c.id !== partner.id)
  if (partner.storefront_domain && others.some((c) => c.storefront_domain === partner.storefront_domain)) return []
  return websitesOnDomain.map((w) => w.id).filter((id) => !others.some((c) => c.website_id === id))
}

export type AnalyticsScope = {
  website_ids: string[]
  sales_channel_ids: string[]
  /** true on a dedicated store: the whole server is the partner's. */
  whole_server: boolean
}

/**
 * The websites and sales channels whose numbers this partner may read. A
 * `website_id` filter must be one of them, else 404 (never confirm that some
 * other store exists). An empty scope reads as zeros, not as everyone.
 */
export async function resolveAnalyticsScope(
  container: any,
  partner: { id: string; website_id?: string | null; storefront_domain?: string | null; custom_domain?: string | null },
  websiteFilter?: string
): Promise<AnalyticsScope> {
  const websites: any = container.resolve(WEBSITE_MODULE)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const wholeServer = isStoreInstance()

  let websiteIds: string[] = []
  let channelIds: string[] = []
  if (wholeServer) {
    const all = await websites.listWebsites({}, { select: ["id"], take: 1000 })
    websiteIds = all.map((w: any) => w.id)
    const { data: channels } = await query.graph({ entity: "sales_channel", fields: ["id"] })
    channelIds = (channels ?? []).map((c: any) => c.id)
  } else {
    // 🔴 Only websites the partner provably owns (#3131):
    //   - their typed `website_id` (set by the system, never by the partner);
    //   - the website on their JYT-issued `storefront_domain` — unless another
    //     partner owns that website by `website_id`, or claims the same domain.
    // Never `custom_domain`: a partner can type any domain there before it is
    // verified (and "already on this project" counts as verified on the shared
    // project), so matching it read JYT's or another store's visitors. A
    // connected custom domain is a WebsiteDomain row on the partner's OWN
    // website, so its visits are already under `website_id`.
    const ids = new Set<string>()
    if (partner.website_id) ids.add(partner.website_id)
    if (partner.storefront_domain) {
      const byDomain = await websites.listWebsites({ domain: partner.storefront_domain }, { select: ["id"] })
      if (byDomain.length) {
        const { data: claimants } = await query.graph({
          entity: "partners",
          fields: ["id", "website_id", "storefront_domain"],
          filters: {
            $or: [{ website_id: byDomain.map((w: any) => w.id) }, { storefront_domain: partner.storefront_domain }],
          },
        })
        for (const w of websiteIdsOwnedByDomain(partner, byDomain, claimants ?? [])) ids.add(w)
      }
    }
    websiteIds = [...ids]
    const { data } = await query.graph({
      entity: "partners",
      fields: ["id", "stores.default_sales_channel_id"],
      filters: { id: partner.id },
    })
    channelIds = (data?.[0]?.stores ?? [])
      .map((s: any) => s?.default_sales_channel_id)
      .filter(Boolean)
  }

  if (websiteFilter) {
    if (!websiteIds.includes(websiteFilter)) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Website ${websiteFilter} not found`)
    }
    websiteIds = [websiteFilter]
  }
  return { website_ids: websiteIds, sales_channel_ids: channelIds, whole_server: wholeServer }
}

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ")
const rowsOf = (r: any): any[] => r?.rows ?? r ?? []
const num = (v: unknown) => Number(v ?? 0) || 0

/** The event filter every query starts from: the scope's websites, the range. */
function eventWhere(scope: AnalyticsScope, range: AnalyticsRange) {
  return {
    sql: `e.deleted_at is null and e.website_id in (${placeholders(scope.website_ids.length)}) and e.timestamp >= ? and e.timestamp <= ?`,
    bindings: [...scope.website_ids, range.from, range.to],
  }
}

function orderWhere(scope: AnalyticsScope, range: AnalyticsRange) {
  return {
    sql: `o.deleted_at is null and coalesce(o.is_draft_order, false) = false and o.status <> 'canceled' and o.sales_channel_id in (${placeholders(scope.sales_channel_ids.length)}) and o.created_at >= ? and o.created_at <= ?`,
    bindings: [...scope.sales_channel_ids, range.from, range.to],
  }
}

async function countOrders(pg: any, scope: AnalyticsScope, range: AnalyticsRange): Promise<number> {
  if (!scope.sales_channel_ids.length) return 0
  const w = orderWhere(scope, range)
  const r = await pg.raw(`select count(*)::int as n from public."order" o where ${w.sql}`, w.bindings)
  return num(rowsOf(r)[0]?.n)
}

export async function analyticsOverview(container: any, scope: AnalyticsScope, range: AnalyticsRange) {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  let pageviews = 0, visitors = 0, sessions = 0, bounced = 0
  if (scope.website_ids.length) {
    const w = eventWhere(scope, range)
    const r = await pg.raw(
      `select count(*) filter (where e.event_type = 'pageview')::int as pageviews,
              count(distinct e.visitor_id)::int as visitors,
              count(distinct e.session_id)::int as sessions
         from analytics_event e where ${w.sql}`,
      w.bindings
    )
    const row = rowsOf(r)[0] ?? {}
    pageviews = num(row.pageviews)
    visitors = num(row.visitors)
    sessions = num(row.sessions)
    // A bounce = a session that saw exactly one page in the range.
    const b = await pg.raw(
      `select count(*)::int as n from (
         select e.session_id from analytics_event e
          where ${w.sql} and e.event_type = 'pageview'
          group by e.session_id having count(*) = 1) s`,
      w.bindings
    )
    bounced = num(rowsOf(b)[0]?.n)
  }
  const orders = await countOrders(pg, scope, range)
  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    pageviews,
    visitors,
    sessions,
    bounce_rate: sessions ? Math.round((bounced / sessions) * 10000) / 100 : 0,
    orders,
    conversion_rate: conversionRate(orders, sessions),
  }
}

export async function analyticsTimeseries(
  container: any,
  scope: AnalyticsScope,
  range: AnalyticsRange,
  bucket: "day" | "week",
  metric: "pageviews" | "visitors" | "sessions" | "orders"
) {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const counts = new Map<string, number>()
  const trunc = bucket === "week" ? "week" : "day"
  if (metric === "orders") {
    if (scope.sales_channel_ids.length) {
      const w = orderWhere(scope, range)
      const r = await pg.raw(
        `select to_char(date_trunc('${trunc}', o.created_at at time zone 'UTC'), 'YYYY-MM-DD') as k, count(*)::int as v
           from public."order" o where ${w.sql} group by 1`,
        w.bindings
      )
      for (const row of rowsOf(r)) counts.set(row.k, num(row.v))
    }
  } else if (scope.website_ids.length) {
    const w = eventWhere(scope, range)
    const expr =
      metric === "pageviews"
        ? "count(*) filter (where e.event_type = 'pageview')"
        : metric === "visitors"
          ? "count(distinct e.visitor_id)"
          : "count(distinct e.session_id)"
    const r = await pg.raw(
      `select to_char(date_trunc('${trunc}', e.timestamp at time zone 'UTC'), 'YYYY-MM-DD') as k, ${expr}::int as v
         from analytics_event e where ${w.sql} group by 1`,
      w.bindings
    )
    for (const row of rowsOf(r)) counts.set(row.k, num(row.v))
  }
  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    bucket,
    metric,
    points: bucketKeys(range, bucket).map((date) => ({ date, value: counts.get(date) ?? 0 })),
  }
}

export async function analyticsTopPages(container: any, scope: AnalyticsScope, range: AnalyticsRange, limit: number) {
  if (!scope.website_ids.length) return { pages: [] }
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const w = eventWhere(scope, range)
  const r = await pg.raw(
    `select e.pathname as path, count(*)::int as pageviews, count(distinct e.visitor_id)::int as visitors
       from analytics_event e where ${w.sql} and e.event_type = 'pageview'
      group by e.pathname order by pageviews desc, path asc limit ?`,
    [...w.bindings, limit]
  )
  return { pages: rowsOf(r).map((x: any) => ({ path: x.path, pageviews: num(x.pageviews), visitors: num(x.visitors) })) }
}

/**
 * A product page is any path whose segment after `products/` is the handle
 * (`/products/silk-top`, `/in/products/silk-top`). Views and visitors come
 * from pageviews; `add_to_cart` from custom events named so, carrying
 * `metadata.product_handle` (or fired on the product page); orders and pieces
 * from the partner's own order lines with that handle.
 */
export async function analyticsTopProducts(container: any, scope: AnalyticsScope, range: AnalyticsRange, limit: number) {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // knex reads every `?` as a binding: the regex's literal ones are escaped (`\\?`).
  const handleExpr = `substring(e.pathname, '(\\?:^|/)products/([^/\\?#]+)')`
  const products = new Map<string, { handle: string; views: number; visitors: number; add_to_cart: number; orders: number; units: number }>()
  const row = (handle: string) => {
    let p = products.get(handle)
    if (!p) {
      p = { handle, views: 0, visitors: 0, add_to_cart: 0, orders: 0, units: 0 }
      products.set(handle, p)
    }
    return p
  }
  if (scope.website_ids.length) {
    const w = eventWhere(scope, range)
    const views = await pg.raw(
      `select ${handleExpr} as handle, count(*)::int as views, count(distinct e.visitor_id)::int as visitors
         from analytics_event e where ${w.sql} and e.event_type = 'pageview' and ${handleExpr} is not null
        group by 1 order by views desc limit ?`,
      [...w.bindings, limit]
    )
    for (const x of rowsOf(views)) Object.assign(row(x.handle), { views: num(x.views), visitors: num(x.visitors) })
    const carts = await pg.raw(
      `select coalesce(e.metadata->>'product_handle', ${handleExpr}) as handle, count(*)::int as n
         from analytics_event e where ${w.sql} and e.event_type = 'custom_event' and e.event_name = 'add_to_cart'
        group by 1`,
      w.bindings
    )
    for (const x of rowsOf(carts)) if (x.handle && products.has(x.handle)) row(x.handle).add_to_cart = num(x.n)
  }
  if (scope.sales_channel_ids.length && products.size) {
    const w = orderWhere(scope, range)
    const handles = [...products.keys()]
    const r = await pg.raw(
      `select li.product_handle as handle, count(distinct o.id)::int as orders, coalesce(sum(oi.quantity), 0)::int as units
         from public."order" o
         join order_item oi on oi.order_id = o.id and oi.deleted_at is null
         join order_line_item li on li.id = oi.item_id and li.deleted_at is null
        where ${w.sql} and li.product_handle in (${placeholders(handles.length)})
        group by li.product_handle`,
      [...w.bindings, ...handles]
    )
    for (const x of rowsOf(r)) Object.assign(row(x.handle), { orders: num(x.orders), units: num(x.units) })
  }
  return { products: [...products.values()].sort((a, b) => b.views - a.views || a.handle.localeCompare(b.handle)) }
}

/**
 * Where visitors came from. The referrer is reduced to its DOMAIN in SQL (no
 * path, no query string ever leaves the database); no referrer = "direct".
 */
export async function analyticsSources(container: any, scope: AnalyticsScope, range: AnalyticsRange, limit: number) {
  if (!scope.website_ids.length) return { referrers: [], campaigns: [] }
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const w = eventWhere(scope, range)
  // Literal `?` escaped for knex (see top-products).
  const domain = `coalesce(lower(substring(e.referrer, '^[a-zA-Z][a-zA-Z0-9+.-]*://(\\?:www\\.)\\?([^/:\\?#]+)')), 'direct')`
  const refs = await pg.raw(
    `select ${domain} as domain, count(distinct e.session_id)::int as sessions, count(distinct e.visitor_id)::int as visitors
       from analytics_event e where ${w.sql}
      group by 1 order by sessions desc, domain asc limit ?`,
    [...w.bindings, limit]
  )
  const utm = await pg.raw(
    `select e.utm_source as source, e.utm_medium as medium, e.utm_campaign as campaign,
            count(distinct e.session_id)::int as sessions, count(distinct e.visitor_id)::int as visitors
       from analytics_event e where ${w.sql} and e.utm_source is not null
      group by 1, 2, 3 order by sessions desc, source asc limit ?`,
    [...w.bindings, limit]
  )
  return {
    referrers: rowsOf(refs).map((x: any) => ({ domain: x.domain, sessions: num(x.sessions), visitors: num(x.visitors) })),
    campaigns: rowsOf(utm).map((x: any) => ({
      source: x.source,
      medium: x.medium ?? null,
      campaign: x.campaign ?? null,
      sessions: num(x.sessions),
      visitors: num(x.visitors),
    })),
  }
}

export async function analyticsCountries(container: any, scope: AnalyticsScope, range: AnalyticsRange, limit: number) {
  if (!scope.website_ids.length) return { countries: [] }
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const w = eventWhere(scope, range)
  const r = await pg.raw(
    `select coalesce(upper(e.country), 'unknown') as country, count(distinct e.visitor_id)::int as visitors,
            count(distinct e.session_id)::int as sessions
       from analytics_event e where ${w.sql}
      group by 1 order by visitors desc, country asc limit ?`,
    [...w.bindings, limit]
  )
  return { countries: rowsOf(r).map((x: any) => ({ country: x.country, visitors: num(x.visitors), sessions: num(x.sessions) })) }
}

export async function analyticsDevices(container: any, scope: AnalyticsScope, range: AnalyticsRange, limit: number) {
  if (!scope.website_ids.length) return { devices: [], browsers: [], os: [] }
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const w = eventWhere(scope, range)
  const by = async (col: string) => {
    const r = await pg.raw(
      `select coalesce(e.${col}::text, 'unknown') as name, count(distinct e.visitor_id)::int as visitors
         from analytics_event e where ${w.sql}
        group by 1 order by visitors desc, name asc limit ?`,
      [...w.bindings, limit]
    )
    return rowsOf(r).map((x: any) => ({ name: x.name, visitors: num(x.visitors) }))
  }
  return { devices: await by("device_type"), browsers: await by("browser"), os: await by("os") }
}
