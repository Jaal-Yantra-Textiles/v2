import { MedusaError } from "@medusajs/framework/utils"

/**
 * Shared storefront-resolution helpers for the public `/web/storefront/*`
 * routes. Given a partner (already fetched with `stores.*`), walk
 * partner → store → default sales channel → publishable API key. This is the
 * chain the multi-tenant storefront middleware relies on to turn an incoming
 * `Host` into the publishable key it must send to the Store API.
 */

export type ResolvedStorefront = {
  partner: { name: string; handle: string | null; logo: string | null }
  store: { id: string; name: string; default_region_id: string | null }
  publishable_key: string | null
  sales_channel_id: string
}

// Query surface we depend on — the Medusa remote-query `graph` method.
type QueryLike = {
  graph: (config: {
    entity: string
    fields: string[]
    filters?: Record<string, unknown>
  }) => Promise<{ data: any[] }>
}

/**
 * Resolve a fetched partner row into its storefront's publishable key.
 * Throws NOT_FOUND when the partner has no store or no sales channel — the
 * same behaviour as the legacy `[subdomain]` route.
 */
export async function resolveStorefrontForPartner(
  query: QueryLike,
  partner: any
): Promise<ResolvedStorefront> {
  const stores = partner.stores || []
  if (!stores.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `No store configured for partner '${partner.handle ?? partner.id}'`
    )
  }

  const store = stores[0]
  const salesChannelId = store?.default_sales_channel_id
  if (!salesChannelId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `No sales channel configured for partner '${partner.handle ?? partner.id}'`
    )
  }

  // Find the publishable key linked to this sales channel.
  //
  // 🔴 FILTERED BY SALES CHANNEL, deliberately.
  //
  // This query used to fetch EVERY publishable key on the platform and scan for
  // a match, which made it a shared blast radius: `.find` evaluated the
  // predicate against other tenants' keys on the way to this one's. On
  // 2026-08-21 a store's sales channel was deleted while its publishable key
  // survived, the dangling link expanded to `sales_channels: [null]`, and the
  // unguarded `sc.id` threw. Every partner whose key sorted after the orphan's
  // got a 500 — and the edge middleware treats a non-ok resolve as "no tenant
  // here", so it served a friendly 404 and every storefront, custom domains
  // included, went dark.
  //
  // Filtering at the database is the property that makes that impossible
  // rather than merely survivable: another tenant's rows are never walked while
  // resolving this one's. The `sc?.id` guard below stays anyway — it now only
  // has to hold against THIS partner's own malformed row, which is a blast
  // radius of one.
  const { data: apiKeys } = await query.graph({
    entity: "api_keys",
    fields: ["*", "sales_channels.*"],
    filters: { type: "publishable", sales_channels: { id: salesChannelId } },
  })

  const matchingKey = (apiKeys || []).find((key: any) =>
    (key?.sales_channels || []).some((sc: any) => sc?.id === salesChannelId)
  )

  return {
    partner: {
      name: partner.name,
      handle: partner.handle ?? null,
      logo: partner.metadata?.logo || null,
    },
    store: {
      id: store.id,
      name: store.name,
      default_region_id: store.default_region_id ?? null,
    },
    publishable_key: matchingKey?.token || null,
    sales_channel_id: salesChannelId,
  }
}

/**
 * Normalize a raw `Host` header into lookup candidates:
 * - `host`: lowercased, port stripped, leading `www.` removed.
 * - `subdomain`: the first label when the host has 3+ labels
 *   (`acme.jaalyantra.com` → `acme`), else null (apex/custom domains).
 */
export function hostToCandidates(rawHost: string): {
  host: string
  subdomain: string | null
} {
  const host = (rawHost || "")
    .toLowerCase()
    .split(":")[0]
    .replace(/^www\./, "")
    .trim()
  const labels = host.split(".").filter(Boolean)
  const subdomain = labels.length > 2 ? labels[0] : null
  return { host, subdomain }
}

/**
 * Which partner's storefront is this host? Four lookup paths, in order:
 *   1. Provisioned subdomain: `partner.storefront_domain === host`
 *   2. Connected custom domain: `partner.custom_domain === host` (apex or www)
 *   3. Website-domain alias: a `website_domain` row for the host
 *   4. Handle subdomain: first label of the host === `partner.handle`
 *
 * Returns the matching partner rows (empty when the host is nobody's). Moved
 * here unchanged from the `/web/storefront/resolve` route so the customer
 * password-reset link (lib/auth/customer-reset-link.ts) asks the very same
 * question the storefront middleware does.
 */
export async function findPartnersForHost(
  query: QueryLike,
  rawHost: string,
  partnerFields: string[]
): Promise<any[]> {
  const { host, subdomain } = hostToCandidates(rawHost)
  // The raw host, lowercased + port-stripped but NOT www-stripped — so a
  // www-primary custom domain (stored as `www.foo.com`) still matches.
  const rawHostLower = rawHost.toLowerCase().split(":")[0].trim()

  // 1. Provisioned-subdomain match (partner.storefront_domain column).
  let { data: partners } = await query.graph({
    entity: "partners",
    fields: partnerFields,
    filters: { storefront_domain: host },
  })

  // 2. Connected custom domain (partner.custom_domain column). hostToCandidates
  //    already stripped a leading `www.`, so the apex form stored here matches
  //    both `foo.com` and `www.foo.com`; we also try the raw host so a
  //    www-primary domain resolves. This does NOT depend on website_domain
  //    alias rows (which require a website_id the partner may not have) — the
  //    gap that left an attached custom domain reaching the worker but showing
  //    "no shop found".
  if (!partners?.length) {
    const customCandidates = Array.from(
      new Set([host, rawHostLower].filter(Boolean))
    )
    ;({ data: partners } = await query.graph({
      entity: "partners",
      fields: partnerFields,
      filters: { custom_domain: customCandidates },
    }))
  }

  // 3. Alias/custom domain a partner attached later. These are registered as
  //    `website_domain` rows (primary + www/apex twin) on the partner's
  //    website, so resolve host -> website_domain -> website_id -> the partner
  //    whose website_id matches. Soft-deleted aliases are excluded by default.
  if (!partners?.length) {
    const { data: aliasRows } = await query.graph({
      entity: "website_domain",
      fields: ["domain", "website.id"],
      filters: { domain: host },
    })
    const websiteId = aliasRows?.[0]?.website?.id
    if (websiteId) {
      ;({ data: partners } = await query.graph({
        entity: "partners",
        fields: partnerFields,
        filters: { website_id: websiteId },
      }))
    }
  }

  // 4. Fall back to handle-subdomain match.
  if (!partners?.length && subdomain) {
    ;({ data: partners } = await query.graph({
      entity: "partners",
      fields: partnerFields,
      filters: { handle: subdomain },
    }))
  }

  return partners ?? []
}
