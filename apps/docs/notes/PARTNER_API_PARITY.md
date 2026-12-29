# Partner API ↔ Admin API parity audit

> Status: **LIVING DOC** — update on every partner-route PR.
> Date: 2026-05-24
> Owner: Saransh
> Companion to `apps/docs/notes/SAAS_TIERS.md` (tier strategy) and the convention memory `feedback_partner_api_mirrors_admin.md`.

## Why this doc exists

The tier-agnostic contract from `SAAS_TIERS.md` requires every `/partners/...` route that has a `/admin/...` counterpart to mirror the admin wire contract exactly — request body, response envelope, query params, verbs, error shape. Scoping logic (per-partner ownership, clone-on-write, ref-counted delete) lives inside the handler; it does not change the wire shape.

This doc is the **audit template** and the **drift detection mechanism**:
- **Audit template** — when adding a new partner route, fill in the comparison table below before writing code.
- **Drift detection** — every audited module gets a corresponding parity integration test under `integration-tests/http/partner-api-parity/`. The test hits admin and partner with equivalent inputs and asserts envelope-shape identity. When Medusa upgrades and admin's shape changes, the partner test fails and forces the partner shape to move with it.

## The 8-row audit template

When auditing a partner module against its admin counterpart, produce a table with these 8 rows. Source of truth = `apps/backend/node_modules/@medusajs/medusa/dist/api/admin/<module>/` (local Medusa source, not docs.medusajs.com — docs lag).

| Aspect | Admin (authoritative) | Partner today | Action |
|---|---|---|---|
| List response envelope | `{ <resource>s, count, offset, limit }` | | |
| Single response envelope | `{ <resource> }` | | |
| Delete response envelope | `{ id, object: "<resource>", deleted: true }` | | |
| Create body validator | `AdminCreate<Resource>` fields + .strict() | | |
| Update body validator | `AdminUpdate<Resource>` fields + .strict() | | |
| Update HTTP verb | (Medusa v2: usually POST, not PATCH) | | |
| Workflow / service call | `<verb><Resource>sWorkflow` from `@medusajs/medusa/core-flows` | | |
| Default `fields` selection | from admin `query-config.js` | | |
| List filters accepted | from admin list validator | | |
| Pagination defaults | from admin `listTransformQueryConfig` | | |

Two additional bookkeeping rows specific to the partner side:
| Partner-only addition | What | Notes |
|---|---|---|
| Scoping link | `partner_<module>` link table — source of truth for "this row belongs to this partner" | If missing, create it; M:N on both sides for symmetry |
| Enrichment fields | Inlined extras on single GET (e.g. `payment_providers` on region) | Allowed; not contract divergence. New top-level envelope keys are NOT allowed. |

**Intentional divergences** get a `// PARITY-NOTE:` comment in the route file and an entry in the per-module section below, so future audits don't "fix" them back.

## Audit register

One section per partner module. Status: ✅ matches admin / ⚠️ drift identified / 🔧 fix scheduled / 🆕 new audit needed.

### Region

- **Status:** 🔧 drift identified, scheduled in PR A (`feat/partner-regions-admin-parity`).
- **Admin source:** `apps/backend/node_modules/@medusajs/medusa/dist/api/admin/regions/`
- **Partner source:** `apps/backend/src/api/partners/stores/[id]/regions/`
- **Scoping link:** `apps/backend/src/links/partner-region.ts` ✓ exists
- **Drifts to fix in PR A:**
  - Create + update validators missing `is_tax_inclusive`, not `.strict()`
  - Update handler calls `regionService.updateRegions` directly instead of `updateRegionsWorkflow`
  - List endpoint hardcodes `offset/limit` and `fields` inside the handler — should pass through query middleware
  - List endpoint does not accept admin filters (`q`, `id`, `currency_code`, `name`, timestamp operators, `$and`/`$or`)
  - Single-region GET hardcodes its `fields` array — should respect `?fields=` query param
- **Partner-only additions:**
  - `payment_providers` inlined on single GET — enrichment, kept
  - Ownership filter via `partner_region` link on every verb
  - Clone-on-write inside update handler when link count > 1 — **constrained by the data-model finding below**
  - Ref-counted delete (only invoke `deleteRegionsWorkflow` when last partner linked)
