import { model } from "@medusajs/framework/utils"
import PartnerAdmin from "./partner-admin"


const Partner = model.define("partner", {
    id: model.id().primaryKey(),
    name: model.text().searchable(),
    handle: model.text().unique().searchable(),
    logo: model.text().nullable(),
    
    // Status and visibility
    status: model.enum(['active', 'inactive', 'pending'])
        .default('pending'),
    is_verified: model.boolean().default(false),

    // #2444 — the partner has a public page on the shop. Off by default and
    // never inferred from status/verification: those answer "can we work with
    // them", not "did they agree to be shown". Typed column NOT metadata —
    // it decides what strangers can read.
    is_public: model.boolean().default(false),

    // #3014 — the partner lets JYT's own coupons work in their store. Off by
    // default: a discount comes out of the partner's sale, so it is their yes
    // to give (Settings > Store). Typed column NOT metadata: it decides money.
    accepts_platform_coupons: model.boolean().default(false),

    // The partner's store accepts JYT's network store credit. ON by default:
    // JYT pays for that credit, so the partner is paid in full either way
    // (founder, 2026-12-23). Typed column NOT metadata: it decides money.
    accepts_network_credit: model.boolean().default(true),

    // Workspace type — controls sidebar navigation and available features.
    // `designer` (#338/#958): a designer-persona partner who authors designs
    // (sketches → moodboard → fabric spec) and routes them to a producing
    // partner, rather than running the full commerce surface. Drives the lean
    // designer sidebar + the persona layout default (see partner-ui-prefs).
    workspace_type: model.enum(['seller', 'manufacturer', 'individual', 'designer'])
        .default('manufacturer'),

    // WhatsApp notifications
    whatsapp_number: model.text().nullable(),
    whatsapp_verified: model.boolean().default(false),

    // Legal / billing identity — partner's own tax / GST / registration ID.
    // When null, invoice/label generation falls back to the platform (JYT/KHT)
    // tax ID so documents stay legally valid (see tax-id-lib.ts, issue #348).
    // Typed column (NOT metadata) because it is load-bearing for compliance.
    tax_id: model.text().nullable(),
    tax_id_type: model.text().nullable(), // e.g. "GSTIN", "VAT", "PAN"

    // Billing locale — the partner's country and the currency their subscription
    // is charged in. Load-bearing (drives subscription payment-provider routing:
    // INR → PayU, everything else → Stripe), so typed columns NOT metadata.
    // Set during onboarding; the subscription route prefers these over the legacy
    // metadata.currency_code fallback.
    country_code: model.text().nullable(), // ISO-3166 alpha-2, e.g. "IN", "DE"
    currency_code: model.text().nullable(), // ISO-4217 lower, e.g. "inr", "eur"

    // Storefront
    storefront_domain: model.text().nullable(),
    // The partner's own connected custom domain (apex/primary form, e.g.
    // "devnathloom.in"), distinct from `storefront_domain` (the provisioned
    // platform subdomain). Typed columns NOT metadata — load-bearing for the
    // domain status API, host resolution, and marketing-base derivation. The
    // www/apex twin is derived (see deriveDomainPair) and registered as a
    // `website_domain` alias; only the canonical host is stored here.
    custom_domain: model.text().nullable(),
    custom_domain_verified: model.boolean().default(false),
    website_id: model.text().nullable(),
    vercel_project_id: model.text().nullable(),
    vercel_project_name: model.text().nullable(),
    vercel_last_deployment_id: model.text().nullable(),
    vercel_linked: model.boolean().default(false),
    storefront_repo: model.text().nullable(),
    storefront_root_dir: model.text().nullable(),
    storefront_branch: model.text().nullable(),

    // Multi-provider hosting (#884 S3). Which provider/account a partner's
    // storefront was provisioned onto, and the provider-agnostic project ref.
    // `hosting_provider` null → treat as legacy "vercel" (see resolve-partner-
    // provider.ts). `deployment_account_id` null → legacy env-single-account
    // path. `deployment_project_id/name` supersede the vercel_* columns; the
    // vercel_* columns are kept for backwards-compat reads of pre-#884 records.
    hosting_provider: model.text().nullable(),
    deployment_account_id: model.text().nullable(),
    deployment_project_id: model.text().nullable(),
    deployment_project_name: model.text().nullable(),

    // #1228 — the partner has pre-agreed that work re-sent to them after they
    // let a dispatch go stale should be accepted on their behalf, skipping the
    // accept step so production can actually move. Only ever consulted on a
    // same-partner RETRY (never on a first dispatch), and only when the stored
    // policy has `reassignment.auto_accept_on_retry` enabled. Typed column NOT
    // metadata — it silently changes who owns the work.
    auto_accept_production_runs: model.boolean().default(false),

    // #2753 — "Take work from other partners": whether producers can find this
    // partner as a maker and send them estimate requests. NULL = never decided,
    // which reads as ON once they have a rate on their card (founder
    // 2026-12-04); FALSE = explicitly off. Use `acceptsPartnerWork()`, never
    // read the column raw. Typed column, not metadata — it decides who gets
    // other partners' work.
    accepts_partner_work: model.boolean().nullable(),
    // Drop-ship maker directory: whether SELLERS can find this partner as a
    // maker who ships their stock straight to buyers. Listed by default
    // (founder 2026-12-07); FALSE = the maker hid themselves. Typed column,
    // not metadata — it decides who other partners can see.
    dropship_listed: model.boolean().default(true),
    // #2732 — JYT brought this partner onto the platform (founder 2026-12-08:
    // every current partner is). The seller terms charge 15% on JYT-onboarded
    // makers; this records WHO counts. TRUE by default; staff switch it off for
    // a partner who came on their own. Typed column, not metadata — it may
    // decide money.
    onboarded_by_jyt: model.boolean().default(true),

    // #2990 — a TRUSTED partner attaches JYT's material to a design at once,
    // without paying first: the bill line is made "on account". Set by staff
    // only, never by a plan. The limit is the most they may owe on account at
    // one time, in INR; NULL = no limit decided, so on-account is refused.
    // Typed columns, not metadata — they decide money.
    materials_on_account: model.boolean().default(false),
    materials_on_account_limit: model.bigNumber().nullable(),
    // Staff's explicit "no limit" choice. Kept apart from a NULL limit, which
    // means nobody has decided and stays refused. Never a magic big number.
    materials_on_account_unlimited: model.boolean().default(false),

    // #3095 — how much of each run payout is HELD until quality is known, in
    // basis points (1500 = 15%). NULL = the production-run policy default
    // (15%, founder 2026-12-27: every maker until staff mark them trusted);
    // 0 = trusted, nothing held. Set by STAFF only — never the partner, never
    // a plan. Typed column, not metadata — it decides money.
    payout_retention_bps: model.number().nullable(),

    // Relationships
    admins: model.hasMany(() => PartnerAdmin),

    // Metadata
    metadata: model.json().nullable()
})

export default Partner
