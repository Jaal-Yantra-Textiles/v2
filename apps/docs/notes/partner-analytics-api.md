# Partner store visitor analytics API (#3062 slice 7)

Read-only numbers about a partner's own storefront: who visited (in aggregate),
what they looked at, where they came from, and how many ordered. API and
partner MCP only; the portal screens come later.

## Routes

All `GET`, partner auth (session or bearer). Code: `src/lib/partner-analytics.ts`,
routes in `src/api/partners/analytics/*`.

| Route | Returns |
|---|---|
| `/partners/analytics/overview` | `pageviews`, `visitors`, `sessions`, `bounce_rate`, `orders`, `conversion_rate` |
| `/partners/analytics/timeseries` | `points: [{ date, value }]`, one per day or week, quiet buckets as 0 |
| `/partners/analytics/top-pages` | `pages: [{ path, pageviews, visitors }]` |
| `/partners/analytics/top-products` | `products: [{ handle, views, visitors, add_to_cart, orders, units }]` |
| `/partners/analytics/sources` | `referrers: [{ domain, sessions, visitors }]`, `campaigns: [{ source, medium, campaign, sessions, visitors }]` |
| `/partners/analytics/countries` | `countries: [{ country, visitors, sessions }]` |
| `/partners/analytics/devices` | `devices`, `browsers`, `os`: `[{ name, visitors }]` |

Query parameters (all optional):

- `from`, `to`: `YYYY-MM-DD` (a whole day) or an ISO time. Default: the last 30
  days ending now. At most 366 days; `from` after `to` is refused (400).
- `website_id`: one of the partner's websites; anything else answers 404.
- `limit`: rows for the list reports, 1–100, default 10.
- `bucket` (timeseries): `day` (default) or `week` (ISO weeks, Monday start, UTC).
- `metric` (timeseries): `pageviews` (default), `visitors`, `sessions`, `orders`.

## Definitions

- **Page views**: tracked `pageview` events. Custom events (e.g. `add_to_cart`) are not page views.
- **Visitors**: distinct `visitor_id` (the tracker's hashed id) in the range.
- **Sessions**: distinct `session_id` in the range.
- **Bounce rate**: sessions with exactly one page view ÷ sessions, as a percentage.
- **Orders**: orders on the partner's stores' default sales channels created in the
  range, not drafts, not cancelled.
- **Conversion rate**: orders ÷ sessions, as a percentage (two decimals).
- **Product page**: a path whose segment after `products/` is the product handle
  (`/products/silk-top`, `/in/products/silk-top`). `add_to_cart` counts custom events
  named `add_to_cart` (handle from `metadata.product_handle`, else the page). Orders and
  units come from order lines with that handle on the partner's channels.
- **Referrer**: reduced to its domain in SQL (`www.` dropped); no referrer reads as
  `direct`. A referrer's path and query string never leave the database.

## Scope

- **Shared JYT**: the partner's websites are `partner.website_id` plus any website whose
  domain is their `storefront_domain` or `custom_domain`. Orders count only on their
  stores' default sales channels. A partner with no website reads zeros.
- **Dedicated store** (store profile): the server is the partner's own, so every
  website and sales channel on it counts. The routes are not network-only, so they are
  served there; the in-house tracker (`/web/analytics/track`) and the analytics module
  run there too. If the store-profile trim (#3063) ever drops the analytics module,
  these routes would break: keep it loaded.

## Privacy

Aggregates only. No visitor or session ids, no IPs, no emails, no referrer paths or
query strings. Every number is computed in SQL; no raw event rows are loaded.

## Partner MCP

`get_store_analytics_overview`, `get_store_analytics_timeseries`, `get_store_top_pages`,
`get_store_top_products`, `get_store_traffic_sources`, `get_store_visitor_countries`,
`get_store_visitor_devices` (storefront slice). All read-only.