- **Intentional divergences:** none in PR A.
- **Data-model constraint surfaced by tests:** Medusa's `country.region_id` is 1:N — each country belongs to exactly one region row. So clone-on-write *cannot* fire when a shared region has assigned countries (`createRegionsWorkflow` rejects with `"Countries with codes: ... are already assigned to a region"`, and giving up the countries on the original would break the other linked partners). The handler instead returns `NOT_ALLOWED` with a message explaining the situation and pointing the partner at the platform admin. Clone-on-write still works for the (rare) shared-without-countries case. This finding came directly from the parity test suite catching a 400 — exactly the drift-detection use case the suite was designed for. Follow-up consideration: admin-side workflow for "platform admin provisions a per-partner region" path (tracked in `feedback_partner_region_extend_not_lockdown` memory).

### Tax Region

- **Status:** 🔧 drift identified, scheduled in PR B.
- **Admin source:** `apps/backend/node_modules/@medusajs/medusa/dist/api/admin/tax-regions/`
- **Partner source:** `apps/backend/src/api/partners/stores/[id]/tax-regions/`
- **Scoping link:** ❌ `partner_tax_region` does **not** exist yet — PR B introduces it.
- **Drifts to fix in PR B:**
  - Create handler does not inject `created_by: req.auth_context.actor_id`
  - Update validator missing `provider_id`
  - Update handler calls `taxService.updateTaxRegions` directly instead of `updateTaxRegionsWorkflow`
  - List endpoint hardcodes filters and pagination; supports only `country_code`
  - Default fields don't include the full tree (`*children.tax_rates.rules`, `*parent`, etc.)
- **Partner-only additions:**
  - Ownership filter via the new `partner_tax_region` link on every verb
  - Clone-on-write + ref-counted delete (same recipe as regions)
- **Intentional divergences:**
  - Single-region GET throws `MedusaError.NOT_FOUND` when missing. Admin silently returns `{ tax_region: undefined }` (Medusa quirk). The partner side keeps the throw — better UX, and the parity test asserts shape-only on present rows. `// PARITY-NOTE:` in the route file will document this.

### Sales Channel

- **Status:** ⚠️ audited 2026-06-21 (daemon) — route already exists; drifts identified below. One safe wire fix applied (`audit/partner-sales-channel-parity`); behavior-changing drifts deferred (decision-bearing).
- **Admin source:** `apps/backend/node_modules/@medusajs/medusa/dist/api/admin/sales-channels/` (`route.js`, `[id]/route.js`, `validators.js`, `query-config.js`)
- **Partner source:** `apps/backend/src/api/partners/stores/[id]/sales-channels/` (`route.ts` = LIST/CREATE, `[channelId]/route.ts` = GET/UPDATE/DELETE, `[channelId]/products/batch/route.ts`). Validators in `apps/backend/src/api/partners/stores/[id]/validators.ts` (`PartnerCreateSalesChannelReq`/`PartnerUpdateSalesChannelReq`). Middlewares registered in `apps/backend/src/api/middlewares.ts` (~L1963–2005).
- **Scoping path:** there is **no `partner_sales_channel` link**. Partner scope is derived: partner → `partner_stores` link → store → (`store.default_sales_channel_id` + `stock_locations.sales_channels` of `store.default_location_id`). The single-resource routes (`[channelId]`) scope **only to `store.default_sales_channel_id`** — narrower than LIST.

| Aspect | Admin (authoritative) | Partner today | Action |
|---|---|---|---|
| List response envelope | `{ sales_channels, count, offset, limit }` | `{ sales_channels, count, offset, limit }` ✓ | none |
| Single response envelope | `{ sales_channel }` | `{ sales_channel }` ✓ | none |
| Delete response envelope | `{ id, object: "sales-channel", deleted: true }` | was `object: "sales_channel"` → **fixed to `"sales-channel"`** | ✅ applied |
| Create body validator | `AdminCreateSalesChannel` (name, description?, is_disabled?, metadata?) | `PartnerCreateSalesChannelReq` — same fields ✓ | none |
| Update body validator | `AdminUpdateSalesChannel` (all optional) | `PartnerUpdateSalesChannelReq` — same fields ✓ | none |
| Update HTTP verb | POST | POST ✓ | none |
| Workflow / service call | create=`createSalesChannelsWorkflow`, update=`updateSalesChannelsWorkflow`, delete=`deleteSalesChannelsWorkflow` | create=workflow ✓, **update=`scService.updateSalesChannels` direct ⚠️**, delete=workflow ✓ | switch update to `updateSalesChannelsWorkflow` (PR C) |
| Default `fields` selection | `defaultAdminSalesChannelFields` + respects `?fields=` | hardcoded `["*"]`, **no `validateAndTransformQuery`** ⚠️ | wire query middleware (PR C) |
| List filters accepted | `q, id, name, description, is_disabled, created_at/updated_at/deleted_at` ops, `$and/$or`, `location_id`, `publishable_key_id` | none — handler ignores all query params ⚠️ | add list validator passthrough (PR C) |
| Pagination defaults | limit 20 / offset 0 via `listTransformQueryConfig` | **hardcoded** `offset:0, limit:20`, count = array length (no real paging) ⚠️ | pass through query config (PR C) |

- **Behavior-changing drifts (deferred — decision-bearing, not in this audit PR):**
  1. **CREATE returns `201`; admin returns `200`.** Also returns the raw workflow `result[0]`, not a refetched graph row → resource shape can differ. Changing the status may break partner-ui consumers → needs a check before flipping.
  2. **CREATE does not link the new channel** to the store/location → a partner-created channel is **invisible in the partner's own LIST** afterward (LIST scopes by location's channels + default). Real functional gap; pairs with the missing `partner_sales_channel`/location link decision.
  3. **Single GET/UPDATE/DELETE scope to `default_sales_channel_id` only**, while LIST can return *additional* location channels → a partner sees a non-default channel in the list but gets `404` fetching/updating it by id. Inconsistent scope; pick one (probably scope single routes to the same location-channel set as LIST).
  4. **DELETE allows deleting the store's default sales channel** → would break that store's storefront. A partner-side guard ("cannot delete the default sales channel") is warranted; admin has no such guard because admin isn't partner-scoped.
- **Partner-only additions:** none yet. A `partner_sales_channel` link (or reuse of the location→sales_channel link as the source of truth) is the open modeling decision before the CREATE-invisibility and single-route-scope drifts can be fixed cleanly.
- **Intentional divergences:** none asserted yet — the LIST scope (partner sees only its store/location channels, not all platform channels) is correct partner behavior and the parity test must assert **shape-only**, not the row set.

### Shipping Option

- **Status:** ✅ audited (chunk 3, 2026-06-21) — routes already exist at
  `/partners/stores/:id/shipping-options[/:optionId]`. One consumer-safe
  parity fix applied; remaining drifts deferred (decision-bearing).
- **Routes audited:** `GET`/`POST` (list/create) on `route.ts`,
  `GET`/`POST`/`DELETE` (read/update/delete) on `[optionId]/route.ts`.
- **DELETE envelope:** ✅ matches admin exactly —
  `{ id, object: "shipping_option", deleted: true }` (admin uses snake_case
  `"shipping_option"` here, unlike sales-channel's kebab — no rename needed).
- **Applied (consumer-safe):** **CREATE now refetches the created option via
  `query.graph`** (`*, prices.*, prices.price_rules.*, rules.*, type.*,
  shipping_profile.*`) before responding, instead of returning the bare
  workflow `result[0]`. This mirrors admin (`refetchShippingOption`) **and**
  the sibling update route, which already refetched. Purely additive: the
  response gains `prices`/`rules`/`type`/`shipping_profile`; nothing is
  removed. `useCreateShippingOptions` in partner-ui invalidates queries and
  ignores the response body, so zero break risk.
- **Behavior-changing drifts (deferred — decision-bearing):**
  1. **CREATE returns `201`; admin returns `200`.** Status-only divergence;
     partner-ui's `onSuccess` fires on any 2xx so it's harmless there, but an
     external consumer could check the code → defer the flip (same call as the
     sales-channel CREATE-201 drift).
  2. **LIST ignores all query params** (`q`, filters, pagination) — it walks
     `location → fulfillment_sets → service_zones → shipping_options` and
     returns `count = array.length`, `offset: 0`, `limit: 20` hardcoded. No
     real paging/filtering. Same shape as the sales-channel LIST drift; fix
     needs a list-validator passthrough (PR C).
  3. **No query middleware / `queryConfig`** on the partner routes (field set
     is hardcoded per route), so the client can't shape `fields` like admin.
     Intentional for now — the hardcoded field set is tuned for the
     partner-ui pricing grid; revisit only if a consumer needs custom fields.
- **Partner-only additions:** the GET routes inject
  `service_zone.fulfillment_set.location` into each option so the partner-ui
  order-create-fulfillment form can default its location selector — admin
  doesn't need this (not partner-scoped). Correct divergence; the parity test
  must assert **shape-superset**, not exact equality.

### Fulfillment Set / Location

- **Status:** 🆕 audit not yet run — scheduled for PR C.

### Campaign

- **Status:** ✅ added 2026-12-29. Same verbs, bodies, query params and envelopes as admin; admin's own validators are used.
- **Admin source:** `@medusajs/medusa/dist/api/admin/campaigns/`
- **Partner source:** `apps/backend/src/api/partners/campaigns/`, shared code in `src/lib/partner-campaigns.ts`, middlewares in `src/api/partners/admin-parity-middlewares.ts`
- **Scoping link:** `apps/backend/src/links/partner-campaign.ts` (written on create, removed on delete)

| Route | Admin | Partner |
|---|---|---|
| List / create | `GET`, `POST /admin/campaigns` | `/partners/campaigns` |
| Get / update / delete | `/admin/campaigns/:id` | `/partners/campaigns/:id` |
| Add / remove promotions | `POST /admin/campaigns/:id/promotions` | `/partners/campaigns/:id/promotions` |

- **Intentional divergences:**
  - A campaign or promotion that is not the partner's reads as `404`. One foreign promotion refuses the whole request.
  - `?fields=` is limited to `PARTNER_CAMPAIGN_FIELDS`, and a campaign's `promotions` holds the partner's own only.
  - `/partners/promotions` accepts `campaign_id` for an own campaign (it used to be refused). A campaign JYT put the coupon in is hidden.
- **`campaign_identifier` belongs to the partner:** it is stored with a hidden per-partner prefix (`src/lib/partner-campaign-identifier.ts`), so two partners can both use `SUMMER`. Every answer, filter and error shows the plain name.
- **Delete detaches its coupons:** they keep working as plain coupons. When the campaign's budget or dates limited them, `DELETE` answers `400` until the caller adds `?coupons=keep` (no limit from now on) or `?coupons=stop` (switched off).

### Draft order edit

- **Status:** ✅ added 2026-12-29.
- **Admin source:** `@medusajs/medusa/dist/api/admin/draft-orders/`
- **Partner source:** `apps/backend/src/api/partners/draft-orders/[id]/edit/`, `.../convert-to-order/`, guards in `src/lib/partner-order-edits.ts`
- **Scoping path:** the draft's sales channel is the store's own (`draft-orders/owned-draft.ts`). A converted draft reads as `404`.
- **Routes, all under `/partners/draft-orders/:id`:** `POST`/`DELETE edit`, `POST edit/request`, `POST edit/confirm`, `POST edit/items`, `POST`/`DELETE edit/items/:action_id`, `POST edit/items/item/:item_id`, `POST`/`DELETE edit/promotions`, `POST edit/shipping-methods`, `POST`/`DELETE edit/shipping-methods/:action_id`, `POST`/`DELETE edit/shipping-methods/method/:method_id`, `POST convert-to-order`.
- **Partner-only, kept:** `POST :id/items` and `POST :id/convert`. The phone apps call them.
- **Intentional divergences:**
  - Items, actions, shipping methods, variants, shipping options and promo codes must be this draft's or this store's, else `404`. Core looks each one up by id alone.
  - Negative prices and quantities are `400`. Admin accepts them.
  - An empty draft cannot be converted.
- **Same as admin, worth knowing:** core writes a change to an existing shipping method at once, so cancelling the edit may not bring the old one back.

### Order edit

- **Status:** ✅ completed 2026-12-29 (existing items, shipping).
- **Admin source:** `@medusajs/medusa/dist/api/admin/order-edits/`
- **Partner source:** `apps/backend/src/api/partners/order-edits/`
- **Added, under `/partners/order-edits/:id`:** `POST items/item/:item_id`, `POST shipping-method`, `POST`/`DELETE shipping-method/:action_id`.
- **Fixed:** `GET /partners/orders/:id/preview` returned the stored order. It now returns the preview with the staged changes, like admin. The portal's edit page (`/orders/:id/edits`) was never registered, so "Edit order" opened a 404.
- **Intentional divergences:**
  - Only the store's own shipping options. Negative prices and quantities are `400`, on the older item routes too.
  - Adding or changing items or shipping is refused (`not_allowed`) on an order with a deposit and balance: confirming an edit does not move the payment schedule, so the balance would ask for the old amount. This covers the older item routes too. Undoing a staged change is allowed.

### Return, claim and exchange

- **Status:** aligned, on admin's bodies, envelopes and errors
- **Admin source:** `@medusajs/medusa/dist/api/admin/{returns,claims,exchanges}/`
- **Partner source:** `apps/backend/src/api/partners/{returns,claims,exchanges}/`, all handled in `src/api/partners/lib/order-rma.ts`
- **Paths that keep their partner name** (the phone apps use them):

| Admin | Partner |
|---|---|
| `POST returns/:id/request` (confirm) | `returns/:id/confirm` (partner `/request` sets the location, like `POST returns/:id`) |
| `returns/:id/request-items`, `shipping-method` | `returns/:id/items`, `shipping` |
| `DELETE returns/:id/request`, `DELETE returns/:id/receive` | `POST returns/:id/request/cancel`, `POST returns/:id/receive/cancel` |
| `claims/:id/inbound/items`, `inbound/shipping-method`, `outbound/items`, `outbound/shipping-method` | `claims/:id/inbound-items`, `inbound-shipping`, `outbound-items`, `outbound-shipping` |
| the same four under `exchanges/:id` | the same four names under `exchanges/:id` |
| `DELETE claims/:id/request`, `DELETE exchanges/:id/request` | `POST .../request/cancel` |

- **Scoping:** the record in the path must be on the partner's own shop order (`404`). Every line, variant, location, shipping option and staged action in the body or path is checked too. The checked ids are written after the body, so an id in the body never replaces one.
- **Refused on purpose:** negative amounts, and claims or exchanges on an order with a deposit and a balance.
- **Money:** none of these routes charges or refunds. They change what the order comes to; a refund is `POST /partners/payments/:id/refund`, and extra is asked for with a payment link.
- **Like admin, worth knowing:** a confirmed exchange does not hold stock for the replacement; a claim does.

### Payment link after the order changes

No admin counterpart. When a confirmed order edit, claim, exchange or return (partner or admin), or the cancelling of one, changes what the buyer owes and an unpaid payment link was already shared, `src/lib/payments/order-link-refresh.ts` closes that link and sends one for the new amount, or none when nothing is owed. Medusa raises no event for a cancel, so `refresh-link-after-cancel.ts` hooks the cancel routes. The outcome is on `payment_collections[].metadata`: `payment_link` (sent, or why not), `payment_link_replaced`, and `payment_link_late` for money that still arrived on a closed link, or twice on the same one. `GET /partners/orders/:id` returns them and the portal shows them. Orders with a deposit and a balance are left alone.

A paid order that now costs more sends nothing by itself: the portal shows "₹X still to pay" with a Send button (`POST /partners/orders/:id/payment-link`, `preview` first).

The link opens Stripe, PayU, or both, as the order's region allows (`src/lib/payments/order-link-payu.ts`), into the account of the shop the order was placed in: the partner's own when it has one, else JYT's. On a dedicated server the link opens that server's own page.

### Who collected each payment

`src/lib/payments/collected-by.ts` reads every payment on an order. PayU payments carry `data.collected_by` (`seller` or `jyt`), written by the server only. When an order is paid partly to each, the partner's part comes off what JYT pays out (`seller_has` on a store sale), and JYT pays the maker only when the part it holds covers them.

### Product / Product Variant

- **Status:** ⚠️ partial — partner-side product routes already exist and have heavy custom logic for partner inventory. Full audit deferred; needs special-case treatment because the `inventory_items` scope is genuinely different per partner.

## Parity integration tests

### Where

`integration-tests/http/partner-api-parity/<module>.spec.ts`. One file per audited module. Lives in the existing integration-tests tree so it shares the dev-DB and bootstrap with the rest of the partner suite.

### Pattern

Each test seeds **the same fixture twice**: once via admin (the canonical row), once via partner (the partner-owned row). Then it hits the corresponding admin and partner endpoints and asserts that the **response envelope shape is identical** — same top-level keys, same nested object shape on the resource itself.

Values are allowed to differ (admin sees N rows, partner sees only their own; admin may see fields a partner shouldn't). The assertion is shape-equality, not value-equality.

### Test helper signature

```ts
// integration-tests/http/partner-api-parity/_helpers.ts
export function assertEnvelopeShape(admin: unknown, partner: unknown) {
  // Same top-level keys
  expect(Object.keys(admin as object).sort())
    .toEqual(Object.keys(partner as object).sort())
}

export function assertResourceShape<T extends object>(
  adminResource: T | undefined,
  partnerResource: T | undefined,
  options?: { ignoreKeys?: string[] }
) {
  if (!adminResource || !partnerResource) return  // tolerate absence
  const ignore = new Set(options?.ignoreKeys ?? [])
  const adminKeys = Object.keys(adminResource).filter(k => !ignore.has(k)).sort()
  const partnerKeys = Object.keys(partnerResource).filter(k => !ignore.has(k)).sort()
  expect(partnerKeys).toEqual(expect.arrayContaining(adminKeys))
  // partner is allowed to have ADDITIONAL keys (enrichment, e.g. payment_providers)
  // but must include every admin key
}
```

The `expect.arrayContaining` shape lets partner add enrichment fields (`payment_providers` inlined on region) without breaking the test. Top-level envelope keys are strict equality — adding a new top-level key on partner that doesn't exist on admin **should** fail.

### Test skeleton per route

```ts
// integration-tests/http/partner-api-parity/regions.spec.ts
describe("parity: GET /regions list", () => {
  it("envelope shape matches admin", async () => {
    const admin = await adminApi.get("/admin/regions?limit=5")
    const partner = await partnerApi.get(`/partners/stores/${storeId}/regions?limit=5`)
    assertEnvelopeShape(admin.data, partner.data)
    assertResourceShape(admin.data.regions[0], partner.data.regions[0], {
      ignoreKeys: ["payment_providers"]  // partner enrichment
    })
  })
})

describe("parity: POST /regions create", () => {
  it("request body validator accepts admin's body shape", async () => {
    const body = { name: "Test", currency_code: "usd", countries: ["us"], is_tax_inclusive: false }
    const admin = await adminApi.post("/admin/regions", body)
    const partner = await partnerApi.post(`/partners/stores/${storeId}/regions`, body)
    assertEnvelopeShape(admin.data, partner.data)
    assertResourceShape(admin.data.region, partner.data.region, {
      ignoreKeys: ["payment_providers"]
    })
  })
})
```

### What the parity tests do NOT cover

- **Per-partner ownership behavior** — covered by dedicated tests under `integration-tests/http/partner-regions/` (separate file, not the parity suite). Those tests check clone-on-write, ref-counted delete, ownership 404s.
- **Functional correctness of admin endpoints** — Medusa's own test suite is authoritative for admin.
- **Workflow internals** — covered by Medusa core tests.

The parity suite is purely a wire-contract drift detector.

### Running them

```bash
# Just the parity suite
pnpm test:integration:http:shared ./integration-tests/http/partner-api-parity

# Single module
pnpm test:integration:http:shared ./integration-tests/http/partner-api-parity/regions.spec.ts
```

Use `:shared` (shared DB) per CLAUDE.md — parallel workers exhaust PG locks otherwise.

## Workflow when adding a new partner route

1. Fill in the audit table for the module (8 standard rows + 2 partner-only).
2. Add a section under "Audit register" above with the drifts identified.
3. Implement the partner route to match admin shape, layering scoping logic inside.
4. Add a parity spec under `integration-tests/http/partner-api-parity/<module>.spec.ts` using the helper from above.
5. Add a per-partner behavior spec under `integration-tests/http/partner-<module>/` for ownership / clone-on-write / ref-counted delete.
6. Update the audit register status to ✅ when both test suites pass.

## When admin shape changes (Medusa upgrade)

When upgrading `@medusajs/medusa`, expect parity tests to fail. The failing assertion tells you which envelope key or resource key drifted. Update the partner validator / handler / query-config to match the new admin shape. Document any new intentional divergences here.
