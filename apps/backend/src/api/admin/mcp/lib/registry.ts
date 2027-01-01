/**
 * Declarative registry of Admin API endpoints exposed as MCP / chat tools.
 *
 * Each entry maps one tool -> one `/admin/*` route. The shared mcp-core
 * dispatcher (see lib/mcp-core) is a thin loopback proxy: it forwards the tool
 * arguments to the real admin route, so every tool inherits the route's admin
 * authentication, `validateAndTransformBody` validators, and workflow logic —
 * for free. Wrapping a new endpoint is one row.
 *
 * Three safety rails the dispatcher enforces from these flags:
 *  - `dry_run` (every tool): preview the planned request — and, for writes with
 *    a `previewPath`, the current object — WITHOUT executing.
 *  - `sensitive` (+ every DELETE): require `confirm: true`.
 *  - `dangerous` (platform-destructive): additionally require a human `reason`;
 *    hidden + refused unless ADMIN_MCP_ENABLE_DANGEROUS is on.
 *
 * Tier 1 is read-only breadth. Tier 2 adds the first writes — catalog updates
 * (sensitive: require confirm) and the first `dangerous` action (delete_product:
 * confirm + reason, gated by ADMIN_MCP_ENABLE_DANGEROUS) — plus the
 * MCP-observability read (`get_mcp_usage`) and the resolver capability carried
 * over from the deprecated V4 chat (`resolve_admin_query`). Tier 3 covers
 * partner ops (#843) and then the three operational domains behind it:
 * orders/fulfillment + order edits (#1165), production-run lifecycle (#1167)
 * and the design -> production pipeline (#1166). Remaining uncovered domains
 * are catalogued in #1168 — add them as real demand appears, not ahead of it:
 * every row here is bound into EVERY admin-assistant turn, so the registry's
 * size is a per-request token cost.
 */
import type { McpToolDef } from "../../../../lib/mcp-core"
import { DESIGN_PARTNER_STAGE_ROLES } from "../../../../modules/designs/partner-stage-roles"
/**
 * The quote vocabulary, shared with the partner surface (#1439). Both surfaces
 * mint; a body list written out twice is one edit away from the two assistants
 * believing different things about what a quote is (#1348).
 */
import {
  QUOTE_MINT_BODY_PARAMS,
  QUOTE_MINT_READINESS_BODY_PARAMS,
  QUOTE_MINT_WRITE_GUIDANCE,
  quoteMintSchemaProps,
  quoteReadinessSchemaProps,
} from "../../../../modules/partner-quote/tool-schema"
import {
  PHYSICAL_AND_CUSTOMS_BODY_PARAMS,
  physicalAndCustomsSchemaProps,
} from "../../../../lib/product-attributes/tool-schema"
import {
  PRODUCT_SPEC_BODY_PARAMS,
  PRODUCT_SPEC_WRITE_GUIDANCE,
  productSpecSchemaProps,
} from "../../../../modules/product-spec/tool-schema"
import { CAPABILITY_ACTIONS } from "../../../../modules/partner_capability/lib/actions"
import { RATE_KINDS } from "../../../../modules/partner_capability/lib/rate-kind"
import { RATE_UNITS, TECHNIQUE_SLUGS } from "../../../../modules/partner_capability/lib/techniques"

/**
 * The FORWARD LIST for `create_product_for_partner`.
 *
 * `bodyParams` is what the dispatcher actually sends; a field the schema
 * advertises but this omits is silently STRIPPED, and the caller gets a
 * successful-looking create missing whatever it named (#1348). Variants and
 * prices are exactly the fields whose loss is invisible until someone opens
 * the storefront and finds an unbuyable product.
 *
 * `sales_channels` is deliberately ABSENT: the route derives it from the store,
 * and letting a caller pass one would let a product be created into a partner's
 * store while pointing somewhere else entirely.
 */
const PARTNER_PRODUCT_BODY_PARAMS = [
  "title",
  "handle",
  "status",
  "description",
  "subtitle",
  "thumbnail",
  "images",
  "options",
  "variants",
  "collection_id",
  "type_id",
  "categories",
  "tags",
  "metadata",
]

/** Admin tool definition. Alias of the shared core tool model. */
export type AdminMcpToolDef = McpToolDef

export { renderToolGuidance } from "../../../../lib/mcp-core"

// ---- Reusable JSON-Schema fragments ---------------------------------------

const STR = (description: string) => ({ type: "string", description })
const BOOL = (description: string) => ({ type: "boolean", description })
const INT = (description: string) => ({ type: "integer", description })
/**
 * A decimal number, as distinct from INT.
 *
 * Cloth is measured in metres and kilograms: an `integer` schema here tells the
 * model 26.5 is invalid, and the same rounding already cost this codebase a
 * silent 1.5 → 2 on a delivery (#342).
 */
const NUM = (description: string) => ({ type: "number", description })

/** Pieces of each size on a price request. */
const REQUEST_SIZES = (what: string) => ({
  type: "array",
  description: what,
  items: {
    type: "object",
    properties: { label: STR("The size as it is on the design, e.g. 'M'."), pieces: INT("Pieces in this size.") },
    required: ["label", "pieces"],
    additionalProperties: false,
  },
})
const REQUEST_DETAILS = {
  sizes: REQUEST_SIZES("Pieces per size; they must add up to the quantity. Only sizes the design already has. On a sample: which size the sample is."),
  full_sizes: REQUEST_SIZES("Sample only: pieces per size of the full order; they must add up to full_quantity."),
  washing: { type: "string", enum: ["washed", "not_washed", "undecided"], description: "Washed before delivery or not. undecided = the maker is told it is still open." },
  shrinkage_test: { type: "string", enum: ["maker", "lab", "not_needed", "undecided"], description: "Who tests how much the fabric shrinks." },
  sends_reference_piece: { type: "boolean", description: "The producer will send a piece to work from. The design's photos are shown either way." },
}

const obj = (
  properties: Record<string, any>,
  required: string[] = []
): Record<string, any> => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
})

/**
 * #2315 — an inventory order's supplier payment terms, shared by the create
 * tool and set_inventory_order_payment_terms so the two cannot drift.
 */
const PAYMENT_TERMS_PARAMS = {
  payment_terms: {
    type: "string",
    enum: ["on_receipt", "advance"],
    description:
      "When the supplier is paid. `on_receipt` (default): nothing billable until goods are received. `advance`: `advance_percent` of the payable ceiling may be billed before delivery.",
  },
  advance_percent: {
    type: "integer",
    minimum: 1,
    maximum: 100,
    description:
      "Share billable before delivery, 1–100. REQUIRED with `advance`; omit with `on_receipt`.",
  },
} as const

/** Pagination props shared by list tools. */
const PAGINATION = {
  limit: { type: "integer", description: "Max results (default 20)." },
  offset: { type: "integer", description: "Pagination offset." },
  q: { type: "string", description: "Free-text search filter." },
} as const

/**
 * PAGINATION without `q`, for list routes that have no free-text search.
 * Advertising a `q` the route ignores returns the unfiltered first page as if
 * it were the search result (#2292).
 */
const PAGE_ONLY = { limit: PAGINATION.limit, offset: PAGINATION.offset } as const

// The per-assignment material allocation, as the model sees it. Mirrors
// `RunMaterialSchema` in the production-run validators — the row IS a contract
// with its validator (#1348/#1361), so `planned_quantity` carries the same
// "must be positive" limit here rather than letting a model discover it as a 400.
/**
 * #2271 — a run's expected split per size/colour. Checked server-side against
 * the sizes and colours in the run's snapshot, and must add up to the quantity.
 */
const RUN_PLANNED_OUTPUT_PARAM = {
  type: "array",
  description:
    "What this run is expected to make, per size/colour, e.g. [{size_label:'S',quantity:1},{size_label:'M',quantity:2}]. Must add up to the quantity and use only the design's sizes (size_sets) and colour names. The partner confirms against it at completion and it decides which variant each piece is stocked as. Omit when the design states at most one size and colour.",
  items: obj(
    {
      size_label: STR("One of the design's size labels."),
      color: STR("One of the design's colour names."),
      quantity: { type: "number", description: "Units of this combination." },
    },
    ["quantity"]
  ),
}

const RUN_MATERIALS_PARAM = {
  type: "array" as const,
  description:
    "The materials THIS assignment is sent: a SUBSET of the design's bill of materials (call list_design_inventory first to see what is available), with how much of each. Omit to leave the run unconstrained — the partner then sees the design's whole BOM, which is the behaviour every run had before this existed. Once set, the partner is REFUSED when logging consumption against anything outside the list.",
  items: {
    type: "object" as const,
    properties: {
      inventory_item_id: {
        type: "string",
        description:
          "Inventory item id. MUST already be linked to the design — the write is rejected otherwise, it does not link it for you.",
      },
      planned_quantity: {
        type: "number",
        description:
          "How much of this item this partner is issued. Must be POSITIVE — 0 is not an allocation, and it is rejected.",
      },
      location_id: { type: "string", description: "Stock location to issue from, if not the design's." },
      resolved_raw_material_id: {
        type: "string",
        description:
          "Which colour/variant of a pinned raw-material group this run uses. Per-run, so two runs of one design can be two colours.",
      },
      note: { type: "string", description: "Free note for the partner about this material." },
    },
    required: ["inventory_item_id"],
  },
}

/**
 * #1529 / #2111 S1 — the edge that lets a chain OPEN with a supplier.
 *
 * The model, the gate (`lib/run-dependencies.ts`), the dispatch guard and the
 * release subscriber have all honoured this since #1529. The agent surface
 * simply never offered it, so nothing an assistant created could ever wait on
 * arriving goods. The field-coverage gate did not catch that because it walks
 * TOP-LEVEL tool properties only, and this one lives inside `assignments[]`.
 */
const RUN_INVENTORY_DEPENDENCY_PARAM = {
  type: "array" as const,
  items: { type: "string" as const },
  description:
    "Inventory orders whose GOODS this assignment is waiting on (ids from list_inventory_orders). The child run is created approved but is NOT dispatched — it holds until every listed order is delivered, then releases itself and dispatches its templates.\n\n🔴 MET AT `Delivered`, NEVER AT `Shipped`. `Shipped` only says the goods left the supplier; the partner cannot cut cloth that is in a van. A dependency that cannot be READ counts as UNMET, so a lookup failure stalls the chain rather than releasing work whose materials may not exist.\n\n⚠️ NOT interchangeable with the run-to-run edge. Use this when a SUPPLIER feeds the stage (Neelkala ships cloth → Miko makes the tunic). Use assignment `order` when another PARTNER'S RUN feeds it (weaver → embroiderer) — `depends_on_run_ids` is DERIVED from `order` at approval, or attached afterwards with update_production_run.\n\nDeclaring this on ANY child also defers auto-dispatch for the WHOLE approval batch — sequencing then belongs to start_production_run_dispatch and the release subscribers, deliberately, so nothing starts out of order.",
}

export const ADMIN_MCP_TOOLS: AdminMcpToolDef[] = [
  // ===== Grounding =========================================================
  {
    name: "get_admin_stats",
    description:
      "Get a high-level snapshot of the platform: counts of orders (customer sales only), work_orders (partner purchase orders: design runs and inventory), products, partners, designs, production runs and stores. Call this FIRST to ground yourself before answering operational questions.",
    method: "GET",
    path: "/admin/mcp/stats",
    inputSchema: obj({}),
  },
  {
    name: "list_graph_entities",
    description:
      "List the REAL query.graph entity names available for stats panels (metric_sections / aggregate_data / time_series), with descriptions and key fields. Call this to pick the correct `entity` value — do NOT invent entity names. Plural snake_case (e.g. 'order_transactions', 'partner_fees', 'partner_subscriptions').",
    method: "GET",
    path: "/admin/mcp/graph-entities",
    inputSchema: obj({}),
  },

  // ===== Orders ============================================================
  {
    name: "list_orders",
    description:
      "List orders (paginated). Supports free-text search via q. Defaults to RETAIL orders only — pass kind to see design/inventory orders or all of them. Use to answer 'what orders came in', revenue/volume, and to find an order id.",
    method: "GET",
    path: "/admin/orders",
    queryParams: ["limit", "offset", "q", "status", "kind", "sales_channel_id", "region_id", "customer_id"],
    inputSchema: obj({
      ...PAGINATION,
      status: STR("Optional order status filter."),
      kind: STR(
        "Which order family to list: 'retail' (default) | 'design' | 'inventory' | 'all'."
      ),
      sales_channel_id: STR("Filter to orders in a specific sales channel id."),
      region_id: STR("Filter to orders in a specific region id."),
      customer_id: STR("Filter to orders for a specific customer id."),
    }),
  },
  {
    name: "get_order",
    description: "Get a single order by id (line items, totals, fulfillment, payment status).",
    method: "GET",
    path: "/admin/orders/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
  },

  // ===== Catalog ===========================================================
  {
    name: "list_products",
    description:
      "List products (paginated). Supports free-text search via q. Filter by status, sales channel, collection, category, type, tag or handle to scope results — e.g. pass sales_channel_id to see products in a partner's storefront, or status=published to see only live products.",
    method: "GET",
    path: "/admin/products",
    queryParams: ["limit", "offset", "q", "status", "sales_channel_id", "collection_id", "category_id", "type_id", "tag_id", "handle"],
    inputSchema: obj({
      ...PAGINATION,
      status: {
        /**
         * 🔴 An ARRAY, because `/admin/products` requires one. Declared as a
         * string, every natural call (`status: "published"`) came back
         * `400 Expected type: 'array' for field 'status'` — a documented filter
         * that had never worked, failing in a way that read as the caller's
         * mistake. A bare string is still accepted and wrapped; see
         * `coerceDeclaredArrays` in mcp-core.
         */
        type: "array",
        description:
          "Product statuses to include, e.g. ['published']. One or more of 'draft' | 'proposed' | 'published' | 'rejected'. A bare string is accepted.",
        items: {
          type: "string",
          enum: ["draft", "proposed", "published", "rejected"],
        },
      },
      sales_channel_id: STR("Filter to products in a specific sales channel id (e.g. a partner store's default_sales_channel_id from list_stores)."),
      collection_id: STR("Filter to products in a specific collection."),
      category_id: STR("Filter to products in a specific category."),
      type_id: STR("Filter to products of a specific type."),
      tag_id: STR("Filter to products with a specific tag."),
      handle: STR("Filter to a product by its URL handle."),
    }),
  },
  {
    name: "get_product",
    description: "Get a single product by id (variants, options, status).",
    method: "GET",
    path: "/admin/products/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Product id, e.g. 'prod_...'.") }, ["id"]),
  },

  // ---- Production spec (#1342 / #1346): the admin mirror of the partner
  // tools. Same module, same workflow, same weave catalog — an admin is simply
  // not scoped to one partner's products. The catalog read is listed first
  // because the write validates `params` against the chosen technique's ranges.
  {
    name: "get_spec_catalog",
    description:
      "List the weaving techniques a production spec can use — families, per-technique parameters with min/max/step/default, presets and default finishes. Read this BEFORE calling set_product_spec: the ranges shown here are the ranges the write enforces.",
    method: "GET",
    path: "/admin/products/spec-catalog",
    inputSchema: obj({}),
    nextSteps: ["get_product_spec", "set_product_spec"],
  },
  {
    name: "get_product_spec",
    description:
      "Get a product's production spec — weave technique and parameters, colour palette, custom fields, custom-order availability. Returns null when nobody has written one, which is the normal state for most products.",
    method: "GET",
    path: "/admin/products/:id/spec",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Product id, e.g. 'prod_...'.") }, ["id"]),
    nextSteps: ["set_product_spec", "get_spec_catalog"],
  },
  {
    name: "set_product_spec",
    description: `Create or update a product's production spec: weave technique + parameters, finishes, colour palette, custom fields, and custom-order availability. ${PRODUCT_SPEC_WRITE_GUIDANCE}`,
    method: "POST",
    path: "/admin/products/:id/spec",
    pathParams: ["id"],
    write: true,
    // Confirm-gated like every other admin write, because an admin writes ANY
    // maker's spec, not their own — the partner tool is ownership-scoped and
    // needs no such gate. `tier: "write"` keeps that confirm from also costing
    // a scoped credential access it should have: a spec spends no money, calls
    // no carrier and messages nobody.
    sensitive: true,
    tier: "write",
    previewPath: "/admin/products/:id/spec",
    bodyParams: PRODUCT_SPEC_BODY_PARAMS,
    inputSchema: obj(
      { id: STR("Product id, e.g. 'prod_...'."), ...productSpecSchemaProps() },
      ["id"]
    ),
    sideEffects:
      "Replaces the stored palette and custom fields when those keys are passed. The spec is the maker's own record of the product — check with the partner before overwriting one they authored.",
    nextSteps: ["get_product_spec"],
  },
  {
    name: "bulk_set_product_spec",
    description: [
      "Write ONE production spec across MANY products in a single call — the normal case when a run of pieces shares a weave, a parameter set and a palette. Sensitive: requires confirm:true. ALWAYS dry_run first.",
      "",
      "TARGETING:",
      "- `spec` applies to every product listed.",
      "- `products: [{ product_id, spec }]` — a row's own `spec` wins over the batch-wide one.",
      "",
      "Creates a spec where none exists and updates where one does; a mixed batch is fine and each row reports which happened (`created` / `updated`).",
      "",
      "⚠️ `colors`, `fields` and `options` REPLACE what is stored when present. The dry-run plan names, per product, which of the three it would replace — read it before confirming.",
      "",
      "Returns a PER-ROW outcome: one bad product id never discards the rest. Read `results` and `warnings`, not just the status.",
      `⚠️ UNSCOPED — this reaches EVERY maker's catalogue, and a spec is the maker's own record of their product. Overwriting a hundred specs someone else authored is not recoverable from here. Capped at 100 products per call. ${PRODUCT_SPEC_WRITE_GUIDANCE}`,
    ].join("\n"),
    method: "POST",
    path: "/admin/products/spec-bulk",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["products", "spec", "dry_run"],
    inputSchema: obj(
      {
        products: {
          type: "array",
          description:
            "Products to write. A row's own `spec` wins over the batch-wide `spec`.",
          items: {
            type: "object",
            properties: {
              product_id: STR("Product id, e.g. 'prod_...'."),
              spec: {
                type: "object",
                description: "Spec for this product only.",
                properties: productSpecSchemaProps(),
                additionalProperties: false,
              },
            },
            required: ["product_id"],
            additionalProperties: false,
          },
        },
        spec: {
          type: "object",
          description:
            "Applied to every row that carries no `spec` of its own. Provide this, or a `spec` on every row.",
          properties: productSpecSchemaProps(),
          additionalProperties: false,
        },
        dry_run: BOOL("Return the plan without writing. Do this first."),
      },
      ["products"]
    ),
    sideEffects:
      "Replaces the stored palette, custom fields and option groups on EVERY listed product when those keys are passed, across any maker's catalogue.",
    nextSteps: ["get_product_spec"],
  },

  // ===== Customers =========================================================
  {
    name: "list_customers",
    description:
      "List customers (paginated). Supports free-text search via q. Filter by email, name, company or account type.",
    method: "GET",
    path: "/admin/customers",
    queryParams: ["limit", "offset", "q", "email", "has_account", "company_name", "first_name", "last_name"],
    inputSchema: obj({
      ...PAGINATION,
      email: STR("Filter to customers with a specific email."),
      has_account: BOOL("Filter to registered (true) or guest (false) customers."),
      company_name: STR("Filter by company name."),
      first_name: STR("Filter by first name."),
      last_name: STR("Filter by last name."),
    }),
  },

  // ===== Partners & stores =================================================
  {
    name: "list_partners",
    description:
      "List partners (sellers, manufacturers, makers, designers). Supports free-text search via q. Use to find a partner id or review onboarding status. Each row also says whether the partner will see something sent to the app: `last_seen_at` (newest sign-in or use of the app by any of its logins), `last_seen_client` ('web' | 'android' | 'ios' | null), `ever_signed_in`, and `push_devices` (phones registered for push notifications; 0 = a push reaches nobody). null/false means NOT SEEN SINCE TRACKING BEGAN on 2026-12-23 (`seen_tracking_since`), NOT necessarily never: a partner who last opened the app before that day reads null. Cannot be sorted or filtered by last seen.",
    method: "GET",
    path: "/admin/partners",
    queryParams: ["limit", "offset", "q"],
    inputSchema: obj({ ...PAGINATION }),
  },
  {
    name: "get_partner",
    description:
      "Get a single partner by id (profile, handle, workspace_type, status, metadata). Also says whether they will see something sent to the app: `last_seen_at` (newest sign-in or use of the app by any login), `last_seen_client` ('web' | 'android' | 'ios' | null), `ever_signed_in`, `push_devices` (phones registered for push; 0 = a push reaches nobody), and per login under `admins`: `last_login` (last sign-in), `last_active_at` (last use of the app, recorded at most every 10 minutes), `last_active_client`. null/false means NOT SEEN SINCE TRACKING BEGAN on 2026-12-23 (`seen_tracking_since`), NOT necessarily never: a partner who last opened the app before that day reads null.",
    method: "GET",
    path: "/admin/partners/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
  },
  {
    name: "list_partner_products",
    description:
      "List a specific partner's products — the sales-channel-scoped catalog that partner sees on their own portal. Use list_stores or get_partner to find the partner's stores first, then pass store_id to scope to a specific storefront. Without store_id, the partner's first store is used.",
    method: "GET",
    path: "/admin/partners/:id/products",
    pathParams: ["id"],
    queryParams: ["store_id", "q", "limit", "offset"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        store_id: STR("Optional store id to scope to a specific storefront. Defaults to the partner's first store."),
        ...PAGINATION,
      },
      ["id"]
    ),
  },
  {
    name: "list_stores",
    description: "List storefronts / stores configured on the platform.",
    method: "GET",
    path: "/admin/stores",
    queryParams: ["q", "limit", "offset"],
    inputSchema: obj({ ...PAGINATION }),
  },
  {
    name: "disable_store",
    description:
      "Disable a store's storefront by disabling its default sales channel (is_disabled=true), so its products stop being purchasable. Reversible — use enable_store to switch it back on. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/stores/:id/disable",
    pathParams: ["id"],
    previewPath: "/admin/stores/:id",
    write: true,
    sensitive: true,
    inputSchema: obj(
      { id: STR("Store id to disable, e.g. 'store_...'. Get it from list_stores.") },
      ["id"]
    ),
    sideEffects:
      "Sets is_disabled=true on the store's default sales channel. Does NOT delete the store, its products or the channel.",
    nextSteps: ["enable_store", "list_stores"],
  },
  {
    name: "enable_store",
    description:
      "Re-enable a store's storefront by enabling its default sales channel (is_disabled=false). The reverse of disable_store. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/stores/:id/enable",
    pathParams: ["id"],
    previewPath: "/admin/stores/:id",
    write: true,
    sensitive: true,
    inputSchema: obj(
      { id: STR("Store id to enable, e.g. 'store_...'.") },
      ["id"]
    ),
    sideEffects: "Sets is_disabled=false on the store's default sales channel.",
    nextSteps: ["disable_store", "list_stores"],
  },
  {
    name: "delete_partner_storefront",
    description:
      "Delete an INACTIVE partner's only store: unlinks its publishable keys, soft-deletes its sales channel and the store, and removes the partner↔store link. The partner, its products, orders and stock locations stay. Refuses an active partner (use disable_store), several stores, or orders still in flight. Sensitive: requires confirm:true. dry_run first.",
    method: "DELETE",
    path: "/admin/partners/:id/storefront",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id/storefront",
    write: true,
    sensitive: true,
    inputSchema: obj(
      { id: STR("Partner id whose storefront to delete, e.g. '01M6...'.") },
      ["id"]
    ),
    sideEffects:
      "Soft-deletes the store and its sales channel and unlinks the channel's publishable keys (key rows kept). Does NOT delete the partner, products, orders or stock locations — delete an empty location with DELETE /admin/stock-locations/:id.",
    nextSteps: ["list_stores", "get_partner"],
  },

  // ===== Designs & production ==============================================
  {
    name: "list_designs",
    description:
      "List designs (paginated). Supports free-text search via q. Filter by status, design type, priority, partner or tags.",
    method: "GET",
    path: "/admin/designs",
    queryParams: ["limit", "offset", "q", "status", "design_type", "priority", "partner_id", "tags", "name", "include_partner_owned"],
    inputSchema: obj({
      ...PAGINATION,
      name: STR("Partial or full name match."),
      status: {
        type: "string",
        description: "Design status: 'Conceptual' | 'In_Development' | 'Technical_Review' | 'Sample_Production' | 'Revision' | 'Approved' | 'Rejected' | 'On_Hold' | 'Commerce_Ready' | 'Superseded'.",
      },
      design_type: {
        type: "string",
        description: "'Original' | 'Derivative' | 'Custom' | 'Collaboration'.",
      },
      priority: {
        type: "string",
        description: "'Low' | 'Medium' | 'High' | 'Urgent'.",
      },
      partner_id: STR("Filter by owning partner id."),
      include_partner_owned: BOOL("Set to true to include partner-owned (self-serve) designs — these are hidden by default. Pass this when filtering by partner_id, or the result may be empty."),
      tags: {
        type: "array",
        description: "Tag strings to filter by.",
        items: { type: "string" },
      },
    }),
  },
  {
    name: "get_design",
    description: "Get a single design by id (status, sizes, linked product, metadata).",
    method: "GET",
    path: "/admin/designs/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Design id, e.g. 'design_...'.") }, ["id"]),
  },
  {
    name: "list_production_runs",
    description:
      "List production runs / work orders (paginated). Free-text search via q (matches run id and the design, partner or product the run is for). Filter by status, partner, design, product, order, run type or parent run. Use to see open runs, their stage and assigned partner. NOTE there are TWO order ids and they are not interchangeable — see order_id vs work_order_id.",
    method: "GET",
    path: "/admin/production-runs",
    // `q` was withheld here until #1172 — the route accepted the param but never
    // read it, so declaring it silently dropped the model's search term.
    queryParams: [
      "limit",
      "offset",
      "q",
      "status",
      "partner_id",
      "design_id",
      "product_id",
      "order_id",
      "work_order_id",
      "parent_run_id",
      "run_type",
      "include_tasks",
    ],
    inputSchema: obj({
      limit: { type: "integer", description: "Max results (default 20)." },
      offset: { type: "integer", description: "Pagination offset." },
      q: STR(
        "Free-text search over the run id and the name of the design, partner or product the run is for."
      ),
      status: STR(
        "Run status: 'draft' | 'pending_review' | 'approved' | 'sent_to_partner' | 'in_progress' | 'completed' | 'cancelled' | 'awaiting_reassignment'."
      ),
      partner_id: STR("Only runs assigned to this partner."),
      design_id: STR("Only runs for this design."),
      product_id: STR("Only runs for this product."),
      order_id: STR(
        "Only runs for this COMMISSIONING order — the customer order that caused the work. This is NOT the collated design work-order: passing a work-order id here returns an empty list, which looks exactly like 'that order has no runs'. Use work_order_id for that."
      ),
      work_order_id: STR(
        "Only runs collated under this design WORK-ORDER (the kind=design order from list_design_work_orders). One order can hold many runs — that collation is the whole point of a work-order."
      ),
      parent_run_id: STR("Only child runs of this parent run."),
      run_type: STR("'production' | 'sample'."),
      include_tasks: STR("Pass 'true' to include each run's tasks."),
    }),
  },

  // ===== Inventory =========================================================
  /**
   * Stock locations were the one id this registry ASKED FOR and gave no way to
   * find. `create_inventory_order` requires `stock_location_id`;
   * `extract_inventory_from_image` and the repair jobs take one too — five
   * call sites, and nothing that lists them. An agent could only supply an id
   * it had been handed out of band, which in practice meant the work stopped.
   *
   * A tool that demands an identifier must be reachable from a tool that
   * produces it. When it isn't, the gap is invisible: nothing errors, the
   * caller simply cannot start.
   */
  {
    name: "list_stock_locations",
    description:
      "List stock locations — our own warehouses AND partner-held locations, with their addresses. Read. " +
      "Start here whenever a tool needs a `stock_location_id` (create_inventory_order, the route-repair jobs, inventory extraction): the id is not guessable and nothing else surfaces it. " +
      "🔑 The name is the only thing that distinguishes ours from a partner's here — use `set-location-ownership` (Data Plumbing) to read which are core, since consumption is only ever deducted from a core location.",
    method: "GET",
    path: "/admin/stock-locations",
    queryParams: ["limit", "offset", "q"],
    // Core's default field set omits the provider links, so without this the
    // answer to "can this warehouse ship with X?" is invisible here (#2023).
    defaultQuery: { fields: "+fulfillment_providers.id,+fulfillment_providers.is_enabled" },
    inputSchema: obj({ ...PAGINATION }),
  },
  {
    name: "get_stock_location",
    description:
      "Get one stock location by id, with its address and metadata. Read. Use it to confirm a location is the one you meant before pointing an inventory order at it — a reversed route posts stock at the wrong end and reads as a delivery that never arrived.",
    method: "GET",
    path: "/admin/stock-locations/:id",
    pathParams: ["id"],
    defaultQuery: { fields: "+fulfillment_providers.id,+fulfillment_providers.is_enabled" },
    inputSchema: obj({ id: STR("Stock location id, e.g. 'sloc_...'.") }, ["id"]),
  },
  /**
   * Linking a CARRIER to a WAREHOUSE (#2023).
   *
   * `list_fulfillment_providers` answers "is this provider registered?" - a
   * process-wide fact. `POST /admin/shipping-options` gates on a different one:
   * is the provider linked to the stock location behind the zone. Packlink was
   * `is_enabled: true` and linked to ZERO locations for a day, so every attempt
   * to create an option on it 400'd while the prescribed check kept passing.
   */
  {
    name: "set_location_fulfillment_providers",
    description:
      "Attach or detach fulfillment providers on ONE stock location — which carriers that warehouse may ship with. Sensitive: requires confirm:true. " +
      "🔴 THIS IS THE FACT `POST /admin/shipping-options` ACTUALLY GATES ON. A provider can be registered and `is_enabled: true` in list_fulfillment_providers and still be linked to NO location, in which case creating a shipping option on it fails with `Providers (x) are not enabled for the service location`. Global registration and per-location enablement are different things, and only this one reaches a zone. " +
      "🔑 `add` and `remove` are DELTAS, not a replacement set — unlike a shipping option's `prices`, a provider you leave out keeps whatever state it had. So adding one carrier never silently detaches another. " +
      "Read the current links first with get_stock_location, which now returns them; the response here reports them too, so the change is verifiable without a second call.",
    method: "POST",
    path: "/admin/stock-locations/:id/fulfillment-providers",
    pathParams: ["id"],
    bodyParams: ["add", "remove"],
    // The route refetches the location through core's default field set, which
    // omits the links this tool exists to change - so a bare response could not
    // show whether the write took.
    defaultQuery: { fields: "+fulfillment_providers.id,+fulfillment_providers.is_enabled" },
    write: true,
    sensitive: true,
    previewPath: "/admin/stock-locations/:id",
    sideEffects:
      "Takes effect immediately: a newly-linked provider becomes selectable for shipping options in zones on this location's fulfillment set, and quoting starts hitting that carrier. Removing one does not delete existing shipping options that name it — those stop being offerable instead.",
    nextSteps: ["get_stock_location", "create_shipping_option"],
    inputSchema: obj(
      {
        id: STR("Stock location id, e.g. 'sloc_...'. From list_stock_locations."),
        add: {
          type: "array",
          description:
            "Provider ids to LINK, e.g. ['packlink_packlink']. Each must appear in list_fulfillment_providers — that is necessary but not sufficient, which is why this tool exists.",
          items: { type: "string" },
        },
        remove: {
          type: "array",
          description:
            "Provider ids to UNLINK. Leaves every provider not named here untouched.",
          items: { type: "string" },
        },
      },
      ["id"]
    ),
  },
  // ---- Id producers: readers for the ids other tools demand --------------
  // Regions, sales channels and payment submissions were all demanded by
  // tools here with no way to be found — the same hole the stock locations
  // above fell into. A region id is needed to price a cart or quote; a
  // product is only purchasable through a sales channel it is linked to;
  // and link_payment_to_payout, unlink_payment_from_payout and
  // apply_partner_credit all take a payment submission id.
  {
    name: "list_regions",
    description:
      "List sales regions (paginated), each with its currency and the countries it covers. Supports free-text search via q. A region id is needed to price a cart or a quote, and nothing else surfaces it — start here whenever a tool asks for a `region_id`.",
    method: "GET",
    path: "/admin/regions",
    queryParams: ["limit", "offset", "q"],
    inputSchema: obj({ ...PAGINATION }),
  },
  {
    name: "get_region",
    description:
      "Get a single sales region by id (currency, countries, metadata).",
    method: "GET",
    path: "/admin/regions/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Region id, e.g. 'reg_...'.") }, ["id"]),
  },
  {
    name: "list_payment_providers",
    description:
      "List the payment providers registered in the container, so a region can be wired to one that actually EXISTS. 🔴 Region-enabled is not container-registered: naming a provider a region cannot resolve gives a buyer a checkout with no way to pay. Note the path — the route is /admin/payments/payment-providers, NOT /admin/payment-providers. Use before create_region / update_region.",
    method: "GET",
    path: "/admin/payments/payment-providers",
    queryParams: ["limit", "offset"],
    inputSchema: obj({ ...PAGE_ONLY }),
  },
  {
    name: "create_region",
    description:
      "Create a sales region: a currency, the countries it covers, and the payment providers a buyer there is offered. Sensitive: requires confirm:true.\n\n🔑 A region is what makes a currency BUYABLE. Prices can exist in a currency with no region — on this platform the FX fanout has been minting aed/cad/chf/cny/gbp prices on every variant that nobody could check out in, because no region sold in them. Creating the region is what turns those existing prices into revenue.\n\n⚠️ A country belongs to exactly ONE region. Passing a country already covered elsewhere MOVES it, changing the currency and tax basis that country is sold in — do that deliberately, not as a side effect of adding a neighbour.\n\n⚠️ Payment providers are the difference between a browsable region and a sellable one. Use `pp_stripe_stripe` for international card payments; `pp_stripe-connect_stripe-connect` is the PARTNER payout configuration and is not what a buyer pays through. Call list_payment_providers first.\n\nA region also needs a SHIPPING OPTION that reaches it before anyone can complete checkout — creating the region alone produces countries that can browse and add to cart but fail at the last step.",
    method: "POST",
    path: "/admin/regions",
    write: true,
    sensitive: true,
    bodyParams: [
      "name",
      "currency_code",
      "countries",
      "payment_providers",
      "automatic_taxes",
      "is_tax_inclusive",
      "metadata",
    ],
    inputSchema: obj(
      {
        name: STR("Region name as an operator will recognise it, e.g. 'United Kingdom'."),
        currency_code: STR("3-letter code, lower-case, e.g. 'gbp'. Must be one the STORE supports, or the FX fanout will never price into it."),
        countries: {
          type: "array",
          description: "Lower-case ISO-2 codes, e.g. ['gb']. Each may belong to only one region; listing one that is already covered MOVES it.",
          items: { type: "string" },
        },
        payment_providers: {
          type: "array",
          description: "Provider ids from list_payment_providers, e.g. ['pp_stripe_stripe']. Without one, a buyer reaches checkout with nothing to pay with.",
          items: { type: "string" },
        },
        automatic_taxes: {
          type: "boolean",
          description: "Let the tax provider calculate tax for this region.",
        },
        is_tax_inclusive: {
          type: "boolean",
          description: "Whether prices in this region already include tax.",
        },
        metadata: { type: "object", additionalProperties: true },
      },
      ["name", "currency_code", "countries"]
    ),
  },
  {
    name: "update_region",
    description:
      "Update a sales region — name, currency, the countries it covers, or its payment providers. Pass only what changes. Sensitive: requires confirm:true.\n\n⚠️ `countries` REPLACES the list wholesale; sending a short list silently drops every country you omitted, and those countries then resolve to no region at all. Read the region first.\n\n⚠️ Moving a country between regions changes the currency and tax basis it is sold in.",
    method: "POST",
    path: "/admin/regions/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    previewPath: "/admin/regions/:id",
    bodyParams: [
      "name",
      "currency_code",
      "countries",
      "payment_providers",
      "automatic_taxes",
      "is_tax_inclusive",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Region id, e.g. 'reg_...'."),
        name: STR("New region name."),
        currency_code: STR("3-letter code, lower-case."),
        countries: {
          type: "array",
          description: "REPLACEMENT list of lower-case ISO-2 codes — omitted countries are removed from the region.",
          items: { type: "string" },
        },
        payment_providers: {
          type: "array",
          description: "Replacement provider ids, e.g. ['pp_stripe_stripe'].",
          items: { type: "string" },
        },
        automatic_taxes: { type: "boolean" },
        is_tax_inclusive: { type: "boolean" },
        metadata: { type: "object", additionalProperties: true },
      },
      ["id"]
    ),
  },
  {
    name: "list_shipping_options",
    description:
      "List shipping options — the rates a buyer is actually offered at checkout. 🔴 A REGION IS NOT SELLABLE WITHOUT ONE. Creating a region gives a country prices and a payment provider, but with no shipping option reaching it the buyer browses, adds to cart, and fails at the last step — the same 'exists but cannot be sold' shape as a product with no shipping profile. Use this to answer 'can we actually ship to this region?' before announcing a new territory. Filter by service zone (`service_zone_id`) or, with `q`, by name.",
    method: "GET",
    path: "/admin/shipping-options",
    queryParams: ["limit", "offset", "q", "service_zone_id", "id"],
    inputSchema: obj({
      ...PAGINATION,
      q: STR("Free-text search over the option name."),
      service_zone_id: STR("Only options in this service zone."),
      id: STR("A specific shipping option id."),
    }),
  },
  /**
   * The two shipping-option WRITES.
   *
   * Until these existed there was no way to create or amend a shipping option
   * except the admin UI: no tool wrapped either route, and an authenticated
   * curl at prod is refused by the permission classifier. So "the flat rate is
   * loss-making, switch the lane to live rates" was a change nobody could
   * actually make from here.
   */
  {
    name: "create_shipping_option",
    description:
      "Create a shipping option — a rate a buyer can pick at checkout, or a quote-only row. Sensitive: requires confirm:true. Call list_shipping_options on the target `service_zone_id` first: options are what make a zone SELLABLE, and a second one competing with an existing rate is usually not what was wanted. 🔴 `prices` is REQUIRED even for `price_type: \"calculated\"` — send `[]` there; the carrier quotes, so a price row would be a second answer to the same question. 🔑 A FLAT option with no price in the cart's currency is simply not offered; a CALCULATED one has no prices and so is offered EVERYWHERE the zone reaches. That asymmetry is the whole trap: the only way to confine a calculated option to particular lanes is a `rules` entry, and a rule can only name a context key something actually publishes (`enabled_in_store`, `is_return`, `quote_id`, `cart_currency_code` — see the setShippingOptionsContext hook). ⚠️ A rule naming a key nobody publishes does not fail: the matcher stringifies the absent value to \"undefined\", so the option is EXCLUDED from every cart and looks merely unpopular. Exactly one of `type` or `type_id`. 🔴 The `provider_id` must be registered AND LINKED TO THIS ZONE'S STOCK LOCATION — two different facts, and list_fulfillment_providers only sees the first. It reports `is_enabled: true` for a provider attached to no location at all, and this route then fails with `Providers (x) are not enabled for the service location`. Check the location itself with get_stock_location and link it with set_location_fulfillment_providers (#2023). Registration is still worth confirming, since a provider configured in only one medusa-config file does not exist in prod.",
    method: "POST",
    path: "/admin/shipping-options",
    write: true,
    sensitive: true,
    bodyParams: [
      "name",
      "service_zone_id",
      "shipping_profile_id",
      "provider_id",
      "price_type",
      "type",
      "type_id",
      "prices",
      "rules",
      "data",
      "metadata",
    ],
    inputSchema: obj(
      {
        name: STR("Shown to the buyer at checkout, e.g. 'International (Packlink)'."),
        service_zone_id: STR("Service zone this option serves, e.g. 'serzo_...'. From list_shipping_options or the zone's fulfillment set."),
        shipping_profile_id: STR("Shipping profile id, e.g. 'sp_...'. From list_shipping_profiles — ⚠️ there is more than one, so do not take whichever comes back first (#1983)."),
        provider_id: STR("Fulfillment provider, e.g. 'manual_manual', 'packlink_packlink'. Must appear enabled in list_fulfillment_providers."),
        price_type: {
          type: "string",
          enum: ["flat", "calculated"],
          description:
            "'flat' prices from the `prices` rows; 'calculated' asks the provider per cart. A calculated option is only as good as its provider's calculatePrice — one that cannot quote a lane falls back or throws.",
        },
        type: obj(
          {
            label: STR("Short label, e.g. 'International'."),
            description: STR("What this option is."),
            code: STR("Stable code, unique per option, e.g. 'international-packlink-Y49EF4ZP'."),
          },
          ["label", "code"]
        ),
        type_id: STR("Reuse an existing shipping option type instead of creating one. Exactly one of `type` / `type_id`."),
        prices: {
          type: "array",
          description:
            "Price rows — REQUIRED by the validator; send `[]` for a calculated option. Each row is either { currency_code, amount } or { region_id, amount }, optionally with `rules` (free-shipping bands: only `item_total` is a legal attribute and its `value` is a NUMBER).",
          items: {
            type: "object",
            properties: {
              currency_code: STR("Lower-case 3-letter code, e.g. 'gbp'. Mutually exclusive with region_id."),
              region_id: STR("Region id. Mutually exclusive with currency_code."),
              amount: { type: "number", description: "Amount in the currency's own units, as the admin UI shows it." },
              rules: {
                type: "array",
                description: "Bands, e.g. free shipping between two basket totals.",
                items: obj(
                  {
                    attribute: { type: "string", enum: ["item_total"], description: "Only 'item_total' is accepted." },
                    operator: { type: "string", description: "gte | lte | gt | lt | eq." },
                    value: { type: "number", description: "A NUMBER, not a string." },
                  },
                  ["attribute", "operator", "value"]
                ),
              },
            },
            additionalProperties: false,
          },
        },
        rules: {
          type: "array",
          description:
            "Who the option is offered to. `{ attribute: 'enabled_in_store', operator: 'eq', value: 'true' }` makes it visible in a cart; 'false' hides it from every cart while leaving it quotable. Values are STRINGS even when they read as booleans or currencies.",
          items: obj(
            {
              attribute: STR("Context key, e.g. 'enabled_in_store', 'is_return', 'cart_currency_code'."),
              operator: STR("eq | ne | in | nin | gt | gte | lt | lte."),
              value: {
                description: "A string, or an array of strings for `in`/`nin`.",
                anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
              },
            },
            ["attribute", "operator", "value"]
          ),
        },
        data: {
          type: "object",
          additionalProperties: true,
          description:
            "Provider-specific settings, handed to the provider verbatim on every quote — e.g. Packlink's parcel defaults (`default_weight_kg`, `default_length_cm`, …) and `flat_fallback_amounts`. This is how one option differs from another on the SAME provider.",
        },
        metadata: { type: "object", additionalProperties: true },
      },
      ["name", "service_zone_id", "shipping_profile_id", "provider_id", "price_type", "prices"]
    ),
    sideEffects:
      "A store-enabled option is offered at checkout immediately. If its provider cannot createFulfillment, orders that pick it cannot be fulfilled from the admin — check before enabling one.",
    nextSteps: ["list_shipping_options", "update_shipping_option"],
  },
  {
    name: "update_shipping_option",
    description:
      "Amend an existing shipping option — its name, provider, price type, provider `data`, prices or rules. Sensitive: requires confirm:true. 🔴🔴 `prices` REPLACES THE WHOLE SET. A row you leave out is DELETED, not left alone — the same shape as a variant price save that hard-deleted 11 rows. So to change ONE currency, read the option with list_shipping_options first and re-send EVERY price you intend to keep, each with its `id`, including the free-shipping bands and their `rules`. Omit `prices` entirely and the set is untouched; that is the safe call when you only mean to rename or repoint something. 🔑 `rules` behaves the same way, so omit it unless you mean to rewrite the rule set. ⚠️ Removing a currency's price row does not disable the option — it makes it unofferable in THAT currency only, which is exactly how you hand a lane over to a calculated option without touching the others.",
    method: "POST",
    path: "/admin/shipping-options/:id",
    pathParams: ["id"],
    previewPath: "/admin/shipping-options/:id",
    write: true,
    sensitive: true,
    bodyParams: [
      "name",
      "provider_id",
      "shipping_profile_id",
      "price_type",
      "type",
      "type_id",
      "prices",
      "rules",
      "data",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Shipping option id, e.g. 'so_...'."),
        name: STR("New name shown at checkout."),
        provider_id: STR("Repoint at a different fulfillment provider."),
        shipping_profile_id: STR("Move to a different shipping profile."),
        price_type: {
          type: "string",
          enum: ["flat", "calculated"],
          description:
            "⚠️ Turning a flat option calculated makes its price rows meaningless — including any free-shipping bands, which then simply stop applying. Usually you want a SECOND, calculated option instead.",
        },
        type: obj(
          {
            label: STR("Short label."),
            description: STR("What this option is."),
            code: STR("Stable code."),
          },
          ["label", "code"]
        ),
        type_id: STR("Reuse an existing type. Only one of `type` / `type_id`."),
        prices: {
          type: "array",
          description:
            "🔴 THE REPLACEMENT SET, not a patch. Re-send every row you are keeping WITH its `id` (and its `rules`, which are likewise replaced per row). Omit the field to leave prices alone.",
          items: {
            type: "object",
            properties: {
              id: STR("Existing price row id — carry it to keep that row rather than mint a new one."),
              currency_code: STR("Lower-case 3-letter code."),
              region_id: STR("Region id. Mutually exclusive with currency_code."),
              amount: { type: "number", description: "Amount in the currency's own units." },
              rules: {
                type: "array",
                description: "Bands for this row. Only `item_total`, and `value` is a NUMBER.",
                items: obj(
                  {
                    attribute: { type: "string", enum: ["item_total"], description: "Only 'item_total' is accepted." },
                    operator: STR("gte | lte | gt | lt | eq."),
                    value: { type: "number", description: "A NUMBER, not a string." },
                  },
                  ["attribute", "operator", "value"]
                ),
              },
            },
            additionalProperties: false,
          },
        },
        rules: {
          type: "array",
          description:
            "The replacement rule set. Carry each existing rule's `id` to keep it. Omit the field to leave rules alone.",
          items: obj(
            {
              id: STR("Existing rule id — omit to create a new rule."),
              attribute: STR("Context key, e.g. 'enabled_in_store', 'cart_currency_code'."),
              operator: STR("eq | ne | in | nin | gt | gte | lt | lte."),
              value: {
                description: "A string, or an array of strings for `in`/`nin`.",
                anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
              },
            },
            ["attribute", "operator", "value"]
          ),
        },
        data: {
          type: "object",
          additionalProperties: true,
          description: "Provider settings, replaced wholesale — re-send the keys you are keeping.",
        },
        metadata: { type: "object", additionalProperties: true },
      },
      ["id"]
    ),
    sideEffects:
      "Takes effect on the next cart that lists options. Dropping a price row makes the option unofferable in that currency; existing orders are unaffected.",
    nextSteps: ["list_shipping_options"],
  },
  {
    name: "list_shipping_profiles",
    description:
      "List shipping profiles. A product without one CANNOT BE FULFILLED: Medusa writes no product↔profile link when the profile is absent, and 22 of 97 prod products were born that way (#1982). Use this to find the profile id a product should carry, and to see how many profiles exist — ⚠️ code that reads 'the' profile with `take:1` silently picks an arbitrary one the moment there is more than one (#1983).",
    method: "GET",
    path: "/admin/shipping-profiles",
    queryParams: ["limit", "offset", "q", "id"],
    inputSchema: obj({
      ...PAGINATION,
      q: STR("Free-text search over the profile name."),
      id: STR("A specific shipping profile id."),
    }),
  },
  {
    name: "list_fulfillment_providers",
    description:
      "List the fulfillment providers registered in the container — the carriers that can actually move goods. Registered is not the same as reaching a given destination: a provider must also be attached to a service zone that covers the country. Pair with list_shipping_options when asking why a region cannot be shipped to.",
    method: "GET",
    path: "/admin/fulfillment-providers",
    queryParams: ["q", "limit", "offset", "is_enabled"],
    inputSchema: obj({
      ...PAGINATION,
      is_enabled: { type: "boolean", description: "Filter to enabled providers only." },
    }),
  },
  {
    name: "list_sales_channels",
    description:
      "List sales channels (paginated). Supports free-text search via q. A product is only purchasable through a sales channel it is linked to — use this to find a channel id, or to see which storefronts a product can sell through.",
    method: "GET",
    path: "/admin/sales-channels",
    queryParams: ["limit", "offset", "q"],
    inputSchema: obj({ ...PAGINATION }),
  },
  {
    name: "get_sales_channel",
    description:
      "Get a single sales channel by id (name, description, is_disabled).",
    method: "GET",
    path: "/admin/sales-channels/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Sales channel id, e.g. 'sc_...'.") }, ["id"]),
  },
  {
    name: "list_payment_submissions",
    description:
      "List payment submissions — payouts (paginated). Supports free-text search via q and an optional status filter. The payout id this produces is required by link_payment_to_payout, unlink_payment_from_payout and apply_partner_credit — the three tools that act on a payout.",
    method: "GET",
    path: "/admin/payment-submissions",
    queryParams: ["limit", "offset", "q", "status"],
    inputSchema: obj({ ...PAGINATION, status: STR("Optional status filter.") }),
  },
  {
    name: "get_payment_submission",
    description:
      "Get a single payment submission (payout) by id, with its lines, status and the partner it pays. `approval_check` says, for each inventory order it bills, the amount claimed, the amount allowed now and what is already paid, with `warnings` when the claim is over the limit or already paid. Tell the user about every warning before they approve. `pay_hold`, when set, is why it cannot be approved yet (a producer's report of failed pieces is still open).",
    method: "GET",
    path: "/admin/payment-submissions/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Payment submission id.") }, ["id"]),
  },
  /**
   * The payout CREATION side of money (#1710 follow-on).
   *
   * The reader trio above (`list_payment_submissions`, `get_payment_submission`,
   * and the payable lookups) can only ever look at what exists. Claiming a
   * payable run — turning "this partner is owed ₹8,974" into an actual payout
   * row — had no MCP tool at all; `link_payment_to_payout` settles an EXISTING
   * payout and needs one first. These two rows wrap the create route and its
   * Draft→Pending transition, so the whole flow (find payable -> create
   * submission -> submit) is reachable from the assistant.
   */
  {
    name: "create_payment_submission",
    description:
      "Create a payout submission for a partner — the admin-side claim that turns completed production runs / inventory orders into a bill. Sensitive: requires confirm:true. ALWAYS dry_run first. " +
      "🔑 `status: \"Draft\"` creates the payout WITHOUT submitting it — a draft is the safe shape for preparing a payout for review, and submitting it is a SEPARATE step (submit_payment_submission, which POSTs /admin/payment-submissions/:id/submit). Omit `status` for the workflow default (Pending). " +
      "🔴 `production_run_ids` is the double-pay guard's EVIDENCE: a map of design id -> array of production run ids being claimed. Omitting it weakens the duplicate-payment check — the workflow cannot then prove which completed runs this payout covers. Read list_payable_runs / list_payable_inventory_orders first to see what can still be billed for this partner.",
    method: "POST",
    path: "/admin/payment-submissions",
    write: true,
    sensitive: true,
    bodyParams: [
      "partner_id",
      "design_ids",
      "task_ids",
      "notes",
      "documents",
      "quantities",
      "unit_amounts",
      "cost_overrides",
      "task_cost_overrides",
      "rate_breakdown",
      "production_run_ids",
      "status",
      "currency",
      "run_lines",
      "inventory_order_lines",
      "dropship_lines",
      "store_sale_lines",
      "require_design_status",
      "metadata",
    ],
    inputSchema: obj(
      {
        partner_id: STR(
          "Partner id the payout is created for, e.g. 'partner_...'. Required."
        ),
        design_ids: {
          type: "array",
          description:
            "Design ids this payout pays for — one line per design. Requires at least one design, task, run_line or inventory_order_line across the whole request.",
          items: { type: "string" },
        },
        task_ids: {
          type: "array",
          description: "Task ids this payout pays for.",
          items: { type: "string" },
        },
        notes: STR("Free-text note describing the payout — shown to reviewers."),
        documents: {
          type: "array",
          description: "Attached documents. Each { id?, url, filename?, mimeType? }.",
          items: {
            type: "object",
            properties: {
              id: STR("Existing document id (optional)."),
              url: STR("Document URL (required)."),
              filename: STR("Optional filename."),
              mimeType: STR("Optional MIME type."),
            },
            required: ["url"],
          },
        },
        quantities: {
          type: "object",
          description: "Units billed per design, keyed by design id. Absent means 1.",
          additionalProperties: { type: "number" },
        },
        unit_amounts: {
          type: "object",
          description:
            "Agreed rate per unit, keyed by design id. Beats the design's stored cost — the run's partner_cost_estimate is what was agreed with the partner.",
          additionalProperties: { type: "number" },
        },
        cost_overrides: {
          type: "object",
          description:
            "Typed line TOTAL per design. Wins outright; never multiplied by quantity.",
          additionalProperties: { type: "number" },
        },
        task_cost_overrides: {
          type: "object",
          description: "Typed line total per task.",
          additionalProperties: { type: "number" },
        },
        rate_breakdown: {
          type: "object",
          description:
            "Per-piece prices within one design's line, keyed by design id (#1596) — '3 at 850 and 1 at 1,200'. Each design maps to an array of { quantity, unit_amount } bands. AT LEAST TWO bands: one band is an ordinary priced line and belongs in quantities + unit_amounts.",
          additionalProperties: {
            type: "array",
            items: {
              type: "object",
              properties: {
                quantity: { type: "number", description: "Pieces in this band." },
                unit_amount: { type: "number", description: "Per-piece rate." },
              },
              required: ["quantity", "unit_amount"],
            },
          },
        },
        production_run_ids: {
          type: "object",
          description:
            "🔴 The double-pay guard's EVIDENCE: a map of design id -> array of production run ids being claimed. Omitting it weakens the duplicate-payment check — the workflow cannot prove which completed runs this payout covers. Read list_payable_runs first and supply the run ids it names.",
          additionalProperties: { type: "array", items: { type: "string" } },
        },
        status: STR(
          "'Draft' creates the payout WITHOUT submitting it (safe for review); submitting is a separate step (submit_payment_submission). 'Pending' submits immediately. Omit for the workflow default."
        ),
        currency: STR(
          "The payout's currency, e.g. 'inr'. Absent means the partner's own currency, then inr."
        ),
        run_lines: {
          type: "array",
          description:
            "Payout lines sourced from production RUNS (#1612) — the only expression for a run with design_id null. Each { run_ids (min 1), amount?, quantity?, order_id?, label?, currency? }.",
          items: {
            type: "object",
            properties: {
              run_ids: {
                type: "array",
                description: "The runs this line pays for.",
                items: { type: "string" },
              },
              amount: { type: "number", description: "Line amount override (optional)." },
              quantity: { type: "number", description: "Line quantity (optional)." },
              order_id: STR("Originating order id (optional)."),
              label: STR("Display label (optional)."),
              currency: STR("Line currency (optional)."),
            },
            required: ["run_ids"],
          },
        },
        inventory_order_lines: {
          type: "array",
          description:
            "Payout lines sourced from INVENTORY ORDERS — material bought from the partner. Each { inventory_order_id (required), amount?, currency?, paid_ahead_note? }. Left absent, the amount is derived from what was actually received. A claim may total at most the value of the goods received so far (plus the same share of the order's tax and shipping), or the agreed advance; a sample order is held to this once a receipt is recorded. 🔑 Money ALREADY paid before delivery beyond the order's advance share: set `paid_ahead_note` (why) with an explicit `amount` — the line may then bill up to the ordered total before goods arrive, without changing the order's payment terms.",
          items: {
            type: "object",
            properties: {
              inventory_order_id: STR("Inventory order id (required)."),
              amount: { type: "number", description: "Amount override (optional; required with paid_ahead_note)." },
              currency: STR("Line currency (optional)."),
              paid_ahead_note: STR("Only when the money already left the bank ahead of the order's terms: say why (e.g. 'Founder paid ₹15,000 second advance 8 Dec, ref CJ17061495'). Lifts the before-delivery limit up to the ordered total."),
            },
            required: ["inventory_order_id"],
          },
        },
        store_sale_lines: {
          type: "array",
          description:
            "Sales on this SELLER partner's own store that JYT's gateway collected: the seller's share (price after discounts, ex tax, less the maker's pay on drop-ship lines, less refunds). Each { order_id (required), amount? }. Payable only 7 days after full delivery (list_settleable_store_sales). Left absent, the amount is what is still owed; a stated amount may be lower, never higher. INR payouts only.",
          items: {
            type: "object",
            properties: {
              order_id: STR("The store order id, 'order_...' (required)."),
              amount: { type: "number", description: "Amount in INR, at most what is still owed (optional)." },
            },
            required: ["order_id"],
          },
        },
        dropship_lines: {
          type: "array",
          description:
            "#2732 — drop-ship orders this SUPPLIER partner shipped for a producer's store. Each { order_id (required), amount? }. Left absent, the amount is what is still owed (list_payable_dropship); a stated amount may be lower, never higher. INR payouts only. Owed only once the shipment is shipped.",
          items: {
            type: "object",
            properties: {
              order_id: STR("The store order id, 'order_...' (required)."),
              amount: { type: "number", description: "Amount in INR, at most what is still owed (optional)." },
            },
            required: ["order_id"],
          },
        },
        require_design_status: BOOL(
          "Skip the design-status gate (must be Approved/Commerce_Ready). An admin paying out a finished run is exactly the position where this is needed."
        ),
        metadata: {
          type: "object",
          description:
            "Optional key/value metadata. 🔴 Do NOT put money fields here — use the typed quantities / unit_amounts / cost_overrides / task_cost_overrides fields, or the request is refused.",
        },
      },
      ["partner_id"]
    ),
    sideEffects:
      "Creates a payment submission row (Draft or Pending). With status Pending it also runs the claim guards — a completed run already on another non-Rejected payout is refused. With Draft it records the claim without submitting it.",
    nextSteps: [
      "submit_payment_submission",
      "get_payment_submission",
      "list_payable_runs",
      "list_payable_inventory_orders",
    ],
  },
  {
    name: "submit_payment_submission",
    description:
      "Move a payment submission from Draft to Pending, in place (#1604) — the separate step after create_payment_submission created a Draft. Sensitive: requires confirm:true. 🔑 The money, designs and runs already sit on the draft; this transition re-runs the claim guards (a completed run already on another non-Rejected payout is refused) but takes nothing but an optional note. ALWAYS dry_run first to see the draft before submitting it.",
    method: "POST",
    path: "/admin/payment-submissions/:id/submit",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["notes"],
    previewPath: "/admin/payment-submissions/:id",
    inputSchema: obj(
      {
        id: STR("Payment submission id to submit, e.g. the id create_payment_submission returned."),
        notes: STR("Optional note recorded on the submission."),
      },
      ["id"]
    ),
    sideEffects:
      "Moves the submission from Draft to Pending in place. A submitted payout becomes visible for review; the claim guards re-run as part of the transition.",
    nextSteps: ["get_payment_submission", "list_payment_submissions"],
  },
  {
    name: "list_inventory_items",
    description: "List inventory items (paginated). Supports free-text search via q.",
    method: "GET",
    path: "/admin/inventory-items",
    queryParams: ["limit", "offset", "q"],
    inputSchema: obj({ ...PAGINATION }),
  },
  /**
   * The inventory item's own lifecycle — #1905.
   *
   * `list_inventory_items` existed alone: a reader with no way to open one row,
   * create one, place it at a location, count it, hold it, or divide it. Every
   * one of those is a real route, and the raw-material tools below demand an
   * `iitem_` id that only these produce for a good we did not buy on an order.
   *
   * ⚠️ The ordinary path to an inventory item is NOT `create_inventory_item`.
   * A partner-supplied variant carries `manage_inventory: false` and has no
   * item row at all; adding an inventory-order line that names the variant is
   * what creates it (`ensureLineInventoryItems`, #1662 — idempotent, and
   * deliberately not compensated). Reach for `create_inventory_item` only for
   * stock that arrives outside an order.
   */
  {
    name: "get_inventory_item",
    description:
      "Get one inventory item by id, with its location levels and raw-material data. Read. Call it before any level, reservation or split write — the stocked quantity you are about to change is only visible here.",
    method: "GET",
    path: "/admin/inventory-items/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Inventory item id, e.g. 'iitem_...'.") }, ["id"]),
  },
  {
    name: "create_inventory_item",
    description:
      "Create a standalone inventory item — stock that exists at our end without a product variant or a purchase order behind it. Sensitive: requires confirm:true. " +
      "🔑 This is the UNUSUAL door. A partner-supplied variant has no inventory item until an inventory-order line names it, and that path also links the item to the variant; an item created here is linked to NOTHING and will not appear against any product. Prefer create_inventory_order / update_inventory_order_lines with a `variant_id` unless the stock genuinely arrived outside an order. " +
      "`location_levels` places it and counts it in the same call, using a `sloc_` id from list_stock_locations — otherwise the item exists in no warehouse and every consumption read returns zero.",
    method: "POST",
    path: "/admin/inventory-items",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "title",
      "sku",
      "description",
      "unit_of_measure",
      "requires_shipping",
      "hs_code",
      "origin_country",
      "mid_code",
      "material",
      "weight",
      "length",
      "height",
      "width",
      "thumbnail",
      "metadata",
      "location_levels",
    ],
    inputSchema: obj(
      {
        title: STR("What the item is called, e.g. '33s Kala Cotton'."),
        sku: STR("Optional SKU."),
        description: STR("Optional longer description."),
        unit_of_measure: STR("Unit the quantity is counted in, e.g. 'Meter'."),
        requires_shipping: BOOL("Whether the item physically ships."),
        hs_code: STR("HS/HSN customs code."),
        origin_country: STR("ISO-2 country of origin, e.g. 'IN'."),
        mid_code: STR("Manufacturer Identification (MID) code."),
        material: STR("Material description for customs."),
        weight: INT("Weight in grams."),
        length: INT("Length in centimetres."),
        height: INT("Height in centimetres."),
        width: INT("Width in centimetres."),
        thumbnail: STR("Thumbnail image URL."),
        metadata: { type: "object", description: "Free-form metadata." },
        location_levels: {
          type: "array",
          description:
            "Where this stock sits and how much of it, created with the item. Each entry is { location_id (sloc_..., from list_stock_locations), stocked_quantity?, incoming_quantity? }. An item with no level is held nowhere.",
          items: {
            type: "object",
            properties: {
              location_id: STR("Stock location id, e.g. 'sloc_...'."),
              stocked_quantity: INT("Units physically on hand at this location."),
              incoming_quantity: INT("Units expected but not yet received."),
            },
            required: ["location_id"],
            additionalProperties: false,
          },
        },
      },
      []
    ),
    nextSteps: ["set_inventory_level", "add_inventory_raw_material"],
  },
  {
    name: "list_inventory_levels",
    description:
      "List an inventory item's location levels — which warehouses hold it, and the stocked / reserved / incoming counts at each. Read. This is the only place the per-location split is visible: `list_inventory_items` shows the item, not where it is.",
    method: "GET",
    path: "/admin/inventory-items/:id/location-levels",
    pathParams: ["id"],
    queryParams: ["limit", "offset"],
    inputSchema: obj(
      {
        id: STR("Inventory item id, e.g. 'iitem_...'."),
        limit: INT("Max results (default 20)."),
        offset: INT("Pagination offset."),
      },
      ["id"]
    ),
  },
  {
    name: "set_inventory_level",
    description:
      "Associate an inventory item with a stock location and set its opening counts — the level row that makes the item exist AT a warehouse. Sensitive: requires confirm:true. " +
      "Read the `sloc_` id from list_stock_locations first: it is not guessable, and a level written at the wrong end reads as a delivery that never arrived. " +
      "Use this to place stock somewhere for the FIRST time; `update_inventory_level` changes a location it already sits at, and re-creating an existing level is refused. " +
      "🔑 `stocked_quantity` is an ABSOLUTE count, not a delta.",
    method: "POST",
    path: "/admin/inventory-items/:id/location-levels",
    pathParams: ["id"],
    previewPath: "/admin/inventory-items/:id/location-levels",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["location_id", "stocked_quantity", "incoming_quantity"],
    inputSchema: obj(
      {
        id: STR("Inventory item id, e.g. 'iitem_...'."),
        location_id: STR(
          "Stock location id, e.g. 'sloc_...'. Read it from list_stock_locations — it is not guessable, and a level written at the wrong end reads as a delivery that never arrived."
        ),
        stocked_quantity: INT("Units physically on hand. ABSOLUTE, not a delta."),
        incoming_quantity: INT("Units expected but not yet received."),
      },
      ["id", "location_id"]
    ),
    nextSteps: ["list_inventory_levels"],
  },
  {
    name: "update_inventory_level",
    description:
      "Change the counts on a location an inventory item ALREADY sits at. Sensitive: requires confirm:true. " +
      "🔑 `stocked_quantity` is an ABSOLUTE count, not a delta — sending 10 against a level of 40 sets it to 10 and loses 30 units of stock. Read list_inventory_levels first and send the number you want to end up with. " +
      "It cannot move stock between locations: that is a split, or a level at each end.",
    method: "POST",
    path: "/admin/inventory-items/:id/location-levels/:location_id",
    pathParams: ["id", "location_id"],
    previewPath: "/admin/inventory-items/:id/location-levels",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["stocked_quantity", "incoming_quantity"],
    inputSchema: obj(
      {
        id: STR("Inventory item id, e.g. 'iitem_...'."),
        location_id: STR("Stock location id the level is held at, e.g. 'sloc_...'."),
        stocked_quantity: INT("Units on hand AFTER this write. Absolute, not a delta."),
        incoming_quantity: INT("Units expected but not yet received. Absolute."),
      },
      ["id", "location_id"]
    ),
    sideEffects:
      "Overwrites the stored count outright. A wrong number here is indistinguishable from a real stock movement afterwards.",
    nextSteps: ["list_inventory_levels"],
  },
  {
    name: "list_reservations",
    description:
      "List stock reservations — quantities held at a location against an order line or held manually, so they cannot be sold twice. Read. Filter by inventory_item_id, location_id or line_item_id. A level's `reserved_quantity` is the sum of these; this is where you see WHO holds it.",
    method: "GET",
    path: "/admin/reservations",
    queryParams: [
      "limit",
      "offset",
      "inventory_item_id",
      "location_id",
      "line_item_id",
    ],
    inputSchema: obj({
      limit: INT("Max results (default 20)."),
      offset: INT("Pagination offset."),
      inventory_item_id: STR("Filter to one inventory item, e.g. 'iitem_...'."),
      location_id: STR("Filter to one stock location, e.g. 'sloc_...'."),
      line_item_id: STR("Filter to the order line the stock is held for."),
    }),
  },
  {
    name: "create_reservation",
    description:
      "Hold a quantity of an inventory item at a location so it cannot be sold or consumed elsewhere. Sensitive: requires confirm:true. " +
      "The stock stays where it is — a reservation moves nothing and changes no stocked_quantity; it raises `reserved_quantity`, which is what makes the rest unavailable. " +
      "Leave `line_item_id` unset for a manual hold (a sample pulled for a buyer, cloth set aside for a run); set it to bind the hold to an order line.",
    method: "POST",
    path: "/admin/reservations",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "inventory_item_id",
      "location_id",
      "quantity",
      "line_item_id",
      "description",
      "metadata",
    ],
    inputSchema: obj(
      {
        inventory_item_id: STR("Inventory item to hold, e.g. 'iitem_...'."),
        location_id: STR("Stock location the hold is taken at, e.g. 'sloc_...'."),
        quantity: INT("Units to hold. Must not exceed what is available at that location."),
        line_item_id: STR(
          "Order line this hold is for. Omit for a manual hold with no order behind it."
        ),
        description: STR("Why the stock is held — the only record a later reader gets."),
        metadata: { type: "object", description: "Free-form metadata." },
      },
      ["inventory_item_id", "location_id", "quantity"]
    ),
    nextSteps: ["list_reservations"],
  },
  {
    name: "delete_reservation",
    description:
      "Release a reservation, returning the held quantity to available stock. DELETE, so sensitive: requires confirm:true. Deleting the hold does NOT change stocked_quantity — nothing is consumed, the stock simply stops being spoken for.",
    method: "DELETE",
    path: "/admin/reservations/:id",
    pathParams: ["id"],
    previewPath: "/admin/reservations/:id",
    write: true,
    sensitive: true,
    tier: "write",
    inputSchema: obj({ id: STR("Reservation id, e.g. 'res_...'.") }, ["id"]),
    nextSteps: ["list_reservations"],
  },
  {
    name: "split_inventory_item",
    description:
      "Divide an inventory item in two: `quantity` units leave the source and become a NEW item titled `new_title`, carrying a copy of the source's raw-material record. Sensitive: requires confirm:true. " +
      "This is how one bolt of greige becomes 'dyed' and 'undyed', or how a partner's delivery is separated into gradings — the two halves then price, move and get consumed independently. " +
      "🔑 `location_id` takes the whole split from that ONE location; omit it and the split is taken proportionally across every location the item sits at. " +
      "`raw_material_overrides` is what makes the new half a different material (its colour, grade or name) rather than a second row of the same thing — without it the copy is indistinguishable from its source.",
    method: "POST",
    path: "/admin/inventory-items/:id/split",
    pathParams: ["id"],
    previewPath: "/admin/inventory-items/:id",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["quantity", "new_title", "location_id", "raw_material_overrides"],
    inputSchema: obj(
      {
        id: STR("Inventory item to split, e.g. 'iitem_...'."),
        quantity: INT(
          "Units to move OUT of the source into the new item. Positive, and no more than the source holds."
        ),
        new_title: STR("Title of the item created by the split."),
        location_id: STR(
          "Take the whole split from this location only. Omit to split proportionally across every location."
        ),
        raw_material_overrides: {
          type: "object",
          description:
            "What differs about the new half: { name?, color?, composition?, grade?, description?, extra? } — `extra` is a flat string map merged into the copied specifications. Anything omitted is inherited from the source.",
        },
      },
      ["id", "quantity", "new_title"]
    ),
    sideEffects:
      "Creates a second inventory item and decrements the source. The two are not linked afterwards — nothing records that they were once one lot beyond the titles you give them.",
    nextSteps: ["list_inventory_levels", "get_inventory_item"],
  },
  {
    name: "get_raw_material",
    description:
      "Get one raw material by id, with its material type. Read. The id comes from list_raw_materials or get_inventory_item. Call this before update_inventory_raw_material — the update is a partial, but `specifications` and `media` REPLACE wholesale, so you cannot write a correct partial without seeing what is stored.",
    method: "GET",
    path: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId",
    pathParams: ["id", "rawMaterialId"],
    inputSchema: obj(
      {
        id: STR("Inventory item id, e.g. 'iitem_...'."),
        rawMaterialId: STR("Raw material id (from list_raw_materials / get_inventory_item)."),
      },
      ["id", "rawMaterialId"]
    ),
    nextSteps: ["update_inventory_raw_material"],
  },
  {
    name: "update_inventory_raw_material",
    description:
      "Update an existing raw material — its attributes (colour, grade, width, weight, composition), its specifications, its cost, and its photos. Sensitive: requires confirm:true. " +
      "A PARTIAL update: fields you omit are left alone. But `specifications` and `media` are whole values, so passing either REPLACES what is stored — read get_raw_material first and send the merged object, or you will delete the keys you did not resend. " +
      "🔑 Photos live at `media.files`, an array of URLs: `{ \"files\": [\"https://...jpg\"] }`. `{ \"files\": [] }` is the shape a material gets when someone opened the media form and saved nothing — it is NOT a photographed material, though it passes any `media != null` check. " +
      "🔑 The free-form attribute store is `specifications` (the fabrics here use gi_status / technique / weave_type, and often comb, loom, pick, artist, weight). The `attributes` column is unused — do not reach for it.",
    method: "PUT",
    path: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId",
    pathParams: ["id", "rawMaterialId"],
    previewPath: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["rawMaterialData"],
    inputSchema: obj(
      {
        id: STR("Inventory item id, e.g. 'iitem_...'."),
        rawMaterialId: STR("Raw material id to update."),
        rawMaterialData: {
          type: "object",
          description:
            "The fields to change. Any of: name, description, composition, color, grade, width, weight, unit_of_measure (Meter|Yard|Kilogram|Gram|Piece|Roll|Other), unit_cost, cost_currency, minimum_order_quantity, lead_time_days, certification, usage_guidelines, storage_requirements, status (Active|Discontinued|Under_Review|Development), material_type or material_type_id, metadata, specifications (REPLACES), media (REPLACES; { files: [url] }).",
        },
      },
      ["id", "rawMaterialId", "rawMaterialData"]
    ),
    sideEffects:
      "Replaces `specifications` and `media` outright when either is passed. Omit a key to leave it untouched.",
    nextSteps: ["get_raw_material"],
  },
  {
    name: "list_partner_material_prices",
    description:
      "List partner LOCAL materials — what a partner or maker added from their own shelf in the partner app — with the price they gave (`partner_price`). Read. Defaults to status=pending, the approval queue. 🔑 A pending price counts toward NOTHING: `unit_cost` stays empty until decide_partner_material_price approves it.",
    method: "GET",
    path: "/admin/inventory-items/raw-materials/partner-prices",
    queryParams: ["status", "partner_id"],
    inputSchema: obj({
      status: {
        type: "string",
        enum: ["pending", "approved", "rejected", "all"],
        description: "Which prices to list. Default pending.",
      },
      partner_id: STR("Only this partner's materials."),
    }),
    nextSteps: ["decide_partner_material_price", "get_raw_material"],
  },
  {
    name: "decide_partner_material_price",
    description:
      "Approve or reject the price a partner gave for one of their local materials. Sensitive: requires confirm:true. " +
      "approve → the material's unit_cost becomes the partner's price (or `unit_cost` if you pass a corrected figure) and it starts counting toward design cost — and so toward what we may owe. reject → unit_cost is left alone. " +
      "Only a PENDING price can be decided; change a decided one with update_inventory_raw_material.",
    method: "POST",
    path: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId/partner-price",
    pathParams: ["id", "rawMaterialId"],
    write: true,
    sensitive: true,
    // No `tier: "write"`: approving moves design cost and so what we may owe —
    // a money decision stays at the admin tier (tool-tiers.unit.spec).
    bodyParams: ["decision", "unit_cost", "note"],
    inputSchema: obj(
      {
        id: STR("Inventory item id (inventory_item_id from list_partner_material_prices)."),
        rawMaterialId: STR("Raw material id (raw_material_id from list_partner_material_prices)."),
        decision: { type: "string", enum: ["approve", "reject"], description: "approve or reject." },
        unit_cost: { type: "number", description: "Optional: approve this corrected per-unit figure instead of the partner's." },
        note: STR("Optional reason, kept on the price record."),
      },
      ["id", "rawMaterialId", "decision"]
    ),
    sideEffects:
      "approve writes unit_cost + cost_currency on the raw material, which moves the cost of every design using it.",
    nextSteps: ["list_partner_material_prices"],
  },
  {
    name: "get_material_supply",
    description:
      "Read who makes a raw material (the partner staff set; null = worked out from the purchase orders) and its price for whole packs: `pack` {size, discount_percent, from_supplier, unit_cost}, null = no pack price. Read.",
    method: "GET",
    path: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId/supply",
    pathParams: ["id", "rawMaterialId"],
    inputSchema: obj(
      { id: STR("Inventory item id."), rawMaterialId: STR("Raw material id.") },
      ["id", "rawMaterialId"]
    ),
    nextSteps: ["set_material_supply"],
  },
  {
    name: "set_material_supply",
    description:
      "Say who makes a raw material, and set its price for whole packs. Sensitive: requires confirm:true. " +
      "`supplier_partner_id`: the partner who makes it; producers see the name on their cost plan; null clears it. " +
      "`pack`: {size: the real length of one pack in the material's unit, 11.8 is fine; discount_percent: off the material's price for whole packs only, max 50; from_supplier: true when the SUPPLIER gives the discount, so JYT owes them that much less for those packs too, false when JYT gives it}; null clears it. " +
      "Producers see and pay the new price from now on. Nothing already taken, ordered or billed changes. Leave out what should stay.",
    method: "POST",
    path: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId/supply",
    previewPath: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId/supply",
    pathParams: ["id", "rawMaterialId"],
    bodyParams: ["supplier_partner_id", "pack"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Inventory item id."),
        rawMaterialId: STR("Raw material id."),
        supplier_partner_id: { type: ["string", "null"], description: "The partner who makes it. null = clear." },
        pack: {
          type: ["object", "null"],
          description: "The price for whole packs. null = no pack price.",
          properties: {
            size: { type: "number", description: "Length of one pack, in the material's unit." },
            discount_percent: { type: "number", description: "Percent off for whole packs, up to 50." },
            from_supplier: { type: "boolean", description: "true = the supplier gives the discount; false = JYT does." },
          },
          required: ["size", "discount_percent", "from_supplier"],
        },
      },
      ["id", "rawMaterialId"]
    ),
    nextSteps: ["get_material_supply"],
  },
  {
    name: "set_courier_cost",
    description:
      "Say what the courier really charged for one booked parcel of a maker's finished pieces. On a job whose producer agreed to pay the courier it goes on their bill at that cost, with no fee; on any other job it is refused with the reason. Saying it again replaces the figure (never adds), and 0 takes it off.",
    method: "POST",
    path: "/admin/production-runs/:id/transfers/:transferId/courier-cost",
    pathParams: ["id", "transferId"],
    write: true,
    sensitive: true,
    bodyParams: ["amount", "notes"],
    inputSchema: obj(
      {
        id: STR("The maker's production run id."),
        transferId: STR("The parcel (goods transfer) id."),
        amount: NUM("Rupees the courier charged JYT."),
        notes: STR("Optional note."),
      },
      ["id", "transferId", "amount"]
    ),
  },
  {
    name: "set_material_weaving",
    description:
      "Say how many days a fabric takes to weave (a range, counted from the day JYT orders it) and how many metres its maker has ready now. Producers see the days on their design's plan. Pass days: null or ready_quantity: null when it is not known: nothing is guessed. A field left out stays as it is.",
    method: "POST",
    path: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId/weaving",
    pathParams: ["id", "rawMaterialId"],
    write: true,
    sensitive: true,
    bodyParams: ["days", "ready_quantity"],
    inputSchema: obj(
      {
        id: STR("Inventory item id."),
        rawMaterialId: STR("Raw material id."),
        days: {
          type: ["object", "null"],
          properties: { min: { type: "number" }, max: { type: "number" } },
          required: ["min", "max"],
          description: "Shortest and longest number of days, e.g. { min: 20, max: 30 }. null = not known.",
        },
        ready_quantity: { type: ["number", "null"], description: "How much the maker has ready now, in the material's unit. null = none known." },
      },
      ["id", "rawMaterialId"]
    ),
    nextSteps: ["get_raw_material"],
  },
  // ── Inbox (#2377 S3): company email, read by the assistant and turned
  // into records. The first action: a shop's order confirmation becomes
  // inventory items + an inventory order.
  {
    name: "list_inbound_emails",
    description:
      "List emails that reached our company mailboxes (iCloud; every @jaalyantra.com address lands there and mail rules sort it into folders such as JYT_INBOUND_ORDERS). Newest first. Read. Filter by `folder`, `status` (received | action_pending | processed | ignored) or a `q` search over subject and sender. Rows carry no body: open one with get_inbound_email.",
    method: "GET",
    path: "/admin/inbound-emails",
    queryParams: ["limit", "offset", "q", "status", "folder"],
    inputSchema: obj({
      ...PAGINATION,
      status: STR("Optional: received | action_pending | processed | ignored."),
      folder: STR("Optional: the mailbox folder, e.g. 'JYT_INBOUND_ORDERS'."),
    }),
    nextSteps: ["get_inbound_email"],
  },
  {
    name: "get_inbound_email",
    description:
      "Read one inbound email: sender, subject, date, folder, status, `body_text` (the body as plain text, table rows kept as lines, cells joined with ' | ') and `inventory_order_ids` (the orders it ALREADY became). Read. " +
      "🔑 TURNING A SUPPLIER'S ORDER CONFIRMATION INTO AN INVENTORY ORDER: " +
      "(1) Read it here. If `inventory_order_ids` is not empty, STOP: it is done; say which order. " +
      "(2) Judge from the BODY, not the From address (shops send from no-reply and people forward): the supplier/shop name, their order number, the order date, each line (name, variant such as colour/size, quantity, unit price), pack sizes (a 'pack of 100' bought ×2 is 200 pieces; record the quantity in the unit the item is counted in and the price per that unit), the currency (₹ / Rs / INR is inr), shipping, tax and the total. Show the operator what you read and ask about anything unclear before writing. " +
      "(3) For each line find an existing inventory item with list_inventory_items (search the name); create only the missing ones with create_inventory_item. " +
      "(4) create_inventory_order with status 'Pending', the operator's receiving stock_location_id (ask; list_stock_locations), currency_code, per-unit prices, tax_amount, and metadata { source: 'inbound_email', inbound_email_id, supplier_name, supplier_order_number }. It posts NO stock: stock arrives when the parcel is counted with receive_inventory_order. " +
      "(5) link_inbound_email_inventory_order so the email shows as done.",
    method: "GET",
    path: "/admin/inbound-emails/:id",
    pathParams: ["id"],
    defaultQuery: { body: "text" },
    inputSchema: obj({ id: STR("Inbound email id.") }, ["id"]),
    nextSteps: ["list_inventory_items", "create_inventory_item", "create_inventory_order", "link_inbound_email_inventory_order"],
  },
  {
    name: "link_inbound_email_inventory_order",
    description:
      "Record that an inbound email became an inventory order: links the two and marks the email processed (it then shows as done in the Inbox, and get_inbound_email reports the order). Write; sensitive: requires confirm:true. Changes no stock, money or order. Linking the same pair again is a no-op.",
    method: "POST",
    path: "/admin/inbound-emails/:id/link-inventory-order",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["inventory_order_id"],
    inputSchema: obj(
      {
        id: STR("Inbound email id."),
        inventory_order_id: STR("The inventory order it became, e.g. 'inv_order_...'."),
      },
      ["id", "inventory_order_id"]
    ),
    nextSteps: ["get_inventory_order"],
  },
  {
    name: "ignore_inbound_email",
    description:
      "Mark an inbound email as ignored (nothing to do: a newsletter, a duplicate, spam). Write; sensitive: requires confirm:true. It stays readable in the Inbox under Ignored.",
    method: "POST",
    path: "/admin/inbound-emails/:id/ignore",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: [],
    inputSchema: obj({ id: STR("Inbound email id.") }, ["id"]),
  },
  {
    name: "list_inventory_orders",
    description:
      "List inventory orders (raw-material purchase orders / stock movements), paginated.",
    method: "GET",
    path: "/admin/inventory-orders",
    queryParams: ["limit", "offset", "q", "status"],
    inputSchema: obj({
      ...PAGINATION,
      status: STR("Optional status filter."),
    }),
  },
  {
    name: "create_inventory_order",
    description:
      "Create an inventory order (a raw-material purchase / stock movement) with its order lines. Each line carries a per-unit `price` and an optional per-unit `extra_cost` (a colour/dye job or other finishing a partner charges on top); `tax_amount` is an ORDER-LEVEL tax recorded as a charge and must NOT be folded into `total_price`. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/inventory-orders",
    write: true,
    sensitive: true,
    bodyParams: [
      "order_lines",
      "quantity",
      "total_price",
      "currency_code",
      "status",
      "expected_delivery_date",
      "order_date",
      "shipping_address",
      "stock_location_id",
      "from_stock_location_id",
      "to_stock_location_id",
      "is_sample",
      "tax_amount",
      "payment_terms",
      "advance_percent",
      "metadata",
    ],
    inputSchema: obj(
      {
        order_lines: {
          type: "array",
          description:
            "The order lines. Each names an existing inventory item (inventory_item_id) OR an untracked product variant (variant_id), with quantity, per-unit price, and optional per-unit extra_cost (colour job).",
          items: {
            type: "object",
            properties: {
              inventory_item_id: STR(
                "Existing inventory item id. Exactly one of inventory_item_id or variant_id."
              ),
              variant_id: STR(
                "Untracked product variant id (the order write establishes its inventory item). Exactly one of inventory_item_id or variant_id."
              ),
              quantity: { type: "number", description: "Quantity to order." },
              price: { type: "number", description: "Per-unit price." },
              extra_cost: {
                type: "number",
                description:
                  "Per-unit extra charge on top of price (colour/dye job, finishing). Defaults to 0.",
              },
              batch_number: {
                type: "integer",
                description: "Optional batch tag for separate-batch lines.",
              },
            },
            required: ["quantity", "price"],
            additionalProperties: false,
          },
        },
        quantity: {
          type: "number",
          description: "Total quantity — the sum of line quantities.",
        },
        total_price: {
          type: "number",
          description:
            "Total goods price: Σ (price + extra_cost) × quantity. Do NOT include tax here.",
        },
        currency_code: STR("ISO currency code, e.g. 'inr'. Defaults to inr."),
        status: STR(
          "Order status: Pending, Processing, Ready for Delivery, Shipped, Delivered, Cancelled. Typically 'Pending'."
        ),
        expected_delivery_date: STR("ISO date the order is expected to arrive."),
        order_date: STR("ISO date of the order."),
        shipping_address: {
          type: "object",
          description: "Shipping address object. Usually {} when unknown.",
        },
        stock_location_id: STR("Destination ('to') stock location id (required)."),
        from_stock_location_id: STR("Optional source ('from') stock location id."),
        to_stock_location_id: STR(
          "Alias for the destination ('to') stock location — omit if stock_location_id is given."
        ),
        is_sample: BOOL(
          "Whether this is a sample/swatch order (defaults false). 🔑 A sample is the ONE kind that may be created with NO `order_lines` and quantity 0 — it is ordered precisely because nobody knows yet what will arrive. Fill the lines in afterwards with update_inventory_order_lines, which stays available at any status except Cancelled and posts no stock."
        ),
        metadata: { type: "object", description: "Free-form metadata." },
        tax_amount: {
          type: "number",
          description:
            "Order-level tax, recorded as a charge of type 'tax'. Raises the payable ceiling; never folded into total_price.",
        },
        ...PAYMENT_TERMS_PARAMS,
      },
      [
        "order_lines",
        "quantity",
        "total_price",
        "status",
        "expected_delivery_date",
        "order_date",
        "shipping_address",
        "stock_location_id",
      ]
    ),
    nextSteps: ["list_inventory_orders"],
  },
  {
    name: "set_inventory_order_ship_from",
    description:
      "Set or correct WHERE an inventory order ships from — its `from` stock location, usually the supplier's warehouse. Sensitive: requires confirm:true. " +
      "The shipment and carrier-rate flows refuse to guess an origin, so an order with no `from` cannot book a pickup. Repoints the order's from-link; no stock moves. " +
      "Read the id from list_stock_locations, or create_partner_warehouse if the supplier has none. Must differ from the order's destination.",
    method: "PUT",
    path: "/admin/inventory-orders/:id",
    pathParams: ["id"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    sensitive: true,
    bodyParams: ["from_stock_location_id"],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        from_stock_location_id: STR("Stock location id ('sloc_...') the goods ship FROM."),
      },
      ["id", "from_stock_location_id"]
    ),
    nextSteps: ["get_inventory_order"],
  },
  {
    name: "set_inventory_order_payment_terms",
    description:
      "Set WHEN a supplier is paid for an inventory order (#2315): `on_receipt` (the default — nothing is billable until goods are received) or `advance` with `advance_percent` 1–100 (that share of the payable ceiling may be billed before delivery, through the normal payout flow). Sensitive: requires confirm:true. " +
      "🔑 The advance is an early PAYOUT (create_payment_submission), not a standalone payment: once billed it counts in the order's claimed total, so when the goods arrive only the remainder is offered — nothing is netted by hand. " +
      "⚠️ Terms change what may be billed from now on; a payout already raised is not re-checked. Read list_payable_inventory_orders afterwards to see the offer.",
    method: "PUT",
    path: "/admin/inventory-orders/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["payment_terms", "advance_percent"],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        ...PAYMENT_TERMS_PARAMS,
      },
      ["id", "payment_terms"]
    ),
    nextSteps: ["list_payable_inventory_orders", "create_payment_submission"],
  },

  // ===== Money =============================================================
  {
    name: "list_payments",
    description:
      "List payments / payout records (paginated). Read-only view of money movement; settling is a later, dangerous tier.",
    method: "GET",
    path: "/admin/payments",
    queryParams: ["limit", "offset", "q"],
    inputSchema: obj({ ...PAGINATION }),
  },

  /**
   * The partner money surface (#1710/#1712).
   *
   * These five rows are one question asked five ways — "what does this partner
   * still have coming, and what has already moved" — and each wraps a route
   * whose answer is NOT reproducible by reading a table. `list_payments` above
   * shows rows; none of these do. They show the FOLD, which is where the
   * double-pay traps live.
   */
  {
    name: "get_partner_ledger",
    description:
      "The whole money record for one partner: every payout (billed / paid / outstanding) plus every payment recorded against them, from all THREE homes a payment can live in (the partner link, the inventory-order link, and the payment method's `paid_to`). Read this BEFORE answering 'has this partner been paid' — the payout list alone said `recorded: 0` for a partner holding INR 121,777. 🔑 The figures are nested under `.totals`, not at the top level: a read of `.billed` returns undefined, which is a confident nothing. `recorded_against_open` is money already sitting against a source an UNPAID payout bills — reported BESIDE `outstanding`, never subtracted from it; whether it discharges the payout is a human decision, recorded with link_payment_to_payout. `unallocated` (in `.totals`, with `unallocated_payments`) is money linked to payouts that none of them took — a split that left some of a payment over (#2523); point it at a bill with link_payment_to_payout + `amount`.",
    method: "GET",
    path: "/admin/payments/partners/:id/ledger",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
    nextSteps: [
      "list_payable_runs",
      "list_payable_inventory_orders",
      "get_partner_credits",
      "link_payment_to_payout",
    ],
  },
  {
    name: "get_partner_designs_and_runs",
    description:
      "One partner's designs and production runs GROUPED BY DESIGN, with quantities: per design the runs (newest first) with state, quantity, made, price and size/colour split, plus totals (runs, ordered, made, open runs / open pieces, finished-but-not-completed, runs with no price). Read. 🔑 Use this for 'what is X making / has made for us' instead of paging list_partner_production_runs and list_designs (both too large for one partner). Run `state`: not_sent | sent | in_progress | finished_not_completed | completed | cancelled — cancelled runs are listed but count toward no total. Designs linked to the partner with no run appear with runs: 0.",
    method: "GET",
    path: "/admin/partners/:id/designs-and-runs",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
    nextSteps: ["get_production_run", "get_design", "get_partner_payment_summary"],
  },
  {
    name: "get_partner_payment_summary",
    description:
      "Paid / unpaid PER ORDER for one partner: every inventory order (value, billed, paid, credited, left on bills, unbilled, owed now, state) and every work line (design / task / run payout lines), with totals. Read. 🔑 Use this to answer 'what do we owe X' — `totals.owed_now` = left on bills + received goods NO payout bills yet. The ledger's `outstanding` covers only the first part, so a received order with no payout reads as owed here and as nothing there. Goods not counted in yet are `awaiting_receipt`, NOT owed. Inside one payout, money fills its orders oldest first. `recorded_against_order` is money tied to an order with no payout — shown, never subtracted. `state` is one of paid | part_paid | unpaid | unbilled | awaiting_receipt | nothing_owed.",
    method: "GET",
    path: "/admin/payments/partners/:id/summary",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
    nextSteps: [
      "create_payment_submission",
      "record_partner_payment",
      "get_partner_ledger",
    ],
  },
  {
    name: "record_partner_payment",
    description:
      "Record money ALREADY PAID to a partner outside the system (bank transfer, cash, wallet) and, in the same call, say which bills (payouts) it pays and how much of it each takes. Sensitive: requires confirm:true. Moves no money and sends no message. 🔑 Always pass `partnerIds: [the partner]` — it puts the payment on their ledger and makes the route REFUSE a payout that belongs to someone else. Set `payment.paid_to_id` to the partner payment-method id the money went to (list_partner_payment_methods) and put the bank reference in `payment.metadata.reference`. `allocations` = [{payment_submission_id, amount}], oldest bill first; shares may not add up to more than the payment or exceed a payout, and whatever is left shows as `unallocated` on the ledger. A bill must exist first — for received goods with no payout, create_payment_submission (status Draft) before this. 🔴 Never follow this with settling / approving the payout: settling records the money AGAIN and WhatsApps the partner. Read get_partner_payment_summary first to see what is owed per order.",
    method: "POST",
    path: "/admin/payments/link",
    bodyParams: ["payment", "partnerIds", "allocations", "paymentSubmissionIds", "inventoryOrderIds"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        payment: obj(
          {
            amount: NUM("Amount paid, in the partner's currency (e.g. 25000)."),
            payment_type: {
              type: "string",
              enum: ["Bank", "Cash", "Digital_Wallet"],
              description: "How the money moved.",
            },
            payment_date: STR("When it was paid, ISO date e.g. '2026-01-31'."),
            status: {
              type: "string",
              enum: ["Completed", "Pending", "Processing", "Failed", "Cancelled"],
              description:
                "Completed for money that has left the account — ONLY a Completed payment settles a bill. Pass Completed.",
            },
            paid_to_id: STR("The partner payment-method id the money went to (list_partner_payment_methods)."),
            metadata: {
              type: "object",
              description: "Free-form facts about the payment, e.g. { reference: 'UTR123456', note: '...' }. Put the bank UTR / reference here.",
            },
          },
          ["amount", "payment_type", "payment_date"]
        ),
        partnerIds: {
          type: "array",
          items: { type: "string" },
          description: "The partner this payment is to — pass exactly one. It puts the payment on the partner ledger and guards against paying another partner's bill.",
        },
        allocations: {
          type: "array",
          description: "Which payouts this payment pays and how much each takes. Each payout named here is also linked.",
          items: obj(
            {
              payment_submission_id: STR("Payout (payment submission) id."),
              amount: NUM("This payout's share of the payment."),
            },
            ["payment_submission_id", "amount"]
          ),
        },
        paymentSubmissionIds: {
          type: "array",
          items: { type: "string" },
          description: "Payouts to link WITHOUT naming a share — the ledger then splits the payment oldest payout first. Prefer `allocations`.",
        },
        inventoryOrderIds: {
          type: "array",
          items: { type: "string" },
          description: "Inventory orders the payment is ABOUT (an advisory tag; it pays no bill). Use only for money with no payout yet — it shows as `recorded_against_order`.",
        },
      },
      ["payment", "partnerIds"]
    ),
    sideEffects:
      "Creates one internal payment, links it to the partner, and links it to each named payout with its share — moving `paid` / `outstanding` on the partner ledger. Changes no payout status, sends no WhatsApp/email, moves no money. A wrong entry is undone by setting the payment Cancelled (POST /admin/payments/:id), never by deleting it.",
    nextSteps: ["get_partner_payment_summary", "get_partner_ledger"],
  },
  {
    name: "list_partners_owed",
    description:
      "Who to pay: one row per partner we owe money to, MOST OWED FIRST — the question to ask before list_payable_runs, which needs a partner already chosen. `total_owed` = `unbilled_work` (completed runs no payout claims, priced exactly as create_payment_submission would bill them untouched) + `unbilled_goods` (inventory-order receipts/advances not yet claimed) + `billed_unpaid` (the ledger's `outstanding`: payouts raised and not yet settled). `oldest_unpaid_at` is how long the oldest of those has waited. " +
      "⚠️ NOT in `total_owed`, reported beside it: `check_first_*` (runs whose billing history cannot be verified — an older payout for the design never named its runs; billing them is how garments get paid for twice) and `needs_price_count` (work with no agreed figure, including order-backed runs). `goods_possibly_prepaid_count` / `goods_possibly_prepaid_amount`: orders where money already recorded meets the offer — kept OUT of `total_owed` (match the payment to a bill to clear them). Amounts under ₹1 are rounding and never count. `failed` lists partners whose numbers could not be read — never read a missing partner as owed nothing. " +
      "Slow-ish: it reads every partner's payout screens. Pass include_settled=true to also list partners owed nothing. Partners marked `metadata.is_test` are left out unless include_test=true.",
    method: "GET",
    path: "/admin/payment-submissions/partners-owed",
    queryParams: ["include_settled", "include_test"],
    inputSchema: obj({
      include_settled: STR("'true' to also return partners owed nothing. Default: only partners with money owed or work to check."),
      include_test: STR("'true' to also return partners marked as test accounts (`metadata.is_test`). Default: left out."),
    }),
    nextSteps: [
      "list_payable_runs",
      "list_payable_inventory_orders",
      "get_partner_ledger",
      "create_payment_submission",
    ],
  },
  {
    name: "list_payable_runs",
    description:
      "The completed production runs this partner can still be billed for — WORK, as opposed to goods. One row per run, carrying its billing status (`clear` / `partly_billed` / `billed` / `unknown`), produced vs ordered quantity, the agreed rate and how much of the run a prior payout already claimed. ⚠️ `unknown` means the run's billing history could not be verified, NOT that it is unbilled: billing it is how the same garments get paid for twice.",
    method: "GET",
    path: "/admin/payment-submissions/payable-runs",
    queryParams: ["partner_id"],
    inputSchema: obj(
      {
        partner_id: STR(
          "Partner id. REQUIRED — this endpoint answers 'what can I pay THIS partner for', and the route refuses without it rather than returning every completed run on the platform."
        ),
      },
      ["partner_id"]
    ),
    nextSteps: [
      "list_payable_inventory_orders",
      "create_payment_submission",
      "get_partner_ledger",
    ],
  },
  {
    name: "update_inventory_order_lines",
    description:
      "Change an existing inventory order's lines — quantity, per-unit price, per-unit extra_cost (the colour/dye job), batch tag — add new lines, or remove one. Sensitive: requires confirm:true. ALWAYS dry_run first. " +
      "🔑 The `order_lines` array is the DESIRED FINAL STATE of the lines you send: keep an existing line by sending its `id`, add one by omitting `id`, and remove one with `{ id, remove: true }`. ⚠️ EVERY line you keep or add must ALSO carry its `inventory_item_id` (or `variant_id`) — the validator rejects the whole request without it, `id` alone is not enough. Read the ids off get_order/list_inventory_orders and send them back. Do NOT respond to that 400 by dropping the `id`: that stops being an edit and becomes a delete-and-recreate of the line. " +
      "⚠️ `data.quantity` and `data.total_price` are NOT recomputed for you — send the new totals, where total_price is Σ (price + extra_cost) × quantity across the lines you are left with. " +
      "🔑 SAMPLE/SWATCH orders (`is_sample: true`) are the exception to two rules: they may have started with NO lines at all, and they stay editable at any status except Cancelled — that is the point, since the box has to arrive before anyone can say what is in it. Filling a sample's lines posts NO stock. " +
      "🔑 For a swatch of cloth we have never stocked, a new line may carry `new_material: { name, color?, composition? }` INSTEAD of inventory_item_id/variant_id — the write creates the inventory item and its raw-material record as the line is written. Send it only when the line names neither an item nor a variant; sending both would duplicate the item you picked. " +
      "Use get_order/list_inventory_orders first to read the current line ids.",
    method: "PUT",
    path: "/admin/inventory-orders/:id/order-lines",
    pathParams: ["id"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    sensitive: true,
    bodyParams: ["data", "order_lines"],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        data: {
          type: "object",
          description:
            "Order-level totals AFTER the change: { quantity, total_price }. Not derived from the lines — a stale total here is what makes an order disagree with its own lines.",
          properties: {
            quantity: { type: "number", description: "Sum of the resulting line quantities." },
            total_price: {
              type: "number",
              description: "Σ (price + extra_cost) × quantity. Excludes tax.",
            },
          },
        },
        order_lines: {
          type: "array",
          description:
            "The resulting lines. Existing line -> include its `id`; new line -> omit `id` and name inventory_item_id OR variant_id; removal -> { id, remove: true }.",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Existing order-line id. Omit for a new line." },
              inventory_item_id: {
                type: "string",
                description: "Existing inventory item id (new lines).",
              },
              variant_id: {
                type: "string",
                description:
                  "Untracked product variant id (new lines) — the write establishes its inventory item.",
              },
              quantity: { type: "number", description: "Line quantity." },
              price: { type: "number", description: "Per-unit price." },
              extra_cost: {
                type: "number",
                description: "Per-unit extra charge on top of price (colour/dye job, finishing).",
              },
              batch_number: { type: "number", description: "Optional batch tag." },
              new_material: {
                type: "object",
                description:
                  "Create the inventory item as the line is written — for a swatch of cloth with no catalogue entry yet. Use INSTEAD of inventory_item_id/variant_id, never alongside one.",
                properties: {
                  name: { type: "string", description: "Material name, e.g. 'Tangaliya Weave'." },
                  color: { type: "string", description: "Colour; folded into the item title so gradings stay distinguishable." },
                  composition: { type: "string", description: "Fibre composition, if known." },
                  unit_of_measure: { type: "string", description: "e.g. 'meter'." },
                },
                required: ["name"],
              },
              remove: {
                type: "boolean",
                description: "Soft-delete this existing line and dismiss its links. Needs `id`.",
              },
            },
          },
        },
      },
      ["id", "order_lines"]
    ),
  },
  {
    name: "assign_inventory_order_partner",
    description:
      "Record WHICH partner supplied an inventory order, and nothing else — the link that makes it appear in their portal and their payables. Sensitive: requires confirm:true. " +
      "🔴 This COMMISSIONS NOTHING. No message, no event, no workflow, no status change: the partner is not told the order exists. It is for backfilling work that is already done or already agreed offline. " +
      "🔑 To actually give a partner NEW work, use `send_inventory_order_to_partner` — that one writes the same link AND messages them AND starts the await-start/await-completion workflow. Reaching for this tool when you meant that one leaves an order that looks assigned in every view and that the partner has never heard of. " +
      "An order with neither is unassigned outright: the goods are recorded, nobody is billed, and list_payable_inventory_orders will not show it.",
    method: "POST",
    path: "/admin/inventory-orders/:id/assign-partner",
    pathParams: ["id"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    sensitive: true,
    bodyParams: ["partner_id"],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        partner_id: STR("Partner supplying the goods, e.g. '01K77...'. Both ends are validated."),
      },
      ["id", "partner_id"]
    ),
    sideEffects:
      "Writes the partner link only. The partner receives no notification and no workflow is started.",
    nextSteps: ["list_payable_inventory_orders"],
  },
  {
    name: "send_inventory_order_to_partner",
    description:
      "Commission an inventory order to a partner: writes the partner link, MESSAGES the partner, and starts the await-start / await-completion workflow that tracks their progress. Sensitive: requires confirm:true. " +
      "🔴 This one reaches a REAL PERSON outside the platform — a partner is notified that they owe us these goods. It is not undoable by deleting a row. " +
      "🔑 Only valid from status `Pending`; the workflow refuses anything else. It is the tool that moves an order into production. " +
      "Use `assign_inventory_order_partner` instead when recording work already done or agreed offline — that one writes the same link and tells nobody. " +
      "⚠️ Confirm the LINES are final first (update_inventory_order_lines): the partner is messaged about the order as it stands, and a later edit does not re-notify them.",
    method: "POST",
    path: "/admin/inventory-orders/:id/send-to-partner",
    pathParams: ["id"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    sensitive: true,
    // Deliberately NOT `tier: "write"`. The roster is limited to tools with no
    // money, no carrier and no third-party message; this one messages a
    // partner, so a write-scoped credential must not reach it.
    bodyParams: ["partnerId", "notes"],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'. Must be in Pending status."),
        partnerId: STR(
          "Partner to commission, e.g. '01K77...'. NOTE the camelCase — this route takes `partnerId`, while assign_inventory_order_partner takes `partner_id`."
        ),
        notes: STR("Optional instructions included in the message to the partner."),
      },
      ["id", "partnerId"]
    ),
    sideEffects:
      "Notifies the partner and parks a workflow awaiting their start and completion. The notification cannot be recalled.",
    nextSteps: ["list_inventory_orders", "list_payable_inventory_orders"],
  },
  {
    name: "mark_inventory_order_ready_for_delivery",
    description:
      "Mark an inventory order 'Ready for Delivery' — goods packed, before any shipment or AWB exists. Sensitive: requires confirm:true. " +
      "🔑 Allowed ONLY from status `Partial`: completion must be recorded first. From `Processing` it is refused, because that means started with nothing yet fulfilled, and marking it ready would claim goods are packed before any were produced. A fully completed order goes straight to `Shipped` on its own and never passes through here.",
    method: "POST",
    path: "/admin/inventory-orders/:id/ready-for-delivery",
    pathParams: ["id"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    sensitive: true,
    inputSchema: obj(
      { id: STR("Inventory order id, e.g. 'inv_order_...'. Must be in Partial status.") },
      ["id"]
    ),
  },
  {
    name: "receive_inventory_order",
    description:
      "Record that an inventory order's goods ACTUALLY TURNED UP, and put them on the books at the order's destination. Sensitive: requires confirm:true. " +
      "🔑 `Delivered` is a CARRIER event, not a receipt. It comes from the Shiprocket webhook and proves a parcel reached a door; it moves NO stock and means nobody counted what was inside. Until this tool is called, the level reads 0 however OTP-verified the scan was. " +
      "🔴 The goods land at the ORDER's destination, which on a consignment order is a PARTNER's location — that is deliberate: material we procured, stocked where the partner will cut it (#2111). " +
      "Omit `lines` to receive everything still outstanding, which is the ordinary case. Calling it twice is safe: receipts are cumulative against the order's fulfillment record, so a fully-received order receives nothing rather than posting the stock twice. Read the levels back with list_inventory_levels. " +
      "🔑 SPLIT a delivery by listing the SAME `order_line_id` twice with different `stock_location_id`s — the partner keeps what they will cut and the balance goes to our own warehouse. Both halves arrived; this is not a short delivery. The portions are summed per line, so a split cannot receive the same goods twice.",
    method: "POST",
    path: "/admin/inventory-orders/:id/receive",
    pathParams: ["id"],
    // Without this the dispatcher sends an EMPTY body, which the route reads
    // as "receive everything outstanding"; a partial count became a full one.
    bodyParams: ["lines", "stock_location_id", "notes"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR(
          "Inventory order id, e.g. 'inv_order_...'. Receivable from Processing, Ready for Delivery, Shipped, Partial or Delivered — NOT from Pending (nothing has left the supplier) or Cancelled."
        ),
        lines: {
          type: "array" as const,
          description:
            "What actually arrived, line by line. OMIT to receive everything still outstanding — do that unless a short delivery or a split has to be recorded. A quantity above what is outstanding is REFUSED, not clamped. List a line MORE THAN ONCE with different `stock_location_id`s to split it across destinations.",
          items: {
            type: "object" as const,
            properties: {
              order_line_id: {
                type: "string",
                description: "Order line id, from get_inventory_order.",
              },
              quantity: {
                type: "number",
                description:
                  "Quantity received on this line. 0 means this line brought nothing and is skipped.",
              },
              stock_location_id: {
                type: "string",
                description:
                  "Where THIS portion lands. Omit and it follows the order's destination (a partner's location on a consignment order). Name it to send part of the delivery elsewhere — typically our own warehouse for the balance the partner will not cut. Get ids from list_stock_locations.",
              },
            },
            required: ["order_line_id", "quantity"],
            additionalProperties: false,
          },
        },
        stock_location_id: STR(
          "Override the destination for the WHOLE receipt. Rarely correct — goods go where the order says they go, and a per-portion `lines[].stock_location_id` beats this. Use only when the order names no destination at all."
        ),
        notes: STR("Free-text note recorded against the receipt."),
      },
      ["id"]
    ),
    nextSteps: [
      "list_inventory_levels",
      "get_inventory_order",
      "list_inventory_order_activities",
    ],
  },
  {
    // #2732 S1c — our quality check on a producer partner's purchase.
    name: "record_quality_check",
    description:
      "Record OUR quality check on goods a PRODUCER partner bought from a supplier (orders with a buyer partner). Sensitive: requires confirm:true. " +
      "🔴 This is what lets the supplier be paid: a producer's purchase is billable ONLY after the goods are received AND the latest check is passed (or failed with a partial credit, which lowers what the supplier may bill by the credit). " +
      "result=passed: no outcome, no credit. result=failed needs outcome: 'replace' (goods go back to the weaver; the supplier bills nothing) or 'partial_credit' with credit_amount (above 0 and below the order total). A failed check needs notes saying what failed. " +
      "A decision is never edited: a second check is a new row and the latest counts. Refused on our own orders (no buyer partner) and on cancelled orders.",
    method: "POST",
    path: "/admin/inventory-orders/:id/quality-checks",
    pathParams: ["id"],
    bodyParams: ["result", "outcome", "credit_amount", "notes", "photos"],
    previewPath: "/admin/inventory-orders/:id/quality-checks",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...' — a producer's purchase."),
        result: { type: "string", enum: ["passed", "failed"], description: "Our verdict on the goods." },
        outcome: {
          type: "string",
          enum: ["replace", "partial_credit"],
          description: "Only with result=failed. replace = goods go back to the weaver; partial_credit = goods kept, supplier paid less.",
        },
        credit_amount: NUM("Only with outcome=partial_credit: the amount the supplier is NOT paid, in the order currency."),
        notes: STR("What we found. Required when failing; the producer and supplier read it."),
        photos: {
          type: "array" as const,
          items: { type: "string" },
          description: "Photo urls from the inspection (upload first).",
        },
      },
      ["id", "result"]
    ),
    nextSteps: ["get_inventory_order", "list_inventory_order_activities", "list_payable_inventory_orders"],
  },
  {
    // #2732 S1c-b — re-buy a failed producer purchase from another supplier.
    name: "replace_producer_purchase",
    description:
      "Re-buy a PRODUCER partner's purchase that failed our quality check (latest check: failed, outcome replace) from ANOTHER supplier, paid from the SAME bill with the money the producer already paid — no new payment. Sensitive: requires confirm:true. " +
      "🔴 The replacement is SENT to the new supplier at once (a message that cannot be recalled). At most 2 replacements per purchase; a 3rd failure books the money back to the producer automatically. " +
      "The supplier must differ from every earlier supplier of this purchase, must stock each material (inventory_item_id at their warehouse — search their sales channel), and the replacement may not cost more than the purchase it replaces; if it is cheaper the difference is credited back to the producer. " +
      "If no supplier can do it, use return_producer_purchase_money instead.",
    method: "POST",
    path: "/admin/inventory-orders/:id/replacements",
    pathParams: ["id"],
    bodyParams: ["supplier_partner_id", "order_lines", "expected_delivery_date", "notes"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The FAILED purchase's inventory order id (inv_order_...)."),
        supplier_partner_id: STR("The new supplier partner id."),
        order_lines: {
          type: "array" as const,
          items: obj(
            {
              inventory_item_id: STR("A material the new supplier stocks."),
              quantity: NUM("Quantity."),
              price: NUM("Agreed per-unit price, INR."),
            },
            ["inventory_item_id", "quantity", "price"]
          ),
          description: "What to buy from the new supplier.",
        },
        expected_delivery_date: STR("ISO date, optional."),
        notes: STR("Note for the supplier, optional."),
      },
      ["id", "supplier_partner_id", "order_lines"]
    ),
    nextSteps: ["get_inventory_order", "get_purchase_bill", "record_quality_check"],
  },
  {
    name: "return_producer_purchase_money",
    description:
      "Stop replacing a producer's purchase that failed our quality check (outcome replace): its whole value comes off the producer's bill as a credit, so what they paid for it becomes due back to them. Sensitive: requires confirm:true. " +
      "Moves NO money — send it back yourself (PayU refund / bank / UPI), then record it with record_purchase_bill_refund. Refused once a replacement exists or the money was already returned.",
    method: "POST",
    path: "/admin/inventory-orders/:id/return-to-producer",
    pathParams: ["id"],
    bodyParams: ["notes"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The failed purchase's inventory order id."),
        notes: STR("Why it is not being replaced — the producer reads it."),
      },
      ["id", "notes"]
    ),
    nextSteps: ["get_purchase_bill", "record_purchase_bill_refund"],
  },
  {
    name: "get_purchase_bill",
    description:
      "Read a producer partner's purchase bill (pbill_...): total, paid, credits from quality checks, refunds, owed_total, due_now (what the producer still owes) and refund_due (what we owe back), with its purchases and adjustments. Read.",
    method: "GET",
    path: "/admin/purchase-bills/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Bill id, pbill_... (on a purchase as bill.id).") }, ["id"]),
    nextSteps: ["record_purchase_bill_refund", "get_inventory_order"],
  },
  {
    name: "record_purchase_bill_refund",
    description:
      "RECORD money already sent back to a producer on their purchase bill. Sensitive: requires confirm:true. Sends nothing — do the PayU refund / bank transfer / UPI first, then record it here with its reference. " +
      "Refused above the bill's refund_due (read it with get_purchase_bill).",
    method: "POST",
    path: "/admin/purchase-bills/:id/refunds",
    pathParams: ["id"],
    bodyParams: ["amount", "method", "reference", "notes"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Bill id, pbill_...."),
        amount: NUM("Amount sent back, INR."),
        method: { type: "string", enum: ["payu_refund", "bank_transfer", "upi", "other"], description: "How it was sent." },
        reference: STR("PayU refund id, bank UTR or UPI ref."),
        notes: STR("Optional note."),
      },
      ["id", "amount", "method"]
    ),
    nextSteps: ["get_purchase_bill"],
  },
  {
    name: "list_estimate_jobs",
    description:
      "List makers' estimate jobs (#2753): a producer accepted a maker's firm estimate and pays JYT on a purchase bill; the maker makes it; the producer checks the work. " +
      "Each row: state (awaiting_payment · with_maker · with_jyt_inspection = the producer paid for our inspection and we owe the report · awaiting_check · fault_asked · fault_with_jyt · rework · checked · cancelled), the bill (paid, due_now, balance_on_hold, refund_due, open PayU link), every check decision, reworks used of 2, what the maker is owed, and payout_hold (why the maker's payout cannot be approved yet). " +
      "A SAMPLE that failed asks the maker whether it is their mistake: `fault.waiting_for` is maker, not_told (our email did not reach them: contact them, their two days have not started) or jyt (they disagreed or did not answer: decide with decide_sample_fault). Read.",
    method: "GET",
    path: "/admin/estimate-jobs",
    queryParams: ["state", "buyer_partner_id", "maker_partner_id", "limit"],
    inputSchema: obj({
      state: {
        type: "string",
        enum: ["awaiting_payment", "with_maker", "with_jyt_inspection", "awaiting_check", "fault_asked", "fault_with_jyt", "rework", "checked", "cancelled"],
        description: "Only jobs in this state.",
      },
      buyer_partner_id: STR("Only this producer's jobs."),
      maker_partner_id: STR("Only this maker's jobs."),
      limit: NUM("Max rows (default 50)."),
    }),
    nextSteps: ["get_estimate_job", "record_estimate_job_quality_check", "decide_sample_fault", "cancel_purchase_bill_link"],
  },
  {
    name: "list_partner_estimate_requests",
    description:
      "A producer partner's requests to makers on ONE of their own designs, as they see them: what was asked, for a sample or the full order, each maker's price(s), what was accepted, the bill and job, and whether a sample can be decided on. Read.",
    method: "GET",
    path: "/admin/partners/:id/designs/:designId/estimate-requests",
    pathParams: ["id", "designId"],
    inputSchema: obj({ id: STR("The producer partner."), designId: STR("Their design.") }, ["id", "designId"]),
    nextSteps: ["send_partner_estimate_request", "list_estimate_jobs"],
  },
  {
    name: "send_partner_estimate_request",
    description:
      "Ask makers for a price FOR a producer partner, on the producer's own design. Sensitive: requires confirm:true, because every maker named is messaged at once (bell, WhatsApp, email) and it cannot be recalled. The producer's own rules apply (their plan, 1 to 5 makers who take outside work). The producer is told, and the prices show on their design; they accept and pay, never staff. purpose 'sample' + full_quantity asks for both a sample's price and the full order's. When the producer has not chosen the fabric yet, list the design's fabrics in facets.materials with pick_one_fabric true: they pick one before they accept.",
    method: "POST",
    path: "/admin/partners/:id/designs/:designId/estimate-requests",
    pathParams: ["id", "designId"],
    bodyParams: ["maker_ids", "facets", "note", "reference_media_ids", "after_request_id", "purpose", "full_quantity", "pick_one_fabric", "fabric_mode", "jyt_inspection"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The producer partner."),
        designId: STR("Their design."),
        maker_ids: { type: "array", items: { type: "string" }, description: "1 to 5 maker partner ids." },
        facets: {
          type: "object",
          description: "What is asked.",
          properties: {
            technique: STR("Technique slug (list_capability_techniques)."),
            quantity: INT("Pieces. For a sample: the sample's pieces."),
            material: STR("The material in words."),
            size: STR("Size or sizes."),
            style_text: STR("The look, in words."),
            complexity: { type: "string", enum: ["simple", "moderate", "complex"], description: "How intricate." },
            finishes: { type: "array", items: { type: "string" }, description: "Finishes." },
            materials: {
              type: "array",
              description: "What it is made from. Makers see the name and the metres only, never where it comes from.",
              items: {
                type: "object",
                properties: {
                  name: STR("The material's name, e.g. 'Cotton slub linen'."),
                  metres_per_piece: { type: "number", description: "Metres one piece needs." },
                  pieces: INT("Only with fabric_mode 'each': how many of the sample's pieces are made in this fabric. They add up to `quantity`."),
                  source: { type: "string", enum: ["jyt", "partner", "own", "maker"], description: "jyt = JYT's fabric; partner = bought from another partner; own = the producer sends their own; maker = the maker supplies it." },
                  inventory_item_id: STR("The stock item, when it is already added to this design."),
                },
                required: ["name", "source"],
                additionalProperties: false,
              },
            },
            ...REQUEST_DETAILS,
          },
          required: ["technique", "quantity"],
        },
        note: STR("A note to the makers."),
        reference_media_ids: { type: "array", items: { type: "string" }, description: "The design's own photo ids." },
        after_request_id: STR("For a later stage: the request it comes after."),
        purpose: { type: "string", enum: ["production", "sample"], description: "Default production." },
        full_quantity: INT("Sample only, and then required: pieces in the full order."),
        pick_one_fabric: { type: "boolean", description: "Sample only: `facets.materials` are a CHOICE, not all used. The producer picks exactly one before accepting a price; makers read that it is a choice. Every fabric needs its inventory_item_id." },
        jyt_inspection: { type: "boolean", description: "ONLY when the producer said they want JYT's paid inspection of the pieces: it costs them money. Staff cannot switch it afterwards; the producer can until they accept." },
        fabric_mode: {
          type: "string",
          enum: ["all", "pick_one", "each"],
          description:
            "Sample only. all (default): every material goes into the piece. pick_one: the same as pick_one_fabric. each: one sample in EACH fabric (2 to 6), `pieces` of each, one maker price a piece, the pattern once, one size. JYT fabric is billed at its smallest length per fabric (often 3 m) even when a piece needs less. The full order's fabric is chosen when the sample is approved.",
        },
      },
      ["id", "designId", "maker_ids", "facets"]
    ),
    nextSteps: ["list_partner_estimate_requests"],
  },
  {
    name: "get_estimate_job",
    description:
      "Read one maker's estimate job (pbjob_...): state, bill, check history, reworks used, maker owed and payout_hold. Read.",
    method: "GET",
    path: "/admin/estimate-jobs/:jobId",
    pathParams: ["jobId"],
    inputSchema: obj({ jobId: STR("Job id, pbjob_....") }, ["jobId"]),
    nextSteps: ["record_estimate_job_quality_check", "get_purchase_bill"],
  },
  {
    name: "record_estimate_job_quality_check",
    description:
      "Decide the OPEN quality check on a maker's estimate job (only once the maker finished and no rework is running). Sensitive: requires confirm:true. " +
      "result passed — on the producer's behalf: the balance becomes payable. " +
      "result failed — the RULE decides: the maker reworks the same pieces (up to 2 reworks, they get a task + WhatsApp), and the third failure credits the job's money back to the producer and rejects the maker's payout (then send the refund and record it with record_purchase_bill_refund). notes are required — the maker reads them. " +
      "result failed + outcome partial_credit + credit_amount — JYT only: the work is kept, the credit comes off the producer's bill AND the maker's payout. Moves no money.",
    method: "POST",
    path: "/admin/estimate-jobs/:jobId/quality-check",
    pathParams: ["jobId"],
    bodyParams: ["result", "outcome", "credit_amount", "notes", "photos", "failed_fabric_ids", "failed_remedy"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        jobId: STR("Job id, pbjob_...."),
        result: { type: "string", enum: ["passed", "failed"], description: "The verdict on the maker's work." },
        outcome: { type: "string", enum: ["partial_credit"], description: "Only for a partial credit; omit for the rework / money-back rule." },
        credit_amount: NUM("INR off the bill and the maker's payout (partial_credit only)."),
        notes: STR("What is wrong (required when failed) — the maker and producer read it."),
        photos: { type: "array", items: { type: "string" }, description: "Photo URLs, optional." },
        failed_fabric_ids: {
          type: "array",
          items: { type: "string" },
          description: "Required to fail a sample made in several fabrics (the job's `fabrics`): the inventory_item_ids whose pieces are not right. The others count as good.",
        },
        failed_remedy: { type: "string", enum: ["redo", "credit"], description: "For those pieces: made again (default), or their price comes back." },
      },
      ["jobId", "result"]
    ),
    nextSteps: ["get_estimate_job", "get_purchase_bill", "record_purchase_bill_refund"],
  },
  {
    name: "record_jyt_inspection",
    description:
      "Send JYT's inspection report on a maker's job the producer PAID us to inspect (list_estimate_jobs state with_jyt_inspection). Sensitive: requires confirm:true, because the producer gets it at once (bell and WhatsApp) and it cannot be changed. It decides nothing: the producer reads it, then accepts the work or reports a problem. It also ticks the run's 'JYT Quality Check' step. Only what our staff really saw and measured; never invent a photo or a figure.",
    method: "POST",
    path: "/admin/estimate-jobs/:jobId/inspection",
    pathParams: ["jobId"],
    bodyParams: ["result", "notes", "photos", "measurements"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        jobId: STR("Job id, pbjob_...."),
        result: { type: "string", enum: ["passed", "failed"], description: "Our verdict on the pieces." },
        notes: STR("What we saw, for the producer."),
        photos: { type: "array", items: { type: "string" }, description: "Photo URLs, at least one." },
        measurements: {
          type: "array",
          description: "What was measured.",
          items: {
            type: "object",
            properties: {
              what: STR("e.g. 'Chest'."),
              asked: { type: ["number", "null"], description: "What it should be, when known." },
              found: NUM("What it measures."),
              unit: STR("Default cm."),
            },
            required: ["what", "found"],
            additionalProperties: false,
          },
        },
      },
      ["jobId", "result", "notes", "photos"]
    ),
    nextSteps: ["get_estimate_job"],
  },
  {
    name: "set_sample_pattern_fee",
    description:
      "Set what the one-time pattern costs on one maker's answer to a producer's SAMPLE request, also above the usual figure. The producer pays it and the maker gets all of it. Only before the price is accepted. Sensitive: requires confirm:true, because it changes what the producer pays; nobody is messaged. Never invent the amount.",
    method: "POST",
    path: "/admin/partners/:id/designs/:designId/estimate-requests/:requestId/pattern-fee",
    pathParams: ["id", "designId", "requestId"],
    bodyParams: ["response_id", "pattern_fee"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The producer's partner id."),
        designId: STR("Design id."),
        requestId: STR("The sample request's id."),
        response_id: STR("The maker's answer."),
        pattern_fee: INT("Whole rupees; 0 = no pattern cost."),
      },
      ["id", "designId", "requestId", "response_id", "pattern_fee"]
    ),
    nextSteps: ["list_estimate_jobs"],
  },
  {
    name: "decide_sample_fault",
    description:
      "Decide whose mistake a failed SAMPLE is, when the maker disagreed, did not answer in two days, or could not be told (list_estimate_jobs, fault.waiting_for jyt or not_told). Refused while the maker still has time to answer. Sensitive: requires confirm:true, because the producer and the maker are told at once (bell and email) and both read the reason. " +
      "maker_at_fault true: the maker makes another at their own cost, and a third failure returns the producer's money. false: the sample counts as checked, the producer's balance becomes payable and the maker is paid as agreed. Moves no money itself. Never invent the reason.",
    method: "POST",
    path: "/admin/estimate-jobs/:jobId/fault-decision",
    pathParams: ["jobId"],
    bodyParams: ["maker_at_fault", "reason"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        jobId: STR("Job id, pbjob_...."),
        maker_at_fault: { type: "boolean", description: "true = the maker's mistake." },
        reason: STR("Why, in words both sides can read."),
      },
      ["jobId", "maker_at_fault", "reason"]
    ),
    nextSteps: ["get_estimate_job"],
  },
  {
    name: "list_maker_fabrics",
    description:
      "Fabrics makers offer from their own stock on a producer's price request: photo, price a metre, metres needed and metres they have, the maker, the producer and the design, and which of the request's fabrics it takes the place of. status pending = waits for JYT: the producer does not see it until it is verified. Read.",
    method: "GET",
    path: "/admin/maker-fabrics",
    queryParams: ["status", "limit", "offset"],
    inputSchema: obj({
      status: { type: "string", enum: ["pending", "verified", "rejected", "withdrawn"], description: "Only these." },
      limit: NUM("Max rows (default 20)."),
      offset: NUM("Skip this many."),
    }),
    nextSteps: ["decide_maker_fabric"],
  },
  {
    name: "decide_maker_fabric",
    description:
      "Verify a maker's own fabric, or say no (list_maker_fabrics). verify: the producer sees it and can take it at the maker's price. reject: needs a reason, which the maker reads; they may offer again. Decided once, and the maker is told. Sensitive: requires confirm:true. Only verify what a person at JYT has really checked, and never invent the reason.",
    method: "POST",
    path: "/admin/maker-fabrics/:id/decision",
    pathParams: ["id"],
    bodyParams: ["decision", "reason"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Offer id, dinqfo_...."),
        decision: { type: "string", enum: ["verify", "reject"], description: "verify or reject." },
        reason: STR("Why not, in words the maker can read. Needed to reject."),
      },
      ["id", "decision"]
    ),
    nextSteps: ["list_maker_fabrics"],
  },
  {
    name: "list_jyt_material_lines",
    description:
      "List JYT's own material lines on producers' bills (#2990): fabric a producer attached to a design. Each row: status (awaiting_payment · active · lapsed · cancelled · closed), terms (prepaid · on_account), quantity / accepted / consumed / leftover, cost, fee and GST apart, `pack` when whole packs were sold at the pack price and `supplier_pack_discount` (what JYT owes the supplier less for them), freight billed (half) next to the actual freight and what JYT absorbed, a leftover_review flag, a cancel_review flag (cut fabric on cancelled work, not settled yet), any cut_settlement (cut metres paid for, the rest back to JYT) and any quality_failure. needs_look 'true' = only lines waiting for a person. Read.",
    method: "GET",
    path: "/admin/purchase-bill-materials",
    queryParams: ["design_id", "producer_partner_id", "maker_partner_id", "status", "needs_look", "limit", "offset"],
    inputSchema: obj({
      design_id: STR("Design id."),
      producer_partner_id: STR("The producer (buyer)."),
      maker_partner_id: STR("The maker the fabric went to."),
      status: STR("awaiting_payment | active | lapsed | cancelled | closed"),
      needs_look: STR("'true' = only lines waiting for a person: leftover not closed, cut fabric on cancelled work, an open short count."),
      limit: NUM("Rows, max 200."),
      offset: NUM("Skip."),
    }),
    nextSteps: ["record_jyt_material_quality_failure", "close_jyt_material_leftover", "settle_jyt_material_cut_fabric"],
  },
  {
    name: "list_material_asks",
    description:
      "Producers asking JYT for fabric that is not on our shelf or has no price: who, which fabric, how much, by when, for which design, their note and our answer. status open = waiting for us. Read.",
    method: "GET",
    path: "/admin/purchase-bill-materials/asks",
    queryParams: ["status", "partner_id", "limit", "offset"],
    inputSchema: obj({
      status: STR("open | answered | closed. Leave out for all."),
      partner_id: STR("Only this producer."),
      limit: NUM("Rows, max 200."),
      offset: NUM("Skip."),
    }),
    nextSteps: ["answer_material_ask"],
  },
  {
    name: "answer_material_ask",
    description:
      "Answer a producer's question about fabric, or close it. Sensitive: the answer is sent to the producer by notification and email, so show the admin the exact words first. It holds no fabric and sets no price: to let them take the fabric, add the stock and its unit cost first.",
    method: "POST",
    path: "/admin/purchase-bill-materials/asks/:askId",
    pathParams: ["askId"],
    bodyParams: ["answer", "close"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        askId: STR("The question's id, mask_...."),
        answer: STR("What the producer reads."),
        close: { type: "boolean", description: "true = close it. With no answer, the producer is not told." },
      },
      ["askId"]
    ),
    nextSteps: ["list_material_asks"],
  },
  {
    name: "settle_jyt_material_cut_fabric",
    description:
      "Work was cancelled after some of a producer's JYT fabric was already cut (#2990, founder 2026-12-21): the producer pays for the CUT metres only, at the line's own unit cost + JYT fee + GST; the uncut rest goes back to JYT (held at the maker as JYT's, for nobody). Sensitive: requires confirm:true. ALWAYS call with preview:true first and show the admin: metres cut, metres released, old amount, new amount, credit. " +
      "Unpaid line — the bill drops to the cut metres and the open pay link is replaced. Paid line — the difference is a CREDIT on the bill, never a refund (a refund is only recorded after someone sends it: record_purchase_bill_refund). On account — what is owed drops. Freight already billed stays. " +
      "Runs by itself when a run is cancelled and the consumption logs say plainly what was cut; use this for a line FLAGGED with cancel_review (list_jyt_material_lines needs_look:'true'). cut_quantity = what the maker really cut; omit it to use what consumption took off the line; 0 = nothing was cut (released like an untouched cancel). Cut never logged comes off the maker's stock count. Refused while another run of the design is open at that maker. Settling twice changes nothing.",
    method: "POST",
    path: "/admin/purchase-bill-materials/:lineId/settle-cut",
    pathParams: ["lineId"],
    bodyParams: ["cut_quantity", "notes", "preview"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        lineId: STR("JYT material line id, pbmat_...."),
        cut_quantity: NUM("How much was cut, in the material's own unit (metres). Omit = what consumption logged; 0 = nothing was cut."),
        notes: STR("Why this figure (who confirmed the cut), optional."),
        preview: { type: "boolean", description: "true = say what would happen, write nothing. Use first." },
      },
      ["lineId"]
    ),
    nextSteps: ["list_jyt_material_lines", "get_purchase_bill"],
  },
  {
    name: "record_jyt_material_quality_failure",
    description:
      "JYT's quality check found JYT fabric bad AFTER the maker counted it in (#2990). Sensitive: requires confirm:true. ALWAYS call with preview:true first and show the admin the outcome. " +
      "remedy replace — ONE free replacement of the failed metres from a JYT shelf (new hold, zero-priced line marked as a replacement, sent to the maker). " +
      "remedy credit — the failed metres credited in full (cost + 10% fee + GST in proportion) on the producer's bill; on account it lowers what is owed. Moves no money: a refund is only recorded after someone sends it (record_purchase_bill_refund). " +
      "Once per original line; never more credit than the line was billed (with the short-count credit); nothing for the maker's labour; pieces failing on the maker's work are NOT this tool.",
    method: "POST",
    path: "/admin/purchase-bill-materials/:lineId/quality-failure",
    pathParams: ["lineId"],
    bodyParams: ["failed_quantity", "remedy", "notes", "photos", "location_id", "preview"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        lineId: STR("JYT material line id, pbmat_...."),
        failed_quantity: NUM("How much failed, in the material's own unit (metres)."),
        remedy: { type: "string", enum: ["replace", "credit"], description: "replace = one free replacement; credit = the failed metres credited in full." },
        notes: STR("What is wrong — the producer reads it."),
        photos: { type: "array", items: { type: "string" }, description: "Photo URLs, optional." },
        location_id: STR("replace only: the JYT shelf to take it from (default: the fullest with enough)."),
        preview: { type: "boolean", description: "true = say what would happen, write nothing. Use first." },
      },
      ["lineId", "failed_quantity", "remedy", "notes"]
    ),
    nextSteps: ["list_jyt_material_lines", "get_purchase_bill"],
  },
  {
    name: "close_jyt_material_leftover",
    description:
      "Close a finished production run's JYT fabric (#2990): what the run did not cut goes back to JYT (held at the maker as JYT's, for nobody). The producer pays for what was attached — NO credit for leftover. Runs by itself when a run completes; use this for a run FLAGGED because nothing was logged as used: look first, then admin_confirmed:true. Sensitive: requires confirm:true. ALWAYS call with preview:true first.",
    method: "POST",
    path: "/admin/purchase-bill-materials/leftover",
    bodyParams: ["run_id", "preview", "admin_confirmed"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        run_id: STR("Production run id (completed)."),
        preview: { type: "boolean", description: "true = say what would happen, write nothing. Use first." },
        admin_confirmed: { type: "boolean", description: "The admin checked a run with no consumption logged and confirms what is left." },
      },
      ["run_id"]
    ),
    nextSteps: ["list_jyt_material_lines"],
  },
  {
    name: "list_dye_jobs",
    description:
      "List dye jobs (#2766): fabric sent to a dyer to be dyed a colour. Each row: the dyer's run id, status, pay (rate × metres SENT + batch fee), whether the stock swap happened (settled_at / settle_problem) and the check status (awaiting · passed · failed). Read.",
    method: "GET",
    path: "/admin/dye-jobs",
    queryParams: ["partner_id", "status"],
    inputSchema: obj({
      partner_id: STR("Only this dyer's jobs."),
      status: STR("Only runs in this status (sent_to_partner, in_progress, completed, cancelled …)."),
    }),
    nextSteps: ["get_dye_job", "record_dye_job_check"],
  },
  {
    name: "get_dye_job",
    description:
      "Read one dye job by its production run id: fabric and dyed item, metres sent / counted in / out, pay, the loan and return transfers, check history, and payout_hold (why the dyer's payout cannot be approved yet). Read.",
    method: "GET",
    path: "/admin/dye-jobs/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("The dye job's production run id (prod_run_...).") }, ["id"]),
    nextSteps: ["record_dye_job_check", "settle_dye_job", "receive_material_transfer"],
  },
  {
    name: "create_dye_job",
    description:
      "Send fabric to a dyer to be dyed (#2766). Sensitive: requires confirm:true. " +
      "Finds the dyed colour in the fabric's colour group (or makes it, e.g. 'Cotton Linen — Black'), opens a job for the dyer (they accept/complete it in the partner portal and enter the metres that came out), " +
      "puts the fabric in transit from from_location_id to the dyer's unit, and messages the dyer (bell + WhatsApp — cannot be recalled). " +
      "Pay = rate_per_m × metres sent + batch_fee, drafted as a payout on completion and approvable only after record_dye_job_check passes. " +
      "On completion the undyed metres counted in at the dyer are used up, the dyed metres are stocked there, and (return_to_origin, default true) a DRAFT return to the sender is made; return_to_origin false keeps the dyed fabric at the dyer's unit for the next job.",
    method: "POST",
    path: "/admin/dye-jobs",
    bodyParams: [
      "input_inventory_item_id",
      "metres",
      "from_location_id",
      "dyer_partner_id",
      "target_color",
      "rate_per_m",
      "batch_fee",
      "return_to_origin",
      "output_inventory_item_id",
      "notes",
    ],
    write: true,
    sensitive: true,
    sideEffects: "Creates a production run + an in-transit material transfer; may create a colour (raw material + inventory item); messages the dyer.",
    inputSchema: obj(
      {
        input_inventory_item_id: STR("The undyed fabric's inventory item (iitem_...)."),
        metres: NUM("Metres sent to the dyer."),
        from_location_id: STR("Where the fabric is now (sloc_...)."),
        dyer_partner_id: STR("The dyer partner (must have a stock location)."),
        target_color: STR("The colour it is dyed to, e.g. 'Black'."),
        rate_per_m: NUM("INR per metre sent (0 if only a batch fee)."),
        batch_fee: NUM("INR per batch (0 if only per metre)."),
        return_to_origin: { type: "boolean", description: "true (default): draft a return of the dyed fabric to the sender. false: it stays at the dyer's unit." },
        output_inventory_item_id: STR("Only when the fabric is not in a colour group: the dyed item to stock."),
        notes: STR("Notes on the job."),
      },
      ["input_inventory_item_id", "metres", "from_location_id", "dyer_partner_id", "target_color"]
    ),
    nextSteps: ["get_dye_job", "receive_material_transfer"],
  },
  {
    name: "record_dye_job_check",
    description:
      "Record the check on a completed dye job's fabric (colour match, shrinkage). Sensitive: requires confirm:true. " +
      "pass — the dyer's payout can now be approved. fail — note required; the dyer is told on WhatsApp to redye at their cost and the payout stays held until a later check passes. Moves no money.",
    method: "POST",
    path: "/admin/dye-jobs/:id/check",
    pathParams: ["id"],
    bodyParams: ["result", "note"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The dye job's production run id."),
        result: { type: "string", enum: ["pass", "fail"], description: "The verdict." },
        note: STR("What is wrong (required on fail) — the dyer reads it."),
      },
      ["id", "result"]
    ),
    nextSteps: ["get_dye_job", "list_payment_submissions"],
  },
  {
    name: "settle_dye_job",
    description:
      "Retry the stock swap of a COMPLETED dye job that could not settle (settle_problem set, e.g. the fabric was counted in at the dyer's unit only after completion). Sensitive: requires confirm:true. Moves stock at most once per job.",
    method: "POST",
    path: "/admin/dye-jobs/:id/settle",
    pathParams: ["id"],
    bodyParams: [],
    write: true,
    sensitive: true,
    sideEffects: "Adjusts stock at the dyer's unit (undyed out, dyed in) and may draft a return transfer.",
    inputSchema: obj({ id: STR("The dye job's production run id.") }, ["id"]),
    nextSteps: ["get_dye_job"],
  },
  {
    name: "cancel_purchase_bill_link",
    description:
      "Switch off a producer's UNPAID PayU payment link on a purchase bill (pbill_...) — one nobody used, or one asking for an amount that is no longer right. Sensitive: requires confirm:true. " +
      "The producer's next Pay makes a fresh link for what is due then. If PayU still took money on the old link, it is recorded on the bill and you are alerted (anything beyond what is owed shows as refund_due).",
    method: "POST",
    path: "/admin/purchase-bills/:id/cancel-link",
    pathParams: ["id"],
    bodyParams: ["payment_id", "reason"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Bill id, pbill_...."),
        payment_id: STR("The open payment to cancel (optional; defaults to the bill's open one)."),
        reason: STR("Why — kept on the payment."),
      },
      ["id", "reason"]
    ),
    nextSteps: ["get_purchase_bill"],
  },
  {
    name: "waive_purchase_bill_step",
    description:
      "Let the step a producer's purchase bill (pbill_...) is asking for go WITHOUT money: the deposit, the balance, or the full amount, whichever is due next. Sensitive: requires confirm:true. " +
      "The bill, its lines and its total stay; the step is recorded as `waived` with who and why, and the bill then moves exactly as if it was paid: purchases go to their suppliers and a maker's job goes out. " +
      "🔴 This SENDS WORK: a maker whose job starts gets a WhatsApp and a notification that cannot be recalled, and JYT still pays that maker in full. Call with preview:true first and show the step and amount. " +
      "One call waives ONE step; a deposit bill needs a second call for the balance, which is refused until the producer's quality check is done. " +
      "Pass whole:true to waive EVERYTHING still owed in one row at the start (the bill is then settled and nothing is asked later; the maker's payout still waits for the producer's quality check). " +
      "An open PayU link is switched off. A waived amount is never refunded.",
    method: "POST",
    path: "/admin/purchase-bills/:id/waive",
    pathParams: ["id"],
    bodyParams: ["reason", "preview", "whole"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Bill id, pbill_...."),
        reason: STR("Why it is waived, in plain words. Kept on the bill."),
        whole: BOOL("true = waive everything still owed in one go, not only the step due next."),
        preview: BOOL("true = show the step that would be waived and change nothing."),
      },
      ["id", "reason"]
    ),
    nextSteps: ["get_purchase_bill", "get_estimate_job"],
  },
  {
    name: "list_transit_losses",
    description:
      "PIECES LOST IN TRANSIT between a maker and where they were sent (founder 2026-12-28): one row per courier transfer counted in short. Read. " +
      "`status`: claim_open (insured booking: file a courier claim, then resolve_transit_loss), claimed, claim_rejected, absorbed_by_jyt (not insured: JYT carries it). " +
      "`amount` = pieces_lost x the producer's per-piece price; `absorbed_by_jyt_amount` is JYT's own loss after any courier money (`recovered_amount`). " +
      "🔑 The PRODUCER is always made whole at JYT's cost and chooses how: `producer_choice` credit (off their next production bill; `credit_used` / `credit_remaining`) or replacement (`replacement_job_id`, a waived job for the lost pieces); null = still waiting on them (`unchosen: true` lists those). " +
      "`partner_id` / `maker_partner_id` is the MAKER who shipped, `producer_partner_id` the producer.",
    method: "GET",
    path: "/admin/transit-losses",
    queryParams: ["status", "production_run_id", "producer_partner_id", "producer_choice", "unchosen", "limit", "offset"],
    inputSchema: obj({
      status: { type: "string", enum: ["claim_open", "claimed", "claim_rejected", "absorbed_by_jyt"], description: "Courier-claim state." },
      production_run_id: STR("Only losses on this run (the maker's run the pieces were shipped on)."),
      producer_partner_id: STR("Only this producer's losses."),
      producer_choice: { type: "string", enum: ["credit", "replacement"], description: "Only losses settled this way." },
      unchosen: { type: "string", enum: ["true", "false"], description: "'true' = only losses the producer has not chosen for yet." },
      limit: INT("1-200, default 50."),
      offset: INT("Skip this many."),
    }),
    nextSteps: ["resolve_transit_loss", "choose_transit_loss_remedy"],
  },
  {
    name: "resolve_transit_loss",
    description:
      "Close an INSURED courier claim on a transit loss (status claim_open). Sensitive: requires confirm:true. " +
      "`outcome: claimed` with `recovered_amount` (the rupees the courier actually paid; JYT carries any gap) or `outcome: rejected` (JYT absorbs the whole loss). " +
      "Courier money only lowers JYT's cost: it never changes what the producer was given (their credit or replacement stands). Only an open claim can be resolved, once.",
    method: "POST",
    path: "/admin/transit-losses/:id/resolve",
    pathParams: ["id"],
    bodyParams: ["outcome", "recovered_amount", "note"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Transit loss id, tloss_...."),
        outcome: { type: "string", enum: ["claimed", "rejected"], description: "claimed = the courier paid; rejected = they refused." },
        recovered_amount: NUM("Rupees the courier paid. Required for claimed, above 0 and at most the loss amount."),
        note: STR("Claim reference or why it was rejected."),
      },
      ["id", "outcome"]
    ),
    sideEffects: "Sets the loss to claimed or claim_rejected and records JYT's own cost. Messages nobody.",
    nextSteps: ["list_transit_losses"],
  },
  {
    name: "choose_transit_loss_remedy",
    description:
      "Record the PRODUCER's choice on a transit loss FOR them, after they told you (founder 2026-12-28). Never choose on your own: ask the producer first. Sensitive: requires confirm:true. " +
      "`choice: credit` = the loss amount comes off their NEXT production bill (booked when they accept a maker's estimate; carries over if larger). " +
      "`choice: replacement` = a new job for the lost pieces (same design; the maker who made them, or `maker_partner_id`), on a bill JYT WAIVES in full: the producer pays nothing, the maker is paid as normal. " +
      "🔴 A replacement SENDS WORK at once: the maker gets a notification and a WhatsApp that cannot be recalled, and JYT pays them. One choice per loss, final: a second choice is refused.",
    method: "POST",
    path: "/admin/transit-losses/:id/choose",
    pathParams: ["id"],
    bodyParams: ["choice", "maker_partner_id"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Transit loss id, tloss_...."),
        choice: { type: "string", enum: ["credit", "replacement"], description: "What the producer chose." },
        maker_partner_id: STR("Replacement only: another maker for the lost pieces. Leave out for the maker who made them."),
      },
      ["id", "choice"]
    ),
    sideEffects:
      "credit: marks the loss credit (no bill changes until their next acceptance). replacement: makes a bill + job, waives the bill and sends the job to the maker (notification + WhatsApp).",
    nextSteps: ["list_transit_losses", "get_estimate_job", "get_purchase_bill"],
  },
  {
    name: "list_inventory_order_shipping_rates",
    description:
      "List the courier options (rate, ETA, recommended flag) for moving an inventory order's goods from its source to its destination location. Read. Call this before create_inventory_order_shipment to pick a preferred_courier_id. " +
      "🔑 Quote the REAL parcel: send weight_grams and all three sides of the box. The carrier bills the greater of actual and volumetric weight, and a quote at the wrong weight can offer a courier that will not carry the parcel. Book with the SAME weight and box so the quote and the booking agree.",
    method: "GET",
    path: "/admin/inventory-orders/:id/shiprocket-rates",
    pathParams: ["id"],
    queryParams: [
      "carrier",
      "weight_grams",
      "length",
      "breadth",
      "height",
      "pickup_stock_location_id",
      "include_lane",
      "cod_amount",
      "insurance",
      "declared_value",
    ],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        cod_amount: { type: "number", description: "Delhivery B2B quote only: the amount (INR) to collect on delivery, so the quote matches a collect-on-delivery booking." },
        insurance: { type: "boolean", description: "Delhivery B2B quote only: true to price the quote with Delhivery's transit insurance." },
        declared_value: { type: "number", description: "Value (INR) the insurance is priced on. Defaults to the order total." },
        include_lane: { type: "boolean", description: "Set true to also get `lane` (b2c or b2b, with the chargeable weight) and `b2b_options`: above 10 kg chargeable, the DTDC B2B and Delhivery B2B accounts, whether each can be used, why not, and its quote." },
        carrier: STR("Optional carrier to scope the quote to (e.g. 'shiprocket'). Omit for the configured default."),
        weight_grams: { type: "number", description: "Real parcel weight in grams." },
        length: { type: "number", description: "Box length in cm. Send all three sides or none." },
        breadth: { type: "number", description: "Box breadth (width) in cm." },
        height: { type: "number", description: "Box height in cm." },
        pickup_stock_location_id: STR(
          "Quote from this ship-from location instead of the order's own source. Use only when the goods are physically somewhere else; get ids from list_stock_locations."
        ),
      },
      ["id"]
    ),
    nextSteps: ["create_inventory_order_shipment"],
  },
  {
    name: "create_inventory_order_shipment",
    description:
      "Book a real carrier shipment for an inventory order: creates the forward shipment, gets the AWB and buys the label. Sensitive: requires confirm:true. " +
      "India Post (carrier 'india_post') only goes into JYT's cart: it is not booked or paid until a person finishes it on India Post's site and confirms it. It needs the weight and all three box sizes, and the postman always collects. " +
      "🔑 Allowed ONLY from Processing, Ready for Delivery, Partial or Shipped. A Pending order is refused, and admin has no Start: the partner must start the order first. " +
      "Call list_inventory_order_shipping_rates first with the same weight and box, and pass its courier id. " +
      "🔴 The carrier's `pickup_scheduled_date` in the response can differ from the pickup_date asked for. Read it, and tell the person to check the pickup in Shiprocket when it does. " +
      "🔴 A shipment is NOT a receipt. No stock moves until the goods are received (receive_inventory_order).",
    method: "POST",
    path: "/admin/inventory-orders/:id/shipment",
    pathParams: ["id"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    sensitive: true,
    bodyParams: [
      "carrier",
      "preferred_courier_id",
      "weight_grams",
      "dimensions_cm",
      "pickup_date",
      "pickup_stock_location_id",
      "cod_amount",
      "freight_mode",
      "billing_address",
      "insurance",
    ],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        carrier: STR("Carrier to book with (e.g. 'shiprocket'). Omit for the configured default."),
        preferred_courier_id: STR("Courier id from list_inventory_order_shipping_rates."),
        weight_grams: {
          type: "number",
          description: "Real parcel weight in grams. ALWAYS send it, and use the weight you quoted.",
        },
        dimensions_cm: {
          type: "object",
          description:
            "Box size in CENTIMETRES: { length, breadth, height }. Send all three; volumetric weight can exceed actual weight and decide the price.",
          properties: {
            length: { type: "number", description: "Length in cm." },
            breadth: { type: "number", description: "Breadth (width) in cm." },
            height: { type: "number", description: "Height in cm." },
          },
        },
        pickup_date: STR(
          "Requested pickup date, 'YYYY-MM-DD'. Omit to let the carrier pick the earliest slot. A pickup is a promise to a driver: only ask for a day the goods will be packed."
        ),
        pickup_stock_location_id: STR(
          "Ship from this location instead of the order's own source. Use the same one you quoted from."
        ),
        cod_amount: {
          type: "number",
          description:
            "Delhivery B2B only. Collect this amount (INR) from the consignee on delivery. Omit for a prepaid parcel.",
        },
        freight_mode: {
          type: "string",
          enum: ["fod", "fop"],
          description:
            "Delhivery B2B only. Who pays the freight: 'fod' = the consignee pays on delivery (to-pay), 'fop' = paid at pickup. Omit so the freight comes off our account. Needs a complete billing_address; 'fod' also needs the payer's gst_number or pan in it.",
        },
        billing_address: {
          type: "object",
          description:
            "Delhivery B2B only, required with freight_mode: who the freight is billed to. All eight address fields are needed. With 'fod' Delhivery needs the payer's gst_number (or pan); left out, it is read from our records (the destination partner's own GSTIN, or JYT's for our own location) and the booking is refused with the reason when there is none.",
          properties: {
            name: { type: "string" },
            company: { type: "string" },
            consignor: { type: "string", description: "The party sending the goods." },
            address: { type: "string" },
            city: { type: "string" },
            state: { type: "string" },
            pincode: { type: "string" },
            phone: { type: "string" },
            gst_number: {
              type: "string",
              description: "GST number (GSTIN, 15 characters) of whoever pays the freight. Needed for 'fod' unless pan is given.",
            },
            pan: {
              type: "string",
              description: "PAN (10 characters) of whoever pays the freight, when they have no GST number.",
            },
          },
        },
        insurance: {
          type: "boolean",
          description:
            "Delhivery B2B only. true = ask Delhivery to insure the parcel in transit on its declared value. Any other carrier refuses the booking rather than book it uninsured.",
        },
      },
      ["id"]
    ),
    sideEffects:
      "Calls the live carrier API, books a real shipment and buys a label. This costs money and sends a courier to the pickup address.",
    nextSteps: ["get_inventory_order", "receive_inventory_order"],
  },
  {
    name: "cancel_inventory_order",
    description:
      "Cancel a whole inventory order (a raw-material purchase or stock movement) that will not go ahead. Sets it Cancelled with your reason, cancels its open tasks, and REVERSES any stock already received on it from the location it was posted to. " +
      "Refuses with 409 an order that is already Cancelled. No message goes to the supplier — tell them yourself — and carrier shipments are NOT voided: cancel each live AWB first with cancel_inventory_order_shipment. " +
      "🔴 A production run waiting on this order (depends_on_inventory_order_ids) will then never be released by it: re-point or cancel that run. Money already paid is not refunded by this. " +
      "PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, which is stored on the order. Always dry_run first.",
    method: "POST",
    path: "/admin/inventory-orders/:id/cancel",
    pathParams: ["id"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    dangerous: true,
    // The dangerous rail's `reason` doubles as the route's cancellation
    // reason, same as cancel_production_run.
    bodyParams: ["reason"],
    inputSchema: obj({ id: STR("Inventory order id, e.g. 'inv_order_...'.") }, ["id"]),
    sideEffects:
      "Sets the order Cancelled (cancelled_at, cancellation_reason, cancelled_by), cancels its open tasks, reverses received stock, mirrors the cancel to the core order. Sends nothing; does not void shipments or refund payments.",
    nextSteps: ["get_inventory_order", "list_production_runs"],
  },
  {
    name: "cancel_inventory_order_shipment",
    description:
      "Void one carrier shipment (AWB) on an inventory order when it cannot go out as booked: a supplier pickup that failed, a date the supplier cannot make, a wrong box. Cancels at the CARRIER first, then marks the shipment cancelled and logs it on the order's timeline. The order and its lines are untouched. " +
      "🔑 Cancel BEFORE rebooking. A rebook on top of a live carrier order is a no-op: the carrier hands back the old booking. Then book again with create_inventory_order_shipment. " +
      "Get `shipmentId` from get_inventory_order → shipments[].id. A shipment the carrier reports as picked up or later is refused unless force:true. No message goes to the supplier. " +
      "PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, which is stored on the cancellation. Always dry_run first.",
    method: "POST",
    path: "/admin/inventory-orders/:id/shipments/:shipmentId/cancel",
    pathParams: ["id", "shipmentId"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    dangerous: true,
    // The dangerous rail's `reason` doubles as the route's cancellation
    // reason, same as cancel_order_shipment.
    bodyParams: ["reason", "force"],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        shipmentId: STR("Shipment id from get_inventory_order → shipments[].id (not the AWB)."),
        force: {
          type: "boolean",
          description:
            "Cancel even though the carrier reports the parcel picked up. Off by default: voiding a waybill for a parcel already moving strands a box nobody can route.",
        },
      },
      ["id", "shipmentId"]
    ),
    sideEffects:
      "Cancels the waybill at the live carrier (irreversible there; Shiprocket refunds the freight to the wallet in 3-4 working days), sets the shipment to cancelled, archives metadata.shipment into metadata.cancelled_shipments and writes a shipment_cancelled activity.",
    nextSteps: ["create_inventory_order_shipment", "get_inventory_order"],
  },
  {
    name: "attach_inventory_order_awb",
    description:
      "Attach a waybill (AWB) that was booked OUTSIDE the system — on the carrier's portal, by a direct API call, or at a counter — to an inventory order, so the order lists the shipment like one booked with create_inventory_order_shipment. Sensitive: requires confirm:true. " +
      "NO carrier API is called and nothing is booked or charged. Use create_inventory_order_shipment to BOOK; use this only when the waybill already exists. The same AWB cannot be attached twice. " +
      "🔴 A shipment is NOT a receipt: no stock moves until receive_inventory_order.",
    method: "POST",
    path: "/admin/inventory-orders/:id/external-awb",
    pathParams: ["id"],
    previewPath: "/admin/inventory-orders/:id",
    write: true,
    sensitive: true,
    bodyParams: [
      "awb",
      "carrier",
      "tracking_url",
      "label_url",
      "weight_grams",
      "dimensions_cm",
      "pickup_stock_location_id",
      "notes",
    ],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        awb: STR("The waybill / AWB number exactly as the carrier issued it."),
        carrier: STR("Carrier id, e.g. 'dtdc', 'delhivery', 'shiprocket', or a name for one we do not integrate."),
        tracking_url: STR("Where a human can follow the parcel (optional)."),
        label_url: STR("Public URL of the label, if there is one (optional)."),
        weight_grams: { type: "number", description: "Parcel weight in grams (optional)." },
        dimensions_cm: {
          type: "object",
          description: "Box size in CENTIMETRES: { length, breadth, height } (optional).",
          properties: {
            length: { type: "number" },
            breadth: { type: "number" },
            height: { type: "number" },
          },
        },
        pickup_stock_location_id: STR("Stock location the parcel was picked up from (optional)."),
        notes: STR("Why it was booked outside the system. Kept on the shipment and the timeline."),
      },
      ["id", "awb", "carrier"]
    ),
    sideEffects:
      "Creates an inventory_shipment row (status created) linked to the order, sets metadata.shipment + partner_tracking_number to the AWB, and writes a shipment_attached activity. No carrier call, no stock movement.",
    nextSteps: ["get_inventory_order", "receive_inventory_order"],
  },
  {
    name: "link_raw_material_group_colors",
    description:
      "Put existing raw materials into a raw material group as its colours, by setting each one's group_id. Sensitive: requires confirm:true. " +
      "No stock item is created: each colour keeps its own inventory item. A colour already in another group MOVES to this one. " +
      "Use this to group colours that already exist; add_inventory_raw_material can also take a group_id when it creates a new one. Read the group's colour list back from the response.",
    method: "POST",
    path: "/admin/raw-material-groups/:id/colors/link",
    pathParams: ["id"],
    previewPath: "/admin/raw-material-groups/:id",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["raw_material_ids"],
    inputSchema: obj(
      {
        id: STR("Raw material group id (from list_raw_material_groups)."),
        raw_material_ids: {
          type: "array",
          items: { type: "string" },
          description: "Raw material ids to put in the group (not inventory item ids). Get them from list_raw_materials.",
        },
      },
      ["id", "raw_material_ids"]
    ),
    nextSteps: ["list_raw_material_groups"],
  },
  {
    name: "list_location_ownership",
    description:
      "Which stock locations are OURS, and which are a partner's. Read. " +
      "🔑 This is the flag that decides whether consumption may deduct stock AT ALL. Material at a partner's bench is still our cloth (the consignment path), but the BUILDING is theirs — `is_core` answers whose building it is, and deducting from a non-core location is refused. " +
      "🔴 `recorded: false` is not an unknown. A location with no row is treated as NOT ours on purpose, because defaulting an unknown to 'ours' would deduct partner-held stock. On prod exactly two locations are core: Dharamshala and JYT HQ Delhi. " +
      "🔴 Read `source` before trusting the list: `recorded` means the table is authoritative; `inferred` means it is EMPTY and one brand location is being guessed at, so nobody has decided anything. Use this before create_material_transfer or receive_inventory_order to say where goods are actually going.",
    method: "GET",
    path: "/admin/location-ownership",
    queryParams: ["is_core"],
    inputSchema: obj(
      {
        is_core: STR(
          "Filter to 'true' (ours) or 'false' (a partner's, or unrecorded). Omit for every location."
        ),
      },
      []
    ),
    nextSteps: ["list_stock_locations", "list_inventory_levels", "create_material_transfer"],
  },
  {
    name: "create_material_transfer",
    description:
      "Move MATERIAL we already own from one stock location to another — a partner's bench to our warehouse, or on to a second partner. Sensitive: requires confirm:true. " +
      "🔑 This is NOT a receipt and NOT a purchase. The inventory order's receipt records what arrived from the SUPPLIER; this records material we already hold moving onward. Cloth delivered to a partner who keeps what they will cut and sends the rest on is exactly this. " +
      "🔴 Nothing moves when you create it. Stock stays counted at the ORIGIN for the whole journey and moves in one step when receive_material_transfer is called — a decrement on dispatch would make the material exist nowhere while it is on a van, and 'nowhere' is what makes a consumption log go negative. " +
      "🔴 There is NO approval gate here. That gate exists for a production run's output, where partner completion is a claim and admin approval accepts it. Nothing was produced here, so the only gate is somebody at the far end counting it. Get location ids from list_stock_locations and the item id from list_inventory_items.",
    method: "POST",
    path: "/admin/inventory-transfers",
    // `reason` is also a dispatcher control arg; listing it here still
    // forwards it (pick reads the raw args), so the transfer keeps its reason.
    bodyParams: [
      "inventory_item_id",
      "from_location_id",
      "to_location_id",
      "quantity",
      "reason",
      "source_inventory_order_id",
      "notes",
      "for_production_run_id",
      "return_to_origin",
    ],
    previewPath: "/admin/inventory-transfers",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        inventory_item_id: STR("The material being moved, e.g. 'iitem_...'. From list_inventory_items."),
        from_location_id: STR("Where the material is NOW, e.g. 'sloc_...'. From list_stock_locations."),
        to_location_id: STR("Where it is going. Must differ from the origin — a move to the same place moves nothing."),
        quantity: NUM("How much is moving. Decimals are expected — cloth is metres, not units."),
        reason: STR("Why it is moving: 'finishing', 'qc', 'packaging', 'stock' (parking it there, the default) or 'other'."),
        source_inventory_order_id: STR("The inventory order this material originally arrived on, kept for the trail."),
        notes: STR("Free-text note recorded against the transfer."),
        for_production_run_id: STR("LOAN the material to this run (prod_run_...): once counted in at the destination it is RESERVED for that run, and the run may use it there. Refused for a completed or cancelled run."),
        return_to_origin: BOOL("With for_production_run_id: whatever the run leaves unused comes back to from_location_id. When the run completes or is cancelled a DRAFT return transfer is created for the leftover (received minus what the run's applied consumption took off). Nothing moves and nobody is messaged until the return is received at the origin with receive_material_transfer."),
      },
      ["inventory_item_id", "from_location_id", "to_location_id", "quantity"]
    ),
    nextSteps: ["receive_material_transfer", "list_inventory_levels", "list_stock_locations"],
  },
  {
    name: "list_material_transfers",
    description:
      "List MATERIAL transfers (material we own moving between locations), newest first. Read. " +
      "🔑 Loans: a row with `for_production_run_id` is material lent to that run; `return_to_origin: true` means its leftover comes back. A row with `returns_transfer_id` IS such a return — drafted automatically (status `draft`) when the run completed or was cancelled, for the quantity the run did not use. Nothing has moved on a draft: receive it at the origin with receive_material_transfer once it is counted there. " +
      "Run output transfers live in the same table and are deliberately left out.",
    method: "GET",
    path: "/admin/inventory-transfers",
    queryParams: [
      "inventory_item_id",
      "from_location_id",
      "to_location_id",
      "status",
      "for_production_run_id",
      "limit",
      "offset",
    ],
    inputSchema: obj(
      {
        inventory_item_id: STR("Only this material (iitem_...)."),
        from_location_id: STR("Only transfers leaving this location."),
        to_location_id: STR("Only transfers arriving at this location."),
        status: STR("'draft' (e.g. a loan return nobody has packed yet), 'in_transit', 'delivered' or 'cancelled'."),
        for_production_run_id: STR("Only material lent to this run (prod_run_...)."),
        limit: NUM("Max rows scanned (default 50)."),
        offset: NUM("Pagination offset."),
      },
      []
    ),
    nextSteps: ["receive_material_transfer", "list_inventory_levels"],
  },
  {
    name: "cancel_material_transfer",
    description:
      "Cancel a MATERIAL transfer that has not been counted in: a loan still on its way, or a drafted loan return (status `draft`) the partner will keep. Sensitive: requires confirm:true. " +
      "Moves NO stock — nothing had moved yet — and messages nobody. 🔴 Cancelling a drafted loan return is FINAL: it is not drafted again, the partner keeps the leftover. A transfer already received (`delivered`) is refused; undo that with a new create_material_transfer back. Find ids with list_material_transfers.",
    method: "POST",
    path: "/admin/inventory-transfers/:id/cancel",
    pathParams: ["id"],
    bodyParams: ["reason"],
    previewPath: "/admin/inventory-transfers",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The material transfer id (gtrf_...)."),
        reason: STR("Why it is cancelled, e.g. 'partner keeps the leftover dye'. Kept on the transfer."),
      },
      ["id", "reason"]
    ),
    nextSteps: ["list_material_transfers", "list_inventory_levels"],
  },
  {
    name: "book_material_transfer_courier",
    description:
      "Book a courier (India Post on JYT's contract, Delhivery or Shiprocket) for a material transfer that is ALREADY recorded with create_material_transfer. Sensitive: requires confirm:true. " +
      "🔴 Orders a real, billable pickup at the transfer's origin, to the destination location's own address. A transfer that already has a booking is refused: a second waybill is a second pickup. " +
      "🔑 auto_receive_on_delivery (default true) makes the carrier's Delivered scan count the transfer in and move the stock. Use it for hops between our own units; pass false when someone must count it at the far end. Read the AWB back with list_material_transfers.",
    method: "POST",
    path: "/admin/inventory-transfers/:id/book-courier",
    pathParams: ["id"],
    bodyParams: ["carrier", "weight_grams", "dimensions_cm", "pickup_date", "declared_unit_value", "auto_receive_on_delivery"],
    previewPath: "/admin/inventory-transfers",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Material transfer id, e.g. 'gtrf_...'. Must be in transit, not received or cancelled, with no courier yet."),
        carrier: STR("'india_post', 'delhivery' or 'shiprocket'. India Post needs weight and box, waits for approval, and cannot be cancelled once booked."),
        pickup_date: STR("India Post only: YYYY-MM-DD the postman comes. Default the first possible day."),
        weight_grams: INT("Parcel weight in grams. Defaults to 500, except India Post, where it is required."),
        dimensions_cm: { type: "object", description: "Box size in cm: { length, width (or breadth), height }." },
        declared_unit_value: NUM("Declared value per unit for the manifest, in INR. Not a sale."),
        auto_receive_on_delivery: BOOL("Count it in when the carrier marks it delivered. Default true."),
      },
      ["id", "carrier"]
    ),
    nextSteps: ["list_material_transfers", "receive_material_transfer"],
  },
  {
    name: "receive_material_transfer",
    description:
      "Record that material sent on a transfer was COUNTED at the destination, and move the stock. Sensitive: requires confirm:true. " +
      "🔑 This is the step that actually moves the inventory: it decrements the origin level and increments the destination in one act. Until it runs, the material is still counted where it started, however long ago it left. " +
      "Omit `received_quantity` to accept what was sent, which is the ordinary case. A short count is recorded as a shortfall and only what arrived is posted — goods that did not turn up are never posted because the paperwork said they were sent. " +
      "🔴 Receiving twice is REFUSED, not repeated: it would move the same material twice. A correction is a new transfer, not a second receipt. Read the levels back with list_inventory_levels.",
    method: "POST",
    path: "/admin/inventory-transfers/:id/receive",
    pathParams: ["id"],
    bodyParams: ["received_quantity", "notes"],
    previewPath: "/admin/inventory-transfers",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Material transfer id, e.g. 'gtrf_...'. Must not already be delivered or cancelled."),
        received_quantity: NUM("What was actually counted. Omit to accept what was sent. 0 is legitimate — 'the box came and was empty' is a fact worth recording, and it still closes the transfer."),
        notes: STR("What the count found."),
      },
      ["id"]
    ),
    nextSteps: ["list_inventory_levels", "list_stock_locations"],
  },
  {
    name: "list_partner_payment_methods",
    description:
      "Where this partner gets PAID — their bank accounts, cash accounts and wallets. Read. "
      + "🔑 One of them may be `is_default: true`, and that is the method a payout falls back to when the reviewer names none. A partner with two accounts and no default used to be paid to whichever row came back first, silently — so read this before approving a payment submission, not after.",
    method: "GET",
    path: "/admin/payments/partners/:id/methods",
    pathParams: ["id"],
    queryParams: ["limit", "offset"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        limit: INT("Max results (default 50)."),
        offset: INT("Pagination offset."),
      },
      ["id"]
    ),
    nextSteps: ["add_partner_payment_method", "get_partner_ledger", "create_payment_submission"],
  },
  {
    name: "add_partner_payment_method",
    description:
      "Record a bank account, cash account or wallet a partner should be PAID into. Sensitive: requires confirm:true. "
      + "🔴 This is where real money will be sent. Read the details back and check them against what the partner actually gave you — a transposed account number or IFSC is indistinguishable from a correct one until a payout fails or, worse, succeeds to a stranger. "
      + "`is_default` is EXCLUSIVE per partner: setting it here unsets their other methods. Call list_partner_payment_methods first to see whether they already have one.",
    method: "POST",
    path: "/admin/payments/partners/:id/methods",
    pathParams: ["id"],
    previewPath: "/admin/payments/partners/:id/methods",
    write: true,
    sensitive: true,
    bodyParams: [
      "type",
      "account_name",
      "account_number",
      "bank_name",
      "ifsc_code",
      "wallet_id",
      "is_default",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        type: STR("'bank_account' | 'cash_account' | 'digital_wallet'."),
        account_name: STR(
          "The name the account is held in. REQUIRED. Use the LEGAL entity name exactly as the bank has it — a transfer to a mismatched name is rejected or, in India, may silently credit whoever the number belongs to."
        ),
        account_number: STR("Account number, for a bank account."),
        bank_name: STR("Bank name, and branch if the partner gave one."),
        ifsc_code: STR("IFSC code, for an Indian bank account. 11 characters, e.g. 'BDBL0002217' — note the 5th character is a ZERO, not the letter O, in every IFSC."),
        wallet_id: STR("Wallet identifier, for a digital wallet."),
        is_default: BOOL(
          "Make this the method payouts fall back to when a reviewer names none. EXCLUSIVE — setting it unsets the partner's other methods."
        ),
        metadata: { type: "object", description: "Anything else worth recording against the method (branch, notes)." },
      },
      ["id", "type", "account_name"]
    ),
    nextSteps: ["list_partner_payment_methods", "get_partner_ledger"],
  },
  {
    name: "create_partner_warehouse",
    description:
      "Give a partner a warehouse — a stock location linked to them — without a store, sales channel or currency (#2061). Sensitive: requires confirm:true. " +
      "Use when list_stock_locations shows nothing for a supplier, e.g. an inventory order's `from` location is empty because the supplier has nowhere to ship from. " +
      "🔴 Refused if the partner already has a HOME warehouse (one per partner; the error names it) — unless `pickup_only: true`: an extra address goods are only COLLECTED from (a second weaving site). A pickup-only location is never where finished goods are banked, so it does not break run completion. To mark a location that ALREADY exists, use link_partner_pickup_location. " +
      "⚠️ Creating it also registers the address as a PICKUP point with the carriers (Shiprocket/Delhivery) — an outward-facing call, so get the address right first. " +
      "Then set it as an order's ship-from with set_inventory_order_ship_from.",
    method: "POST",
    path: "/admin/partners/:id/warehouses",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["name", "address", "metadata", "currency_code", "pickup_only"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        name: STR("Warehouse name, e.g. '<Partner> Warehouse' — the name is how list_stock_locations tells partner buildings from ours."),
        address: obj(
          {
            address_1: STR("Street address (required — carriers need it to register a pickup)."),
            address_2: STR("Second address line."),
            city: STR("City."),
            province: STR("State / province."),
            postal_code: STR("Postal code."),
            country_code: STR("ISO-2 country code, e.g. 'IN'. Decides which carriers are registered."),
            phone: STR("Contact phone for pickups."),
            company: STR("Company / legal name on the pickup."),
          },
          ["address_1", "country_code"]
        ),
        metadata: { type: "object", description: "Optional metadata." },
        currency_code: STR("Optional ISO-3; read only by carrier auto-registration."),
        pickup_only: { type: "boolean", description: "true for an extra address goods are only collected from (allowed beside an existing warehouse; never used to bank finished goods)." },
      },
      ["id", "name", "address"]
    ),
    nextSteps: ["list_stock_locations", "set_inventory_order_ship_from"],
  },
  {
    name: "link_partner_pickup_location",
    description:
      "Link a stock location that ALREADY exists to a partner as a PICKUP-ONLY address — e.g. a second weaving site a courier collects from. It is tagged `metadata.partner_location_role = \"pickup\"` and never used to bank the partner's finished goods, so it does not make their home warehouse ambiguous. " +
      "🔴 Refused when the location belongs to ANOTHER partner, or is already this partner's home warehouse. Sends nothing to anyone. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/warehouses/link-pickup",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["location_id"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        location_id: STR("Existing stock location id (sloc_…)."),
      },
      ["id", "location_id"]
    ),
    nextSteps: ["set_inventory_order_ship_from", "list_stock_locations"],
  },
  {
    name: "set_stock_location_sales_channels",
    description:
      "Link or unlink sales channels to a stock location — i.e. which storefronts can sell (and fulfil) stock held there. `add`/`remove` are arrays of sales channel ids; other links are left alone. "
      + "🔑 Use it when a product tracked at OUR warehouse is also sold on a partner's store: Medusa only checks stock at locations linked to the cart's sales channel, so without the link checkout refuses the item. "
      + "⚠️ The link also exposes that location's shipping options on the linked store. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/stock-locations/:id/sales-channels",
    pathParams: ["id"],
    previewPath: "/admin/stock-locations/:id",
    write: true,
    sensitive: true,
    bodyParams: ["add", "remove"],
    inputSchema: obj(
      {
        id: STR("Stock location id, e.g. 'sloc_...'."),
        add: { type: "array", description: "Sales channel ids to link.", items: { type: "string" } },
        remove: { type: "array", description: "Sales channel ids to unlink.", items: { type: "string" } },
      },
      ["id"]
    ),
    sideEffects: "Links/unlinks sales channels to the location; the location's stock and shipping options become available to (or leave) those storefronts.",
    nextSteps: ["get_stock_location", "set_sales_channel_products"],
  },
  {
    name: "update_stock_location",
    description:
      "Rename a stock location, or change its address. Sensitive: requires confirm:true. "
      + "🔑 The NAME is the only thing that tells our warehouses apart from a partner's in list_stock_locations, so it is worth keeping true to who actually holds the building. "
      + "🔴 Renaming here does NOT rename the carrier's pickup location: `metadata.shiprocket_pickup_location` is the carrier's own handle and keeps its old value, which is correct — changing it would break existing shipments.",
    method: "POST",
    path: "/admin/stock-locations/:id",
    pathParams: ["id"],
    previewPath: "/admin/stock-locations/:id",
    write: true,
    sensitive: true,
    bodyParams: ["name", "address", "metadata"],
    inputSchema: obj(
      {
        id: STR("Stock location id, e.g. 'sloc_...'. Read it from list_stock_locations."),
        name: STR("New display name for the location."),
        address: {
          type: "object",
          description:
            "Replace the location's address. Omit to leave it alone — sending a partial address REPLACES the whole thing, it does not merge.",
        },
        metadata: { type: "object", description: "Metadata to merge." },
      },
      ["id"]
    ),
    nextSteps: ["list_stock_locations", "get_stock_location"],
  },
  {
    name: "list_payable_inventory_orders",
    description:
      "The inventory (purchase) orders this partner can still be billed for — GOODS, as opposed to work. Rows carry what the order is worth by RECEIPTS, what earlier payouts already claimed, and the remaining billable amount. 🔑 A `count: 0` here does NOT mean the partner is owed nothing: this route answers only about ORDERS, and their unbilled work may all be in runs (call list_payable_runs too). A partially received order is billable only for what actually arrived.",
    method: "GET",
    path: "/admin/payment-submissions/payable-inventory-orders",
    queryParams: ["partner_id"],
    inputSchema: obj(
      {
        partner_id: STR(
          "Partner id. REQUIRED — the route refuses without it rather than listing every partner's orders."
        ),
      },
      ["partner_id"]
    ),
    nextSteps: ["list_payable_runs", "create_payment_submission", "get_partner_ledger"],
  },
  {
    name: "list_settleable_store_sales",
    description:
      "Sales on this SELLER partner's own store that JYT's gateway collected, with the seller's share (INR): the items' price after discounts and before tax, less the maker's pay on drop-ship lines, less refunds. JYT keeps nothing extra. Store credit: JYT's network credit never lowers the share (`network_credit`, shown only); the seller's own credit comes off it (`partner_credit`); network credit on a sale the seller collected is owed to the seller (`credit_owed`) and makes that sale payable for that amount. Payable 7 days after the order is fully delivered (`status`: awaiting_delivery | return_window | payable | seller_collected | check_payment; `releasable_at`). Sales paid into the seller's OWN payment account, or in cash the seller took at their pickup point, are `seller_collected` and owe nothing. `check_payment` = cash at the seller's pickup point and nothing says who has it: always listed, not payable until you say with set_order_cash_holder. Pay with create_payment_submission `store_sale_lines: [{ order_id }]`.",
    method: "GET",
    path: "/admin/payment-submissions/settleable-store-sales",
    queryParams: ["partner_id", "include_pending", "include_paid"],
    inputSchema: obj(
      {
        partner_id: STR("The SELLER partner id. REQUIRED."),
        include_pending: BOOL("Also return sales awaiting delivery, in the return window, or seller-collected."),
        include_paid: BOOL("Also return sales already fully on payouts."),
      },
      ["partner_id"]
    ),
    nextSteps: ["create_payment_submission", "get_partner_ledger"],
  },
  {
    name: "set_order_cash_holder",
    description:
      "SAY WHO HOLDS THE CASH of an order collected at the SELLER's own pickup point, for a sale that list_settleable_store_sales shows as `check_payment` (or list_payable_dropship as collected_by `unsure`). Sensitive: requires confirm:true, because it decides whether JYT pays the seller. `held_by: 'jyt'` = the money reached JYT (a transfer, a payment link): the sale becomes payable as usual. `held_by: 'seller'` = the seller took it: JYT owes nothing for it. Ask the founder or check the bank; never guess. Refused for any other order, and once a payout names the order.",
    method: "POST",
    path: "/admin/orders/:id/cash-holder",
    pathParams: ["id"],
    bodyParams: ["held_by"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        held_by: { type: "string", enum: ["jyt", "seller"], description: "Who has the buyer's money now." },
      },
      ["id", "held_by"]
    ),
    sideEffects: "Records the answer on the order's payment. Changes what the seller and the maker are owed for it.",
    nextSteps: ["list_settleable_store_sales", "list_payable_dropship"],
  },
  {
    name: "list_payable_dropship",
    description:
      "#2732 — drop-ship orders this SUPPLIER partner has SHIPPED for a producer's store, with what we owe them (INR): `amount` for the order, `claimed` on earlier payouts, `payable` still owed. The supplier's pay is the seller's rule on the product — the item price after discounts, ex tax, less the seller's 15–20% cut (default 20%), or a fixed ₹ per piece — locked on the order when the supplier accepted or booked the label (`locked`). Not owed until shipped. Pay with create_payment_submission `dropship_lines: [{ order_id }]`.",
    method: "GET",
    path: "/admin/payment-submissions/payable-dropship",
    queryParams: ["partner_id", "include_paid"],
    inputSchema: obj(
      {
        partner_id: STR("The SUPPLIER partner id. REQUIRED."),
        include_paid: BOOL("Also return orders already fully on payouts."),
      },
      ["partner_id"]
    ),
    nextSteps: ["create_payment_submission", "get_partner_ledger"],
  },
  {
    name: "get_partner_credits",
    description:
      "Money this partner ALREADY HOLDS that no payout has consumed — an overpayment, an adjustment or a goodwill credit. Returns the credit rows plus `open_total` (only `Open` credits; an `Applied` one has already reduced a payout). 🔑 Reported beside `outstanding`, never netted against it: applying a credit is a deliberate act, and a partner can hold a credit on one order while being genuinely owed money on another — use apply_partner_credit to make that decision. Each row carries `inventory_order_id`: the order the credit is EARMARKED against, or null when it is partner-wide. An earmark is where the founder decided the credit should be consumed; it does not restrict which payout it may be applied to.",
    method: "GET",
    path: "/admin/partners/:id/credits",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
    nextSteps: ["apply_partner_credit", "get_partner_ledger"],
  },
  {
    name: "apply_partner_credit",
    description:
      "Consume an Open credit against a specific payout — the deliberate act that turns money the partner already holds into a reduction of what they are still owed. The credit becomes `Applied`, stamps the payout it discharged, and the ledger's `credited` rises while `outstanding` falls by the same amount. Sensitive: requires confirm:true. 🔑 `paid` does NOT move — that figure means money that transferred, and a founder reconciling the ledger against a bank statement must not find a number no statement explains. 🔑 Use it for money the partner holds from an EARLIER payment (an overpayment, a correction). To split ONE payment across several payouts, use link_payment_to_payout once per payout instead — with `amount` to name each share. ⚠️ A credit applies WHOLE — there is no partial application — so it is refused if it is larger than what the payout still claims, if the credit is not Open, or if the payout is Paid or Rejected. The refusal names both numbers.",
    method: "POST",
    path: "/admin/partners/:id/credits/:creditId/apply",
    pathParams: ["id", "creditId"],
    bodyParams: ["submission_id"],
    previewPath: "/admin/partners/:id/credits",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Partner id who holds the credit."),
        creditId: STR(
          "The credit to consume. Must belong to this partner — the route reads it through the partner link and 404s otherwise, because `partner_credit` has no partner column and an id alone would happily apply someone else's money."
        ),
        submission_id: STR(
          "The payout (payment submission) this credit discharges. Must belong to the SAME partner. Required — a credit applied to a partner in general reduces nothing and stamps a decision nobody can audit."
        ),
      },
      ["id", "creditId", "submission_id"]
    ),
    sideEffects:
      "Sets the credit to `Applied` and stamps `applied_to_submission_id` + `applied_at`. Moves `credited` and `outstanding` on the partner ledger; leaves `paid`, every payment, and the payout's own status and amount untouched. Forward-only — there is no unapply, because reversing a settled money decision is a new decision that belongs in a credit of its own.",
    nextSteps: ["get_partner_ledger", "get_partner_credits"],
  },
  {
    name: "get_partner_jyt_balance",
    description:
      "A partner's PREPAID BALANCE WITH JYT (#3062): money the partner has paid JYT in advance, mainly for courier costs on orders a JYT maker ships for them. Returns `deposit` { balance, held, credit_limit, available }, `included_parcels` (light parcels a month whose courier cost is on JYT: used / per_month / max_kg), `entries` (every movement, newest first: top-ups, staff entries, charges when a parcel shipped) and `waiting` (maker orders held back because `available` does not cover them). 🔑 This is money the PARTNER gave JYT. It is NOT `get_partner_credits` (money JYT already gave the partner) and it never appears on the partner ledger. `held` is set aside for parcels not shipped yet; `available` = balance + credit_limit − held.",
    method: "GET",
    path: "/admin/partners/:id/link-deposit",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
    nextSteps: ["record_partner_jyt_balance_entry", "set_partner_jyt_credit_limit"],
  },
  {
    name: "record_partner_jyt_balance_entry",
    description:
      "Record money on a partner's prepaid balance with JYT (#3062): a bank transfer JYT RECEIVED from the partner (`kind: deposit`, positive amount), money given back (`refund`, negative) or a correction (`adjustment`, either sign). Sensitive: requires confirm:true. 🔴 Only record a deposit for money that has actually arrived in JYT's account: maker orders waiting on the balance are RELEASED TO THE MAKER the moment it covers them, and a maker who ships is owed real money. ⚠️ A PayU top-up the partner made themselves is credited automatically; do NOT also record it here or it counts twice (check `entries` for `Balance top-up by PayU` first). There is no edit or delete: correct a wrong entry with an `adjustment` of the opposite sign.",
    method: "POST",
    path: "/admin/partners/:id/link-deposit",
    pathParams: ["id"],
    bodyParams: ["kind", "amount", "reason"],
    previewPath: "/admin/partners/:id/link-deposit",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Partner id."),
        kind: {
          type: "string",
          enum: ["deposit", "refund", "adjustment"],
          description: "deposit = money received (default); refund = money given back; adjustment = a correction.",
        },
        amount: NUM("Rupees. Positive adds to the balance, negative takes from it. A deposit must be positive."),
        reason: STR("What this money is, in words the next person can audit: e.g. 'NEFT 26 Dec, UTR 1234'. Required."),
      },
      ["id", "amount", "reason"]
    ),
    sideEffects:
      "Adds one line to the partner's balance and releases, oldest first, every waiting maker order the new balance covers (the maker then sees it). Cannot be edited or deleted; reverse it with an adjustment. A released order is not pulled back by a later negative entry.",
    nextSteps: ["get_partner_jyt_balance"],
  },
  {
    name: "set_partner_jyt_credit_limit",
    description:
      "Set how far BELOW ZERO a partner's prepaid balance with JYT may go (#3062). 0 = pay first (the default for every partner). Raise it only as the partner builds a paying record: it is JYT's money at risk, because maker orders are released against it and JYT pays the courier (and the maker, when JYT pays the maker). Sensitive: requires confirm:true. Lowering it does not pull back orders already released.",
    method: "POST",
    path: "/admin/partners/:id/link-deposit/credit-limit",
    pathParams: ["id"],
    bodyParams: ["credit_limit", "note", "house"],
    previewPath: "/admin/partners/:id/link-deposit",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Partner id."),
        credit_limit: NUM("Rupees, 0 or more. The whole new limit, not a change to it."),
        note: STR("Why, e.g. 'three months paid on time'."),
        house: {
          type: "boolean",
          description:
            "JYT's OWN store only (the founder's dedicated store). true = no gateway fee or commission is kept from buyer money JYT collects for it, and its maker orders are never held back for a deposit (charges are still written to its balance). Leave out to keep it unchanged. Never set it for another partner.",
        },
      },
      ["id", "credit_limit"]
    ),
    sideEffects:
      "Replaces the partner's credit limit and releases every waiting maker order the new limit covers.",
    nextSteps: ["get_partner_jyt_balance"],
  },
  {
    name: "list_partner_maker_agreements",
    description:
      "MAKER AGREEMENTS of a seller on a dedicated instance (#3062): each is ONE item a JYT maker makes and ships for that seller, the rupee price the MAKER is paid per piece, and who pays the maker (`paid_by`: `partner` = the seller pays the maker directly, outside JYT, and the maker books the label only once paid; `jyt` = JYT pays the maker from the seller's prepaid balance). The seller's own instance marks its product with the agreement `id`; the price always comes from here, never from what the instance sends. Pass `role: maker` to read the agreements where this partner is the MAKER. This is not drop-ship between two stores that both live on JYT (that is a product setting, no agreement).",
    method: "GET",
    path: "/admin/partners/:id/link-maker-items",
    pathParams: ["id"],
    queryParams: ["role"],
    inputSchema: obj(
      {
        id: STR("Partner id: the seller, or the maker when role is 'maker'."),
        role: { type: "string", enum: ["seller", "maker"], description: "Whose side to read. Default seller." },
      },
      ["id"]
    ),
    nextSteps: ["create_partner_maker_agreement", "update_partner_maker_agreement", "list_partner_maker_orders"],
  },
  {
    name: "create_partner_maker_agreement",
    description:
      "Make a maker agreement (#3062): from now on the seller's dedicated instance may send orders for this item to this JYT maker. Sensitive: requires confirm:true, because `unit_price` is real money the maker is owed per piece, every order. `id` is the SELLER (the partner on the dedicated instance); `maker_partner_id` is the JYT maker who makes and ships it. `paid_by` defaults to `partner` (the seller pays the maker directly; JYT only takes the courier cost from the seller's prepaid balance). Choose `jyt` only when the seller asked JYT to pay the maker from their balance. A buyer payment that came through JYT's own PayU always makes JYT the payer for that order, whatever this says. After creating, give the seller the returned agreement `id` to put on their product.",
    method: "POST",
    path: "/admin/partners/:id/link-maker-items",
    pathParams: ["id"],
    bodyParams: ["maker_partner_id", "title", "unit_price", "paid_by", "weight_grams", "courier_estimate", "from_location_id"],
    previewPath: "/admin/partners/:id/link-maker-items",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The SELLER's partner id."),
        maker_partner_id: STR("The MAKER's partner id. Must be a different partner."),
        title: STR("What the item is, as the maker knows it, e.g. 'Kantha quilt, double'."),
        unit_price: NUM("Rupees the maker is paid per piece."),
        paid_by: {
          type: "string",
          enum: ["partner", "jyt"],
          description: "Who pays the maker when the buyer's money did not come through JYT. Default partner.",
        },
        weight_grams: INT("Packed weight of ONE piece in grams. Decides whether a parcel can be one of the 5 included ones a month (up to 1 kg). Leave out when unknown."),
        courier_estimate: NUM("Rupees held per order for the courier until the real label cost is known. Leave out for the default (150)."),
        from_location_id: STR("The maker's stock location the parcel ships from. Leave out to use the maker's own ship-from."),
      },
      ["id", "maker_partner_id", "title", "unit_price"]
    ),
    sideEffects:
      "Creates one active agreement. Nothing is sent to anyone: the seller's instance can use it once its product carries the agreement id.",
    nextSteps: ["list_partner_maker_agreements"],
  },
  {
    name: "update_partner_maker_agreement",
    description:
      "Change or pause one maker agreement (#3062). Sensitive: requires confirm:true. Only the fields you send change. `status: paused` stops NEW orders for the item (the seller's instance is refused); orders already sent are untouched and keep the price and the payer they were placed with. The maker cannot be changed: pause this agreement and create a new one.",
    method: "POST",
    path: "/admin/partners/:id/link-maker-items/:itemId",
    pathParams: ["id", "itemId"],
    bodyParams: ["title", "unit_price", "paid_by", "weight_grams", "courier_estimate", "from_location_id", "status"],
    previewPath: "/admin/partners/:id/link-maker-items",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The SELLER's partner id."),
        itemId: STR("Agreement id (`lmi_...`) from list_partner_maker_agreements."),
        title: STR("New title."),
        unit_price: NUM("New rupees per piece for the maker. Applies to orders sent from now on."),
        paid_by: { type: "string", enum: ["partner", "jyt"], description: "Who pays the maker." },
        weight_grams: INT("Packed weight of one piece in grams."),
        courier_estimate: NUM("Rupees held per order for the courier."),
        from_location_id: STR("The maker's stock location the parcel ships from."),
        status: { type: "string", enum: ["active", "paused"], description: "paused = no new orders." },
      },
      ["id", "itemId"]
    ),
    sideEffects: "Updates the one agreement. Orders already sent do not change.",
    nextSteps: ["list_partner_maker_agreements"],
  },
  {
    name: "list_partner_maker_orders",
    description:
      "MAKER ORDERS (#3062): orders a seller's dedicated instance sent for a JYT maker to ship. By default this partner's as the SELLER; `role: maker` lists the ones this partner ships. Each has `status` (awaiting_funds = held back because the seller's prepaid balance does not cover it, the maker cannot see it yet; released = the maker can see it; accepted; label_booked; shipped; delivered; canceled), `maker_paid_by`, `maker_pay`, `cod_amount` (cash the courier collects from the buyer, null for a paid order), `needs` / `held_amount` / `charged_amount` (what the seller's balance must cover, has set aside, was charged), `courier_included`, `carrier`, `awb`, the destination town and both partners' names. 🔑 `maker_paid_confirmed_at` is set when the maker booked the label on an order the SELLER pays for: the maker's word that they were paid in full. An order stuck on awaiting_funds needs money on the seller's balance: see get_partner_jyt_balance.",
    method: "GET",
    path: "/admin/partners/:id/link-maker-orders",
    pathParams: ["id"],
    queryParams: ["role", "status", "attention"],
    inputSchema: obj(
      {
        id: STR("Partner id: the seller, or the maker when role is 'maker'."),
        role: { type: "string", enum: ["seller", "maker"], description: "Whose side to read. Default seller." },
        status: {
          type: "string",
          enum: ["awaiting_funds", "released", "accepted", "label_booked", "shipped", "delivered", "returned", "canceled"],
          description: "Only orders in this status.",
        },
        attention: {
          type: "string",
          enum: ["true"],
          description:
            "Only the orders someone at JYT should look at now. Each says why in `attention`: maker_silent (released a day ago, the maker has not accepted), label_overdue (accepted 3 days ago, no label), return_open (the parcel came back and is not settled).",
        },
      },
      ["id"]
    ),
    nextSteps: ["act_on_partner_maker_order", "get_partner_jyt_balance", "list_partner_maker_agreements"],
  },
  {
    name: "list_partner_link_payments",
    description:
      "BUYER PAYMENTS JYT HOLDS FOR A DEDICATED-INSTANCE SELLER (#3062): payments that went through JYT's OWN PayU account for this seller's own server, and what of each is still the seller's to receive. Per payment: `paid` (by the buyer), `refunded`, `moved_to_balance` (already put on the seller's JYT balance to pay a maker and the courier), `gateway_fee` (default 2% of `paid`), `jyt_brought` + `commission` (🔑 a sale JYT BROUGHT to the store also pays commission, the partner's rate or 15%, on what the buyer paid less refunds; a sale that arrived with a JYT referral code is marked by itself and shows the code in `jyt_ref`, see list_partner_link_referrals; any other sale JYT brought, staff mark with mark_partner_link_payments_jyt_brought BEFORE paying), `share`, `owed`, `status` (hold = inside the 7-day window after PayU confirmed it, in case of a refund; payable; paid; nothing_owed), `releasable_at`. `overpaid` is set when a payment was paid on and then refunded: the seller owes that back. `totals` sums payable / on_hold / paid_on / overpaid. Payments into the seller's OWN PayU account are theirs already and never listed; nor are balance top-ups. CASH ON DELIVERY is listed too (`kind: cod`, `txnid` is then the maker order id `lmo_...`, or `lshp_...` for a parcel the seller sent themselves): the courier is on JYT's account so the buyer's cash reaches JYT; it is owed in full (no gateway fee) 7 days after the courier marked the parcel delivered. 🔴 JYT goes by the courier's tracking, not its remittance statement: check the courier really remitted before paying a large one. Pay by bank transfer, then record it with record_partner_link_payout.",
    method: "GET",
    path: "/admin/partners/:id/link-payments",
    pathParams: ["id"],
    queryParams: ["include_all"],
    inputSchema: obj(
      {
        id: STR("The SELLER's partner id."),
        include_all: { type: "string", enum: ["true"], description: "Also list payments already paid on or with nothing owed." },
      },
      ["id"]
    ),
    nextSteps: ["mark_partner_link_payments_jyt_brought", "record_partner_link_payout", "list_partner_link_referrals", "get_partner_jyt_balance"],
  },
  {
    name: "mark_partner_link_payments_jyt_brought",
    description:
      "SAY WHICH SALES JYT BROUGHT to a dedicated-instance seller's store (#3062). Sensitive: requires confirm:true, because it changes what the seller is paid: a marked sale has the commission (the partner's rate, or 15%) kept on top of the 2% gateway fee; an unmarked one pays only the gateway fee. `jyt_brought: false` takes the mark back. A sale that arrived through a JYT referral link is already marked (`jyt_ref`); this is for the others. Ask the founder which sales JYT brought; never guess. Do it BEFORE record_partner_link_payout: a payment already paid on is refused, and one refused payment refuses the whole call. Returns the list with the new `commission` and `owed`.",
    method: "POST",
    path: "/admin/partners/:id/link-payments/mark",
    pathParams: ["id"],
    bodyParams: ["txnids", "jyt_brought"],
    previewPath: "/admin/partners/:id/link-payments",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The SELLER's partner id."),
        txnids: { type: "array", items: { type: "string" }, description: "The payments to mark, by `txnid` (for cash on delivery, the `lmo_...` or `lshp_...` id)." },
        jyt_brought: { type: "boolean", description: "true = JYT brought these sales (commission is kept); false = take the mark back." },
      },
      ["id", "txnids", "jyt_brought"]
    ),
    sideEffects: "Sets or clears the mark on each named payment. Changes what the seller is owed for them.",
    nextSteps: ["list_partner_link_payments", "record_partner_link_payout"],
  },
  {
    name: "list_partner_link_referrals",
    description:
      "JYT REFERRAL CODES OF A DEDICATED STORE (#3062). A buyer who arrives at the seller's store with `?ref=<code>` is a buyer JYT brought: the store keeps `ref` on the cart and the order, and when the sale is paid JYT marks it `jyt_brought` BY ITSELF, so commission is kept at payout with no staff mark. Per code: `code`, `label` (where it is shared), `query` (what to add to any page address of the store), `active`, `sales` (how many sales it marked). A made-up or revoked code marks nothing.",
    method: "GET",
    path: "/admin/partners/:id/link-referrals",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("The SELLER's partner id.") }, ["id"]),
    nextSteps: ["create_partner_link_referral", "list_partner_link_payments"],
  },
  {
    name: "create_partner_link_referral",
    description:
      "MAKE A JYT REFERRAL CODE for a dedicated store (#3062). Sensitive: requires confirm:true, because sales that arrive with it pay commission. Use one code per place JYT shares the store from (a campaign, our shop page, a person), named in `label`, so `sales` later shows what each brought. Returns `code` and `query`: add `?ref=<code>` to any page address of the seller's store and share THAT link. Every paid sale that arrives through it pays the seller commission (their rate, or 15%) on top of the 2% gateway fee, automatically. 🔴 Only JYT's own links should carry it: do not give the code to the seller to put on their own ads.",
    method: "POST",
    path: "/admin/partners/:id/link-referrals",
    pathParams: ["id"],
    bodyParams: ["label"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The SELLER's partner id."),
        label: STR("Where this link will be shared, e.g. 'Instagram Diwali campaign'."),
      },
      ["id", "label"]
    ),
    sideEffects: "Creates one referral code. Sales that arrive with it are marked as brought by JYT.",
    nextSteps: ["list_partner_link_referrals"],
  },
  {
    name: "revoke_partner_link_referral",
    description:
      "STOP A JYT REFERRAL CODE counting for new sales (#3062). Sensitive: requires confirm:true. Sales it already marked stay marked (take one back with mark_partner_link_payments_jyt_brought). Links already shared keep opening the store; they just no longer mark sales. Safe to repeat.",
    method: "POST",
    path: "/admin/partners/:id/link-referrals/:code/revoke",
    pathParams: ["id", "code"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      { id: STR("The SELLER's partner id."), code: STR("The referral code, e.g. jyt-ab12cd34ef.") },
      ["id", "code"]
    ),
    sideEffects: "Marks the code revoked. New sales arriving with it are no longer marked as brought by JYT.",
    nextSteps: ["list_partner_link_referrals"],
  },
  {
    name: "record_partner_link_payout",
    description:
      "RECORD THAT A DEDICATED-INSTANCE SELLER WAS PAID the rest of buyer payments JYT collected (#3062). Sensitive: requires confirm:true. Do the bank transfer FIRST for exactly the `owed` total of the chosen payments (list_partner_link_payments), then call this with their `txnids` and the transfer's `reference` (UTR). It moves no money itself: it writes the transfer onto each payment so it is never paid twice. All or nothing: a payment already paid on, with nothing owed, or still on hold refuses the whole call. `include_on_hold: true` pays inside the 7-day refund window; only when the founder said so, because a later refund then has to be taken back from the seller.",
    method: "POST",
    path: "/admin/partners/:id/link-payments/payout",
    pathParams: ["id"],
    bodyParams: ["txnids", "reference", "include_on_hold"],
    previewPath: "/admin/partners/:id/link-payments",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The SELLER's partner id."),
        txnids: { type: "array", items: { type: "string" }, description: "The payments this one transfer pays, by `txnid` (for cash on delivery, the `lmo_...` or `lshp_...` id)." },
        reference: STR("The bank reference (UTR) of the transfer."),
        include_on_hold: { type: "boolean", description: "Also pay payments still inside the refund window. Default false." },
      },
      ["id", "txnids", "reference"]
    ),
    sideEffects: "Marks each named payment as paid on to the seller, with the amount, the gateway fee kept and the reference. Cannot be redone for the same payment.",
    nextSteps: ["list_partner_link_payments"],
  },
  {
    name: "act_on_partner_maker_order",
    description:
      "JYT STAFF ACT ON ONE MAKER ORDER (#3062). Sensitive: requires confirm:true. `id` is the SELLER, `orderId` the maker order (`lmo_...`) from list_partner_maker_orders. One `action` per call: " +
      "`accept` = accept it in the maker's place (they have not answered). " +
      "`decline` (+`reason`, the seller reads it) = say no in the maker's place; the order closes, the money it held is free, the seller ships it themselves. Only before a label is booked. " +
      "`book_label` (+`carrier`: dtdc | delhivery | shiprocket | bluedart, +`weight_grams` of the PACKED parcel) = book the courier in the maker's place. 🔴 A real courier booking: it costs money and charges the seller's balance. Refused when the balance does not cover it. " +
      "`cancel_label` = cancel a booked label BEFORE the courier picks it up; the charge goes back to the seller's balance and a new label can be booked. If the courier refuses to cancel, nothing changes. " +
      "`record_return` (+`kind`: rto = the courier could not deliver and is bringing it back; buyer_return = the buyer sent it back) = mark the parcel as returned. Moves no money. The courier's own tracking marks an rto by itself. " +
      "`settle_return` (+`return_courier` rupees, 0 when nothing is charged) = close a return: that amount is taken from the seller's balance. `refund_maker_pay: true` also gives the maker's pay back to the seller; only possible when JYT pays this maker (`maker_paid_by: jyt`) and has not paid it out yet. What a seller paid a maker directly is between the two of them. Once, and it cannot be redone. " +
      "`adjust_courier` (+`amount`, +`note` saying why, e.g. 'DTDC re-weighed to 2.4 kg') = the courier billed a different amount than the label was charged at: above zero is taken from the seller's balance, below zero given back (never more than was charged). Only for a parcel with a label. " +
      "Until a return is settled the maker is not paid out for that order. Every action is written on the order with who did it (`staff_actions`).",
    method: "POST",
    path: "/admin/partners/:id/link-maker-orders/:orderId/act",
    pathParams: ["id", "orderId"],
    bodyParams: ["action", "reason", "carrier", "weight_grams", "dimensions_cm", "kind", "return_courier", "refund_maker_pay", "note", "amount"],
    previewPath: "/admin/partners/:id/link-maker-orders",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("The SELLER's partner id."),
        orderId: STR("Maker order id (`lmo_...`)."),
        action: {
          type: "string",
          enum: ["accept", "decline", "book_label", "cancel_label", "record_return", "settle_return", "adjust_courier"],
          description: "What to do. See the tool description for what each needs.",
        },
        amount: NUM("adjust_courier: rupees the courier billed OVER (+, taken from the seller) or UNDER (-, given back) what the label was charged at. Never 0."),
        reason: STR("decline: why (required, the seller reads it). cancel_label / record_return: optional note."),
        carrier: { type: "string", enum: ["dtdc", "delhivery", "shiprocket", "bluedart"], description: "book_label: the courier." },
        weight_grams: INT("book_label: the packed parcel's weight in grams."),
        dimensions_cm: {
          type: "object",
          description: "book_label, optional: the box in cm.",
          properties: { length: { type: "number" }, width: { type: "number" }, height: { type: "number" } },
        },
        kind: { type: "string", enum: ["rto", "buyer_return"], description: "record_return: how it came back." },
        return_courier: NUM("settle_return: rupees the return courier cost, taken from the seller's balance. 0 for none."),
        refund_maker_pay: { type: "boolean", description: "settle_return: give the maker's pay back to the seller (JYT-paid orders not yet paid out only)." },
        note: STR("settle_return: optional note for the ledger line. adjust_courier: why (required)."),
      },
      ["id", "orderId", "action"]
    ),
    sideEffects:
      "Changes the one maker order. book_label books a real courier parcel and charges the seller's balance; cancel_label cancels it with the courier and gives the charge back; settle_return writes to the seller's balance and cannot be redone.",
    nextSteps: ["list_partner_maker_orders", "get_partner_jyt_balance"],
  },
  {
    name: "link_payment_to_payout",
    description:
      "Record that an existing payment SETTLES a payout — the only way a payout can be settled in PART (the payout keeps its status; `paid` on the ledger moves by the payment's share). Sensitive: requires confirm:true. 🔑 ONE payment may pay SEVERAL payouts — call this once per payout (#1712, #2523). Pass `amount` to name this payout's share (e.g. 16,380 to the old bill, the rest to the new one); without it the ledger splits the payment oldest-payout-first. The money is never counted twice: shares are capped by the payment and by what each payout still claims, a named share larger than what the payment has left is REFUSED, and whatever no payout took shows as `unallocated` on get_partner_ledger. 🔴 Only a `Completed` payment settles anything — two production rows are COMMITMENT rows (the exact ordered total, filed the day the order was created) and are not money that moved.",
    method: "POST",
    path: "/admin/payments/:id/settles",
    pathParams: ["id"],
    bodyParams: ["payment_submission_id", "amount"],
    previewPath: "/admin/payments/:id",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Payment id (an `internal_payments` row) whose money settles the payout."),
        amount: NUM(
          "How much of the payment goes to THIS payout. Optional — omit to let the ledger split the payment oldest-payout-first. 0 means none of it. Refused (not clamped) when the payment's named shares would add up to more than the payment, or when it exceeds what the payout bills. Re-sending with a new amount replaces this payout's share."
        ),
        payment_submission_id: STR(
          "The payout (payment submission) this payment settles. Must belong to the SAME partner as the payment — the route refuses otherwise, because a payment discharging another partner's payout pays the wrong person and leaves a link nobody would question."
        ),
      },
      ["id", "payment_submission_id"]
    ),
    sideEffects:
      "Creates the payment↔payout link (and, with `amount`, the payment's named share for this payout) and moves `paid` / `outstanding` on the partner ledger. Repeating the same link is a no-op, not an error. Writes no payment and changes no payout status.",
    nextSteps: ["get_partner_ledger"],
  },
  {
    name: "unlink_payment_from_payout",
    description:
      "Undo a link_payment_to_payout — the payment no longer settles that payout, and the payout's `paid` falls back by that amount. Sensitive (every DELETE is): requires confirm:true. Use it when a payment was attributed to the wrong payout; it deletes no payment and no payout.",
    method: "DELETE",
    path: "/admin/payments/:id/settles",
    pathParams: ["id"],
    /**
     * Query, not body: the route reads `payment_submission_id` from the query
     * FIRST and its middleware entry registers no body validator. A DELETE body
     * would work today and is one middleware edit away from being ignored.
     */
    queryParams: ["payment_submission_id"],
    previewPath: "/admin/payments/:id",
    write: true,
    inputSchema: obj(
      {
        id: STR("Payment id whose settlement link is being removed."),
        payment_submission_id: STR("The payout the payment should no longer settle."),
      },
      ["id", "payment_submission_id"]
    ),
    sideEffects:
      "Removes the payment↔payout link and any share named for it, and lowers `paid` on the partner ledger by what that payout had taken of the payment.",
    nextSteps: ["get_partner_ledger"],
  },
  /**
   * Attach the paper behind a payout — the supplier's bill photo, a bank
   * receipt — to an EXISTING payout. Before this, `documents` could only be
   * set at create time from MCP, so bills that arrived later (Devnath Handloom
   * 573/577/578, forwarded on WhatsApp 2026-12-18) had nowhere to go but chat.
   * The route appends at any status and cannot touch amounts or status.
   */
  {
    name: "attach_payout_documents",
    description:
      "Attach supporting documents (supplier bill / invoice photos, bank transfer receipts) to an EXISTING payout (payment submission), at ANY status — Paid and Approved included. APPENDS to what is already attached, never replaces; a document whose `id` is already attached is skipped. Sensitive (every admin write is): requires confirm:true. Changes no amount, line, status or claim, and messages nobody. Use a stable URL (e.g. a WhatsApp media_url from list_messages, or an uploaded file URL).",
    method: "POST",
    path: "/admin/payment-submissions/:id/documents",
    pathParams: ["id"],
    bodyParams: ["documents"],
    previewPath: "/admin/payment-submissions/:id/documents",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Payout (payment submission) id."),
        documents: {
          type: "array",
          description:
            "Documents to append. Each { id?, url, filename?, mimeType? }. Give `id` (e.g. the source message id) so re-sending the same file is a no-op.",
          items: {
            type: "object",
            properties: {
              id: STR("Stable id for de-duplication (optional)."),
              url: STR("Document URL (required)."),
              filename: STR("Optional filename, e.g. 'Devnath Handloom bill 573.jpg'."),
              mimeType: STR("Optional MIME type, e.g. 'image/jpeg'."),
            },
            required: ["url"],
          },
        },
      },
      ["id", "documents"]
    ),
    sideEffects:
      "Appends to the payout's `documents` list only. No money, status or line changes; no events, no partner message.",
    nextSteps: ["get_payment_submission", "get_partner_ledger"],
  },

  // ===== Marketing & analytics ============================================
  {
    name: "list_publishing_campaigns",
    description: "List publishing / newsletter campaigns (paginated).",
    method: "GET",
    path: "/admin/publishing-campaigns",
    queryParams: ["limit", "offset", "q"],
    inputSchema: obj({ ...PAGINATION }),
  },
  // ===== Messaging =========================================================
  // WhatsApp (and future channel) conversations with partners. Reads only.
  //
  // 🔴 These deliberately do NOT point at `/admin/messaging/:conversationId`.
  // That route is a GET that WRITES — it zeroes `unread_count` and sends
  // WhatsApp READ RECEIPTS for up to ten unread inbound messages. An agent
  // looking something up would tell a partner their message had been read.
  // `/admin/messages` is the read-only surface built for exactly this.
  {
    name: "request_partner_photos",
    description:
      "Ask a partner for photos AND record what they will be for, in ONE action. Sensitive: requires confirm:true. #2138 — a photo carries no evidence of its own purpose (fabric being sold to us looks exactly like fabric we are having made), so the purpose is taken from the admin who asked rather than guessed from the image. Pass kind: 'inventory_offer' (they are offering us stock or material), 'product_submission' (photos for a storefront product), or 'run_progress' (progress on work they are making for us). `note` is your own words about what this is about and beats the generic sentence. The request is written for this partner in the language they chose at registration, sent as free text inside Meta's 24-hour window and via the approved prose carrier outside it. 🔑 The context is stamped ONLY if the send succeeds — a context live for a request that never arrived would reinterpret photos under an intent nobody communicated. 'document' is deliberately REFUSED: proof of dispatch and invoices have no typed destination yet, so accepting it would file them in a catchall while looking filed.",
    method: "POST",
    path: "/admin/messaging/:conversationId/request-photos",
    pathParams: ["conversationId"],
    write: true,
    sensitive: true,
    bodyParams: ["kind", "note", "message", "ttl_hours"],
    inputSchema: obj(
      {
        conversationId: STR("Conversation id — a bare ULID, from list_messages or the inbox."),
        kind: STR(
          "'inventory_offer' | 'product_submission' | 'run_progress'. Required."
        ),
        note: STR(
          "What this is about, in your own words (e.g. 'the leftover pashmina we discussed yesterday'). Used verbatim to write the request."
        ),
        message: STR(
          "Override the written request entirely with your own text. Leave empty to have it composed."
        ),
        ttl_hours: INT(
          "How long the context stays live. Default 72, capped at 168 (7 days)."
        ),
      },
      ["conversationId", "kind"]
    ),
  },
  {
    name: "get_message",
    description:
      "Get ONE message by its id — the answer to 'what is message X'. Returns the message plus the identity of the conversation it belongs to (partner, phone, title), because a message id alone never answers the question actually being asked. Message ids are bare ULIDs with no prefix (e.g. '01KPX...'), which is why they are easy to mistake for a partner or design id. Read-only: unlike opening a conversation, this sends no read receipts and marks nothing read.",
    method: "GET",
    path: "/admin/messages/:id",
    pathParams: ["id"],
    inputSchema: obj(
      { id: STR("Message id — a bare ULID, no prefix.") },
      ["id"]
    ),
  },
  {
    name: "list_messages",
    description:
      "List messages across conversations, newest first. Filter by conversation_id, direction (inbound/outbound), status (pending/sent/delivered/read/failed/queued), message_type, context_type/context_id (how a message is tied to a run or order), wa_message_id, or q for a substring of the content. Use it to answer what we actually sent someone and what came back — e.g. status='failed' to find deliveries Meta rejected, or q='[template:' to count template sends. Read-only: sends no read receipts.",
    method: "GET",
    path: "/admin/messages",
    queryParams: [
      "conversation_id",
      "direction",
      "status",
      "message_type",
      "context_type",
      "context_id",
      "wa_message_id",
      "q",
      "limit",
      "offset",
    ],
    inputSchema: obj({
      conversation_id: STR("Only messages in this conversation."),
      direction: STR("'inbound' | 'outbound'."),
      status: STR("'pending' | 'sent' | 'delivered' | 'read' | 'failed' | 'queued'."),
      message_type: STR("'text' | 'interactive' | 'template' | 'media' | 'context_card'."),
      context_type: STR("What the message is about, e.g. 'production_run'."),
      context_id: STR("The id within context_type, e.g. '<run_id>:reminder:<date>'."),
      wa_message_id: STR("Meta's own wamid, when chasing a delivery."),
      ...PAGINATION,
      // After the spread on purpose: PAGINATION carries its own generic `q`,
      // and here it means one specific thing — a substring of the content.
      q: STR("Case-insensitive substring of the message content."),
    }),
  },

  {
    name: "list_notifications",
    description: "List platform notifications (paginated). Use to review recent system events.",
    method: "GET",
    path: "/admin/notifications",
    queryParams: ["q", "limit", "offset"],
    inputSchema: obj({ ...PAGINATION }),
  },
  {
    name: "list_partner_notifications",
    description:
      "What partners were told, and whether it went out: each message with its words, time and status, newest first. With receiver_id: one partner's bell and phone messages. An email carries an address, not a partner id, so leave receiver_id out and pass trigger_type to see the emails too. The four reminders to a producer are trigger_type producer_nudge_pick_fabric, producer_nudge_price_waiting, producer_nudge_fabric_arrived and producer_nudge_price_ending. Read.",
    method: "GET",
    path: "/admin/notifications/custom",
    queryParams: ["receiver_id", "trigger_type", "channel", "status", "limit", "offset"],
    defaultQuery: { fields: "id,to,receiver_id,channel,status,trigger_type,resource_type,resource_id,created_at,data" },
    inputSchema: obj(
      {
        receiver_id: STR("Partner id, e.g. 'partner_...'."),
        trigger_type: STR("Only messages from this event, e.g. 'producer_nudge_price_waiting'."),
        channel: STR("feed = the bell, push = the phone, email."),
        status: { type: "string", enum: ["pending", "success", "failure"], description: "Whether it went out." },
        limit: { type: "integer", description: "Max results (default 20, max 200)." },
        offset: { type: "integer", description: "Pagination offset." },
      }
    ),
  },

  // ===== Email templates ===================================================
  // The outbound email surface: the DB-stored templates the senders render
  // and dispatch (jobs/process-email-queue, agreement/blog/digest workflows,
  // task-assigned notifications). Senders resolve a template by template_key
  // + is_active — see EmailTemplatesService.getTemplateByKey — so a template
  // that is not ACTIVE is invisible to every sender, and a key no row holds
  // makes the send fail outright. These tools let the assistant do exactly
  // what the admin UI's email-templates pages do.
  {
    name: "list_email_templates",
    description:
      "List email templates (paginated) — the stored subjects/bodies the platform emails from: order updates, partner task notifications, blog broadcasts. Filter by template_key (the exact key senders resolve), template_type, is_active, or free-text search on name. Use it to find a template id, or to check which template a key will actually hit — a key with more than one active row makes which one sends depend on list order.",
    method: "GET",
    path: "/admin/email-templates",
    // ONLY the filters the handler actually forwards. `order` and `fields`
    // are accepted by the route and then DROPPED — the handler destructures
    // them but never passes them on — so declaring them would silently
    // ignore the model's sort, the same defect as #1172.
    queryParams: ["limit", "offset", "q", "is_active", "template_type", "template_key"],
    inputSchema: obj({
      ...PAGINATION,
      is_active: BOOL("Filter by active state. Only is_active:true rows are ever sent — false rows exist but no sender resolves them."),
      template_type: STR("Filter by template type, e.g. 'general' | 'transactional' | 'marketing'."),
      template_key: STR("Filter by the exact lookup key senders use, e.g. 'partner-task-assigned'."),
    }),
  },
  {
    name: "get_email_template",
    description:
      "Get a single email template by id — subject, html_content, from/to/cc/bcc, its documented variables and its active state. Use to review a template's body before editing or deactivating it.",
    method: "GET",
    path: "/admin/email-templates/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Email template id.") }, ["id"]),
  },
  {
    name: "create_email_template",
    description:
      "Create a new email template. 🔑 Call list_email_templates FIRST: senders resolve the FIRST active row for a template_key, so creating a second active row for a key that already has one makes which one sends depend on list order — create a key variant only deliberately. `variables` is the documentation of what the body substitutes: list the {{placeholders}} the subject and html_content actually use, e.g. {'order_id': 'The order number'}. is_active defaults to TRUE — the template becomes sendable the moment it exists. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/email-templates",
    write: true,
    sensitive: true,
    bodyParams: [
      "name",
      "description",
      "to",
      "cc",
      "bcc",
      "from",
      "template_key",
      "subject",
      "html_content",
      "variables",
      "is_active",
      "template_type",
    ],
    inputSchema: obj(
      {
        name: STR("Human-readable template name, e.g. 'Partner task assigned'. Required."),
        template_key: STR(
          "The lookup key senders resolve, snake_case, e.g. 'partner-task-assigned'. Must be unique among ACTIVE rows to be predictable. Required."
        ),
        subject: STR("Email subject line. May carry {{placeholders}}. Required."),
        html_content: STR(
          "Email body as HTML. May carry {{placeholders}} the sender substitutes at send time. Required."
        ),
        from: STR("From address, a valid email, e.g. 'no-reply@jyt.com'. Required."),
        to: STR("Fixed recipient address for single-recipient templates; senders usually override this. Pass null to clear."),
        cc: STR("Fixed CC address. Pass null to clear."),
        bcc: STR("Fixed BCC address. Pass null to clear."),
        description: STR("What this template is for and when it fires."),
        variables: {
          type: "object",
          description:
            "The {{placeholders}} the subject/body use, as documentation for whoever edits the template next: {'order_id': 'The order number'}. Not enforced at send time.",
          additionalProperties: true,
        },
        is_active: BOOL("Whether senders can resolve this template. Defaults to true."),
        template_type: STR("Template type, e.g. 'general' | 'transactional' | 'marketing'. Required by the route."),
      },
      ["name", "template_key", "subject", "html_content", "from", "template_type"]
    ),
    sideEffects:
      "Creates a template row. Nothing sends at creation — a send only happens when a sender (a job, workflow or notification) resolves the key later.",
    nextSteps: ["get_email_template", "update_email_template"],
  },
  {
    name: "update_email_template",
    description:
      "Update an email template by id — partial: only the fields you pass change. Use to edit subject/html_content, fix a from address, document the variables, or retire a template with is_active:false (deactivation is reversible and leaves the content auditable). ⚠️ Changing template_key orphans every sender still referencing the old one — they stop finding the template and the send fails. There is no draft/publish step: the next email sent with the key picks the change up immediately. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/email-templates/:id",
    pathParams: ["id"],
    previewPath: "/admin/email-templates/:id",
    write: true,
    sensitive: true,
    bodyParams: [
      "name",
      "description",
      "to",
      "cc",
      "bcc",
      "from",
      "template_key",
      "subject",
      "html_content",
      "variables",
      "is_active",
      "template_type",
    ],
    inputSchema: obj(
      {
        id: STR("Email template id to update."),
        name: STR("New template name."),
        template_key: STR(
          "New lookup key. ⚠️ Renaming the key orphans every sender still referencing the old one — they stop finding the template."
        ),
        subject: STR("New subject line."),
        html_content: STR("New HTML body."),
        from: STR("New from address (must be a valid email)."),
        to: STR("New fixed recipient, or null to clear."),
        cc: STR("New fixed CC, or null to clear."),
        bcc: STR("New fixed BCC, or null to clear."),
        description: STR("New description."),
        variables: {
          type: "object",
          description: "New {{placeholder}} documentation object.",
          additionalProperties: true,
        },
        is_active: BOOL(
          "Activate or deactivate the template. false retires it for every sender WITHOUT deleting it — the preferred way to stop a template being used."
        ),
        template_type: STR("New template type."),
      },
      ["id"]
    ),
    sideEffects:
      "Rewrites the template row in place, effective on the very next send that resolves its key. Compensation restores the prior row if the workflow fails.",
    nextSteps: ["get_email_template"],
  },
  {
    name: "delete_email_template",
    description:
      "Delete an email template by id. 🔑 Prefer update_email_template with is_active:false — deactivation is reversible and leaves the row auditable; deletion is neither, and every sender still holding the key fails with 'Email template with key ... not found'. Dry-run first to see the template you are about to remove. Sensitive: requires confirm:true.",
    method: "DELETE",
    path: "/admin/email-templates/:id",
    pathParams: ["id"],
    previewPath: "/admin/email-templates/:id",
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Email template id to delete.") }, ["id"]),
  },

  // ===== Social posts & platforms =========================================
  // Social-platform integrations (Facebook, Instagram, Twitter/X, LinkedIn)
  // are stored as SocialPlatform rows with category "social". These tools let
  // the assistant list the configured social platforms, create draft posts,
  // and publish them — the same surface the admin UI exposes.
  {
    name: "list_social_platforms",
    description:
      "List the configured platform integrations. ALWAYS pass category:'social' for social-media work (Facebook, Instagram, Twitter/X, LinkedIn, FBINSTA) — the route applies NO default, so omitting it returns every integration, including payment, shipping, email, SMS, analytics, CRM and storage rows. Each row carries the platform id, name, auth type and status. Use to find a platform_id for create_social_post. Secrets are stripped from the response.",
    method: "GET",
    path: "/admin/social-platforms",
    queryParams: ["limit", "offset", "q", "category", "status"],
    inputSchema: obj({
      ...PAGINATION,
      category: STR("Filter by category. Pass 'social' to list only social-media platforms; omitted means NO filter, not 'social'."),
      status: STR("Filter by platform status: 'active' | 'inactive' | 'error' | 'pending'."),
    }),
  },
  {
    name: "list_social_posts",
    description:
      "List social posts (paginated). Filter by status (draft/scheduled/posted/failed/archived) or free-text search by name. Use to see what's queued, published or failed.",
    method: "GET",
    path: "/admin/social-posts",
    queryParams: ["limit", "offset", "q", "status", "posted_at", "error_message"],
    inputSchema: obj({
      ...PAGINATION,
      status: STR("Post status: 'draft' | 'scheduled' | 'posted' | 'failed' | 'archived'."),
      posted_at: STR("Filter by posted date (ISO string or partial match)."),
      error_message: STR("Filter by error message."),
    }),
  },
  {
    name: "get_social_post",
    description:
      "Get a single social post by id (status, caption, media attachments, platform, publish results). Use before publish_social_post to review the post.",
    method: "GET",
    path: "/admin/social-posts/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Social post id, e.g. 'spost_...'.") }, ["id"]),
  },
  {
    name: "create_social_post",
    description:
      "Create a new social post (draft by default). Sensitive: requires confirm:true. Pass platform_id (from list_social_platforms), a name, and a message/caption. For Facebook/FBINSTA, pass page_id and/or ig_user_id in metadata, and set post_type (photo/feed/reel). Pass media_urls for image/video posts. Set metadata.auto_publish to publish immediately after creation. Use dry_run first to review the payload.",
    method: "POST",
    path: "/admin/social-posts",
    write: true,
    sensitive: true,
    bodyParams: [
      "name",
      "platform_id",
      "caption",
      "message",
      "link",
      "media_urls",
      "post_type",
      "status",
      "scheduled_at",
      "platform_name",
      "metadata",
    ],
    inputSchema: obj(
      {
        name: STR("Post name (required)."),
        platform_id: STR("Social platform id from list_social_platforms (required)."),
        caption: STR("Post caption text."),
        message: STR("Post message text (alias for caption; preferred by the UI)."),
        link: STR("Optional URL for link/feed posts."),
        media_urls: {
          type: "array",
          items: { type: "string" },
          description:
            "Media URLs for photo/reel posts (1-10 images or 1 video). An Instagram Reel is ONE public video URL (.mp4/.mov/.m4v — detected as video even without post_type) plus the caption; Instagram has no text-only posts.",
        },
        post_type: STR("'photo' | 'feed' | 'reel'. Required for Facebook/Instagram."),
        status: STR("'draft' (default) | 'scheduled' | 'posted' | 'failed' | 'archived'."),
        scheduled_at: STR("ISO datetime for scheduled publishing."),
        platform_name: STR("Platform name (e.g. 'facebook', 'instagram', 'FBINSTA'). Set for the workflow's platform detection."),
        metadata: {
          type: "object",
          description:
            "Platform-specific fields: { page_id, ig_user_id, publish_target ('facebook'|'instagram'|'both'), auto_publish (boolean), reel?: { share_to_feed (boolean, default true: also show on the profile grid), cover_url (public image URL for the cover), thumb_offset (cover frame in ms when no cover_url) } }. The workflow reads these to route the post. Instagram captions: at most 2,200 characters and 30 hashtags.",
        },
      },
      ["name", "platform_id"]
    ),
    sideEffects:
      "Creates a draft social post linked to the configured platform. With metadata.auto_publish, also triggers the publish workflow immediately.",
    nextSteps: ["get_social_post", "publish_social_post"],
  },
  {
    name: "publish_social_post",
    description:
      "Publish a social post to its configured platform(s) — goes LIVE publicly. PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, and is only available when ADMIN_MCP_ENABLE_DANGEROUS is enabled. This calls the real Facebook/Instagram/Twitter/LinkedIn API and creates a public post. Always dry_run first to review the post content and target. Pass override_page_id or override_ig_user_id to redirect to a different account than the one stored on the post.",
    method: "POST",
    path: "/admin/social-posts/:id/publish",
    pathParams: ["id"],
    previewPath: "/admin/social-posts/:id",
    write: true,
    dangerous: true,
    bodyParams: ["override_page_id", "override_ig_user_id"],
    inputSchema: obj(
      {
        id: STR("Social post id to publish, e.g. 'spost_...'."),
        override_page_id: STR("Override the Facebook Page ID to publish to."),
        override_ig_user_id: STR("Override the Instagram Business account ID to publish to."),
      },
      ["id"]
    ),
    sideEffects:
      "Calls the live social platform API and creates a public post. Failed publishes are recorded on the post for retry; partial successes (e.g. Facebook ok, Instagram failed) are reported per-platform. An Instagram REEL returns pending:true at once and the post stays 'scheduled' — NOT a failure: a background workflow uploads the video, waits for Instagram to process it, then waits for confirm_instagram_reel (insights.instagram_reel.stage 'awaiting_confirmation'). If processing fails the admin feed is alerted and the post becomes 'failed'. Do NOT publish it again while it is in progress — that is refused.",
    nextSteps: ["get_social_post", "confirm_instagram_reel", "list_social_posts"],
  },
  {
    name: "confirm_instagram_reel",
    description:
      "Make a processed Instagram Reel go LIVE. Instagram Reels publish in two stages: publish_social_post starts a background workflow that uploads the video and waits until Instagram has processed it; the post then shows insights.instagram_reel.stage = 'awaiting_confirmation' and waits for THIS call. PLATFORM-DESTRUCTIVE (creates a public post): requires confirm:true AND a human reason. Refused (409) while the Reel is still processing. Check get_social_post first.",
    method: "POST",
    path: "/admin/social-posts/:id/reel/confirm",
    pathParams: ["id"],
    previewPath: "/admin/social-posts/:id",
    write: true,
    dangerous: true,
    inputSchema: obj({ id: STR("Social post id, e.g. 'spost_...'.") }, ["id"]),
    sideEffects:
      "Completes the confirmation step of the publish-instagram-reel workflow; the Reel is published to Instagram in the background within seconds and the post becomes 'posted' with insights.instagram_permalink.",
    nextSteps: ["get_social_post"],
  },
  {
    name: "cancel_instagram_reel",
    description:
      "Abandon an Instagram Reel before it goes live — nothing is posted. Works while it waits for confirmation (the workflow stops and alerts) and as an escape hatch for a post stuck showing a Reel in progress (clears it and marks the post failed so it can be published again). Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/social-posts/:id/reel/cancel",
    pathParams: ["id"],
    previewPath: "/admin/social-posts/:id",
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Social post id, e.g. 'spost_...'.") }, ["id"]),
    sideEffects: "Stops the Reel workflow (nothing published) and marks the post 'failed'.",
    nextSteps: ["get_social_post", "publish_social_post"],
  },

  // ===== Observability (#844) =============================================
  {
    name: "get_mcp_usage",
    description:
      "Read the MCP observability ledger: totals plus per-surface and per-tool counts, error count, and the most recent tool calls across the store/partner/admin MCP surfaces. Use to answer 'how is the MCP being used' or 'what's failing'. The ledger is TIME-FILTERABLE: pass `days` (last N days from now) or explicit `from`/`to` ISO dates (`from`/`to` win when both are given), and the effective window is echoed back on the payload so you know which period a number describes. 🔑 An EMPTY result for a window means no rows IN that window — it is NOT evidence that no usage ever happened; the ledger only holds rows whose `created_at` falls inside the filter.",
    method: "GET",
    path: "/admin/mcp/usage",
    queryParams: ["surface", "limit", "days", "from", "to"],
    inputSchema: obj({
      surface: STR("Optional surface filter: 'store' | 'partner' | 'admin'."),
      limit: { type: "integer", description: "Max rows to scan (default 50, max 200). Also sets how many recent calls are returned." },
      days: {
        type: "number",
        description: "Convenience window: the last N days from now (e.g. 7 for the week). Alternatives to explicit from/to; if both are given, from/to win.",
      },
      from: STR("Explicit window start, ISO 8601 (e.g. 2026-09-01T00:00:00Z)."),
      to: STR("Explicit window end, ISO 8601 (e.g. 2026-09-08T23:59:59Z)."),
    }),
  },

  // ===== Roles and permissions (JYT's own; staff first) =====================
  {
    name: "list_access_roles",
    description:
      "List the staff roles: the ready-made ones (Full access, Operations, Production, Accounts, Customer support, Catalogue & content, View only) and any custom roles. Each role carries its grid: for every area (orders, designs, production, materials, partners, money, shipping, products, storefronts, marketing, messages, ai, company, team, ops) one level out of none < view < manage < approve, plus how many people hold it and how many are trying it out. Use it to find a role_id for assign_access_role.",
    method: "GET",
    path: "/admin/access/roles",
    inputSchema: obj({}),
    nextSteps: ["list_access_team", "assign_access_role"],
  },
  {
    name: "list_access_team",
    description:
      "List every staff user with the role they hold, the trial role they are trying out (if any), whether they are suspended, and whether they are the only person with Full access. Also says which mode the server is in: 'watch' (only the two locks refuse: Company & investors, and changing roles, scopes and keys), 'on' (roles decide every route) or 'off'.",
    method: "GET",
    path: "/admin/access/team",
    inputSchema: obj({}),
    nextSteps: ["get_access_watch_report", "assign_access_role"],
  },
  {
    name: "get_access_watch_report",
    description:
      "The watch report: what each person's TRIAL role would have refused (blocked:false, nothing was stopped) and what the two locks really refused (blocked:true), one row per person, route and day with a count. Use it to judge whether a trial role fits someone's daily work before roles are enforced. An EMPTY report means nothing was recorded in the window: nobody has a trial role, or their trial role covered everything they did.",
    method: "GET",
    path: "/admin/access/watch-report",
    queryParams: ["days", "subject_id"],
    inputSchema: obj({
      days: { type: "integer", description: "How many days back, today included (default 7, max 90)." },
      subject_id: STR("Only this staff user id (or API key id)."),
    }),
    nextSteps: ["list_access_team"],
  },
  {
    name: "assign_access_role",
    description:
      "Give a staff user (or a secret API key) a role, a trial role, or both. Sensitive: requires confirm:true. `role_id` is the role that COUNTS; `trial_role_id` blocks nothing and only feeds the watch report. Send null to clear either; leave a field out to keep it. Refused when: the caller is not a Full access person (a key follows the person who made it); it would change the caller's own role; it would take Full access from the only person who holds it. Every change is recorded with who made it.",
    method: "POST",
    path: "/admin/access/assignments",
    previewPath: "/admin/access/team",
    write: true,
    sensitive: true,
    bodyParams: ["subject_type", "subject_id", "role_id", "trial_role_id"],
    inputSchema: obj(
      {
        subject_type: STR("'user' (default) or 'api_key'."),
        subject_id: STR("Staff user id ('user_…') or secret API key id ('apk_…')."),
        role_id: { type: ["string", "null"], description: "Role id from list_access_roles, e.g. 'accrole_operations'. null = no role." },
        trial_role_id: { type: ["string", "null"], description: "Role to try out during the watch period. null = stop the trial." },
      },
      ["subject_id"]
    ),
    sideEffects: "Changes what this person may do (role_id) or what the watch report measures them against (trial_role_id). Writes a row to the access change log.",
    nextSteps: ["list_access_team", "get_access_watch_report"],
  },

  // ===== Assistant capability (carried over from the deprecated V4 chat) ===
  {
    name: "resolve_admin_query",
    description:
      "Resolve a natural-language question about the platform's data/code into an execution plan (hybrid BM25 code search + LLM). This is the query-resolution capability from the retired V4 admin chat. Read-only: it plans, it does not mutate anything.",
    method: "POST",
    path: "/admin/mcp/resolve-query",
    bodyParams: ["query"],
    inputSchema: obj(
      { query: STR("The natural-language query to resolve into an execution plan.") },
      ["query"]
    ),
  },

  // ===== Tier 2: catalog writes ==========================================
  // Writes are gated by ADMIN_MCP_ENABLE_WRITE (default on) and flagged
  // `sensitive` so the dispatcher requires the admin's explicit confirm:true.
  // Each declares a previewPath so dry_run / the confirmation card can show the
  // current object before the change. They wrap Medusa's built-in admin routes.
  {
    name: "create_product",
    description:
      "Create a new product. Medusa refuses a product with no `options` (#1982): pass at least one, e.g. [{ title: 'Size', values: ['One Size'] }], plus `variants` that pick a value for each. Sensitive: requires confirm:true. Prefer dry_run first to review the payload.",
    method: "POST",
    path: "/admin/products",
    write: true,
    sensitive: true,
    bodyParams: [
      "title",
      "status",
      "description",
      "subtitle",
      "handle",
      "thumbnail",
      "images",
      "options",
      "variants",
      "categories",
      "collection_id",
      "type_id",
      "tags",
      ...PHYSICAL_AND_CUSTOMS_BODY_PARAMS,
      "discountable",
      "metadata",
    ],
    inputSchema: obj(
      {
        title: STR("Product title (required)."),
        status: STR("Product status: 'draft' | 'proposed' | 'published' | 'rejected'."),
        description: STR("Product description."),
        subtitle: STR("Optional subtitle."),
        handle: STR("Optional URL handle (auto-derived from title if omitted)."),
        thumbnail: STR("Optional thumbnail image URL."),
        images: {
          type: "array",
          description:
            "Optional image gallery, in order, as [{ url }]. Core's create route refuses bare strings (\"Field 'images, 0' is required\"). Store the RAW image URL, never a /cdn-cgi/image/ one (the storefront wraps it again and 404s).",
          items: { type: "object", properties: { url: STR("Image URL.") }, required: ["url"] },
        },
        categories: {
          type: "array",
          description:
            "Category ids to assign this product to. Pass as [{ id: 'pcat_...' }]. A product can belong to multiple categories. Use create_product_category / list_product_categories to manage categories first.",
          items: { type: "object", properties: { id: STR("Category id.") }, required: ["id"] },
        },
        options: {
          type: "array",
          description:
            "REQUIRED by Medusa — at least one. PRODUCT options (the variant axes, e.g. Size). NOT the made-to-order choices — those are spec option groups, set with set_product_spec.",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              values: { type: "array", items: { type: "string" } },
            },
            required: ["title", "values"],
          },
        },
        variants: {
          type: "array",
          description:
            "Variants with prices, e.g. [{ title, options: { Size: 'M' }, prices: [{ amount, currency_code }] }]. A product with no variant cannot be bought.",
          items: { type: "object", additionalProperties: true },
        },
        collection_id: STR("Optional collection id. A product belongs to at most ONE collection."),
        type_id: STR("Optional product type id."),
        tags: {
          type: "array",
          description: "Tag ids to assign. Pass as [{ id: 'ptag_...' }].",
          items: { type: "object", properties: { id: STR("Tag id.") }, required: ["id"] },
        },
        ...physicalAndCustomsSchemaProps(),
        discountable: BOOL("Whether the product can be discounted (default true)."),
        metadata: { type: "object", description: "Optional key/value metadata." },
      },
      ["title"]
    ),
    sideEffects: "Creates a new product in 'draft' status unless status is set.",
    nextSteps: ["get_product", "update_product", "set_category_products"],
  },
  {
    // Creating a product for someone ELSE, into their live shop. Core
    // `create_product` above wraps Medusa's `/admin/products`, which binds no
    // sales channel and seeds no inventory levels — the product is invisible on
    // every storefront and every variant reads 0 stock. Every store-scoped
    // product route lived under `/partners/*` behind partner auth, so an admin
    // had no way to do this at all.
    name: "create_product_for_partner",
    description:
      "Create a product INSIDE a partner's store, on their behalf — binds it to the store's sales channel, seeds inventory levels and materialises FX prices, so it actually appears on their storefront. Use this instead of create_product whenever the product belongs in a partner shop; create_product makes a product that is in NO sales channel and therefore invisible. The act is recorded against the partner and announced to them. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/stores/:id/products",
    pathParams: ["id"],
    write: true,
    // Sensitive because it publishes into someone else's business, not merely
    // because it writes: the product lands on the partner's public storefront
    // and is attributed to them.
    sensitive: true,
    bodyParams: PARTNER_PRODUCT_BODY_PARAMS,
    inputSchema: obj(
      {
        id: STR("Store id to create the product in, e.g. 'store_...'. Get it from list_stores."),
        title: STR("Product title (required)."),
        handle: STR("URL handle. Derived from the title when omitted."),
        status: STR("'draft' | 'proposed' | 'published' | 'rejected'. Defaults to draft — publish deliberately."),
        description: STR("Product description."),
        subtitle: STR("Optional subtitle."),
        thumbnail: STR("Thumbnail URL."),
        images: {
          type: "array",
          description: "Images as [{ url }].",
          items: {
            type: "object",
            properties: { url: { type: "string" } },
            required: ["url"],
          },
        },
        options: {
          type: "array",
          description:
            "PRODUCT options (the variant axes, e.g. Size). NOT the made-to-order choices — those are spec option groups, set with set_product_spec.",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              values: { type: "array", items: { type: "string" } },
            },
            required: ["title", "values"],
          },
        },
        variants: {
          type: "array",
          description:
            "Variants with prices, e.g. [{ title, options: { Size: 'M' }, prices: [{ amount, currency_code }] }]. A product with no variant cannot be bought.",
          items: { type: "object", additionalProperties: true },
        },
        collection_id: STR("Optional collection id."),
        type_id: STR("Optional product type id."),
        categories: {
          type: "array",
          description: "Categories as [{ id }].",
          items: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
          },
        },
        tags: {
          type: "array",
          description: "Tags as [{ id }].",
          items: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
          },
        },
        metadata: { type: "object", description: "Optional key/value metadata." },
      },
      ["id", "title"]
    ),
    sideEffects:
      "Creates the product in the partner's store bound to its default sales channel, seeds 0-quantity inventory levels at the store location, and fans out FX prices. Records who created it on the partner-product ownership link and emits product.created_for_partner so the partner can be told. Refuses if the store has no sales channel or no linked partner.",
    nextSteps: ["set_product_spec", "get_product", "update_product"],
  },
  {
    name: "update_product",
    description:
      "Update an existing product (title, status, description, handle, categories, collection, metadata and more). Sensitive: requires confirm:true. Use dry_run to see the current product first.",
    method: "POST",
    path: "/admin/products/:id",
    pathParams: ["id"],
    previewPath: "/admin/products/:id",
    write: true,
    sensitive: true,
    bodyParams: [
      "title",
      "status",
      "description",
      "subtitle",
      "handle",
      "thumbnail",
      "images",
      "categories",
      "collection_id",
      "type_id",
      "tags",
      ...PHYSICAL_AND_CUSTOMS_BODY_PARAMS,
      "discountable",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Product id, e.g. 'prod_...'."),
        title: STR("New title."),
        status: STR("New status: 'draft' | 'proposed' | 'published' | 'rejected'."),
        description: STR("New description."),
        subtitle: STR("New subtitle."),
        handle: STR("New URL handle."),
        thumbnail: STR("New thumbnail image URL."),
        images: {
          type: "array",
          description:
            "🔴 The product's WHOLE image gallery, in order: the list REPLACES what is stored, so resend every image you mean to keep. Pass as [{ url }]. Omit to leave images alone. Store the RAW image URL, HEIC included: the storefront converts it through Cloudflare. NEVER store a /cdn-cgi/image/ URL; the storefront wraps it again and Cloudflare 404s the nested transform (7 products broke on 2026-10-31).",
          items: { type: "object", properties: { url: STR("Image URL.") }, required: ["url"] },
        },
        categories: {
          type: "array",
          description:
            "Category ids to assign. Pass as [{ id: 'pcat_...' }]. Replaces the existing category assignments.",
          items: { type: "object", properties: { id: STR("Category id.") }, required: ["id"] },
        },
        collection_id: STR("New collection id. Set to null to remove from collection."),
        type_id: STR("New product type id."),
        tags: {
          type: "array",
          description: "Tag ids to assign. Pass as [{ id: 'ptag_...' }].",
          items: { type: "object", properties: { id: STR("Tag id.") }, required: ["id"] },
        },
        ...physicalAndCustomsSchemaProps(),
        discountable: BOOL("Whether the product can be discounted."),
        metadata: { type: "object", description: "Metadata to merge." },
      },
      ["id"]
    ),
    sideEffects: "Publishing a product makes it live on the storefront.",
    nextSteps: ["get_product", "list_product_categories", "set_category_products"],
  },
  {
    name: "list_design_products",
    description: [
      "Which products were created FROM a design — the reverse lookup that did not exist.",
      "`create_product_from_design` writes a product↔design link and stamps `metadata.design_id`, but nothing read either direction: get_design returns no products and list_products cannot filter on metadata. Finding a design's product meant free-text searching titles, which silently misses any product whose title was edited.",
      "Use it before approving a run: approval REUSES an existing product for the design rather than creating another, so what this returns is what the approval will bless — including its price.",
    ].join("\n"),
    method: "GET",
    path: "/admin/designs/:id/products",
    pathParams: ["id"],
    inputSchema: obj(
      { id: STR("Design id, e.g. '01FAKE00750000000000000075'.") },
      ["id"]
    ),
    nextSteps: ["get_product", "get_design", "list_production_runs"],
  },
  {
    name: "relink_design_product",
    description: [
      "Point a design at an EXISTING product — the repair for a design minted onto the wrong product (#2477). Sensitive: requires confirm:true.",
      "Approval REUSES whatever product a design links to, so fix the link BEFORE approving that design's runs, or they are approved onto the wrong product.",
      "Moves three things together: the design↔product link (other linked products are unlinked), the design↔variant links, and the design's runs (`product_id`, and `approved_product_id` on runs already decided; a run `variant_id` that no longer fits is cleared).",
      "`variant_ids` REPLACES the design's variant links (all must be on `product_id`). Omit it to keep only the links already on `product_id`.",
      "🔴 A variant has ONE design. A variant another design already backs is refused unless `move_variants_from_other_designs: true` — that takes it away from the other design.",
      "Never deletes the old product, never changes prices or stock. Delete the old product yourself afterwards if it is unwanted.",
      "🔑 Pass `preview: true` first (NOT `dry_run`, which never reaches the route): it returns the plan and writes nothing.",
    ].join("\n"),
    method: "POST",
    path: "/admin/designs/:id/products/relink",
    pathParams: ["id"],
    previewPath: "/admin/designs/:id/products",
    write: true,
    sensitive: true,
    bodyParams: ["product_id", "variant_ids", "move_variants_from_other_designs", "preview"],
    inputSchema: obj(
      {
        id: STR("Design id."),
        product_id: STR("The existing product the design should point at (prod_...)."),
        variant_ids: {
          type: "array",
          description:
            "Variants of product_id this design backs. REPLACES the design's variant links. Omit to keep the ones already on product_id.",
          items: { type: "string" },
        },
        move_variants_from_other_designs: BOOL(
          "Allow taking a variant that another design backs today. Default false (refused)."
        ),
        preview: BOOL("Return the plan, write nothing. Do this first."),
      },
      ["id", "product_id"]
    ),
    sideEffects:
      "Rewrites the design's product and variant link rows and updates its runs' product/variant fields. No product, price or stock is created, changed or deleted.",
    nextSteps: ["list_design_products", "review_production_run_output", "delete_product"],
  },
  {
    name: "review_production_run_output",
    description: [
      "Decide whether what a COMPLETED production run produced is acceptable — the output review queue (#1805). Sensitive: requires confirm:true.",
      "🔑 ALWAYS pass `preview: true` first. The preview resolves which runs map to which designs, which designs ALREADY have a product and so will be skipped, and what each would be listed at — and creates nothing. Approving blind is a bulk write on the live catalogue.",
      "⚠️ `preview`, NOT `dry_run`: `dry_run` is this MCP's own flag and never reaches the route, so it returns the planned request instead of the report.",
      "Approve creates the catalogue product ONCE PER DESIGN however many of its runs are selected, and reuses the design's existing product if it has one — so a design whose product is mispriced is blessed, not corrected. Check list_design_products first.",
      "Reject records the refusal and creates nothing. A rejected run STAYS `completed`: the partner made the goods and is still owed for `produced_quantity`. A reason is required to reject.",
      "Runs with no `design_id` can only be rejected, never approved — they come back `skipped`.",
      "🔴 A partner-owned design whose partner's store is DISABLED is not minted (#2477): it comes back `failed` saying so. Choose the destination with `sales_channel_id` to approve it anyway.",
      "Answers with a PER-RUN report, not a bare success: read it rather than assuming the whole batch landed.",
    ].join("\n"),
    method: "POST",
    path: "/admin/production-runs/approvals",
    write: true,
    sensitive: true,
    bodyParams: ["run_ids", "decision", "reason", "preview", "sales_channel_id"],
    inputSchema: obj(
      {
        run_ids: {
          type: "array",
          description: "Production run ids to decide on, 1-200.",
          items: { type: "string" },
        },
        decision: STR("'approve' | 'reject'."),
        reason: STR(
          "Why the output was refused. REQUIRED to reject (unless previewing) — it is the only record the partner who made the goods can be shown."
        ),
        preview: BOOL(
          "Resolve and report what the decision would do, changing nothing. Do this first."
        ),
        sales_channel_id: STR(
          "Where a design with NO product yet is minted (sc_...). Omit it and a partner-owned design goes to the partner's own store — but only while that store is live; a disabled store comes back `failed` (#2477) rather than minting a draft nobody can sell. Pass a channel (e.g. the house store's) to choose the destination yourself. Ignored for designs that already have a product."
        ),
      },
      ["run_ids", "decision"]
    ),
    sideEffects:
      "Approve creates a product per design (reusing an existing one) and stamps approval_decision on every selected run. Reject stamps the refusal only. Neither changes run status, and neither affects payout — billing keys on `completed`.",
    nextSteps: ["list_production_runs", "list_design_products", "get_product"],
  },
  {
    name: "update_product_option",
    description: [
      "Add or remove the values a product option allows — the '33s', '60lea Colour' choices a variant is matched to. Sensitive: requires confirm:true.",
      "🔑 This is the tool that unblocks `create_product_variant`. That tool matches a variant to option values that ALREADY EXIST and core will not invent one, so a variant naming a new value cannot be created until the value is added here first.",
      "✅ ADDITIVE, not a rewrite: `add` appends and `remove` deletes. Values you do not mention are untouched, so there is no need to resend the existing list and no way to drop one by omission.",
      "🔴 `add` entries must be OBJECTS — `add: [{ value: '33s' }]`. A bare string is read as the id of an ALREADY-EXISTING value, so `add: ['33s']` fails with \"you tried to set relationship product_option_value_id: 33s, but such entity does not exist\": an error naming a relationship the caller never mentioned, which reads like a data problem rather than a shape problem.",
      "⚠️ `remove` takes option-value IDs (`optval_...`), not the value strings. Removing a value that a variant is matched to leaves that variant without its option.",
      "Find the option id under `product.options[].id` and the value ids under `product.options[].values[].id`, both from `get_product`.",
    ].join("\n"),
    method: "POST",
    // The batch endpoint is the only route core exposes for editing an
    // option's VALUES. There is no `/admin/products/:id/options/:option_id`
    // — this row pointed at one until #1907, which is why every call 404'd
    // while every registry test stayed green: they check the registry's own
    // consistency and its prose, never that the route on the other end exists.
    //
    // 🔑 The option's TITLE is a different resource entirely: the top-level
    // `/admin/product-options/:id` (see `rename_product_option`). Probed on
    // prod 2026-09-10 with a 404 control — the nested path 404s, the
    // top-level one returns 200. Reading this comment as "options cannot be
    // renamed" is how a catalogue accumulates options titled `Original`,
    // `Type` and `Default option`: 47 of them on prod today.
    path: "/admin/products/:id/options/batch",
    pathParams: ["id"],
    previewPath: "/admin/products/:id",
    write: true,
    sensitive: true,
    bodyParams: ["update"],
    inputSchema: obj(
      {
        id: STR("Product id, e.g. 'prod_...'."),
        update: {
          type: "array",
          description:
            "One entry per option being edited. Each is { product_option_id: 'opt_...', add?: [{ value: '33s' }], remove?: ['optval_...'] }. `add` entries are OBJECTS carrying the new value string; a bare string there means an existing value ID and fails. `remove` takes value IDs.",
          items: {
            type: "object",
            properties: {
              product_option_id: STR("Option id, e.g. 'opt_...'."),
              add: {
                type: "array",
                description:
                  "New values to add, each as an OBJECT: [{ value: '33s' }]. A bare string is interpreted as an existing option-value id, not as a new value.",
                items: {
                  type: "object",
                  properties: { value: STR("The new option value, e.g. '33s'.") },
                  required: ["value"],
                  additionalProperties: false,
                },
              },
              remove: {
                type: "array",
                description:
                  "Option-value IDs to delete, e.g. ['optval_...']. NOT the value strings.",
                items: { type: "string" },
              },
            },
            required: ["product_option_id"],
            additionalProperties: false,
          },
        },
      },
      ["id", "update"]
    ),
    sideEffects:
      "Adds or deletes option values in place. Adding one is inert until a variant claims it; deleting one strips that option from any variant matched to it.",
    nextSteps: ["create_product_variant", "get_product"],
  },
  {
    name: "set_variant_prices",
    description: [
      "Set the price of ONE variant in the currencies you name. Every price you do not name is KEPT, and nothing is ever deleted. Use this to price or reprice a variant, not update_product_variant, whose `prices` replaces the whole set. Sensitive: requires confirm:true.",
      "Rehearse with `preview: true` first (NOT `dry_run`, which never reaches the route): `update` shows each price before and after, `add` the new ones, `will_reconvert` the converted prices that will follow, `kept` the rest.",
      "Usually name only the currency the maker prices in, e.g. inr. The store's other currencies are then converted from it by a background job: `conversion.queued: true` means that was ASKED for, not that it is done, so read the product back a little later. Naming a currency that was converted makes it a fixed price: it stops following the rate.",
      "Bulk-quantity steps, region prices and price lists are not touched. Never invent an amount: it comes from the human or from a price they pointed at.",
    ].join("\n"),
    method: "POST",
    path: "/admin/products/:product_id/variants/:variant_id/prices",
    pathParams: ["product_id", "variant_id"],
    write: true,
    sensitive: true,
    bodyParams: ["prices", "preview"],
    inputSchema: obj(
      {
        product_id: STR("Product id, e.g. 'prod_...'."),
        variant_id: STR("Variant id, e.g. 'variant_...'."),
        prices: {
          type: "array",
          minItems: 1,
          maxItems: 50,
          description: "Only the prices to set, each currency once, e.g. [{ amount: 17500, currency_code: 'inr' }].",
          items: {
            type: "object",
            properties: {
              amount: { type: "number", description: "More than 0, in the currency's own units (17500 is ₹17,500)." },
              currency_code: { type: "string", description: "3-letter currency, e.g. 'inr'." },
            },
            required: ["amount", "currency_code"],
          },
        },
        preview: { type: "boolean", description: "true = show what would change, write nothing." },
      },
      ["product_id", "variant_id", "prices"]
    ),
    sideEffects:
      "Writes the named prices at once, live if the product is published, and asks the worker to convert them into the store's other currencies.",
    nextSteps: ["get_product"],
  },
  {
    name: "bulk_update_products",
    description: [
      "Update MANY products, their variants and their stock levels in one call. Sensitive: requires confirm:true. ALWAYS rehearse with `preview: true` first — the plan names every product and variant it would touch, with the before/after quantity at each location, and there is no undo once it fires. Use `preview`, NOT `dry_run`: `dry_run` is this surface's own flag and is intercepted before the route runs, so it returns a planned request rather than the real change set. Unlike the maintenance jobs, this tool APPLIES when neither flag is given.",
      "Returns a PER-ROW outcome: one bad id never discards the rest of the batch, so read `variants`, `products` and `warnings` rather than just the status.",
      "",
      "TARGETING — combine freely:",
      "- `products: [{ product_id, update, variants }]` for named products. Omit a product's `variants` key to mean EVERY variant of it.",
      "- `selector` for filter-based batches: `{ all: true }`, `collection_id`, `category_id`, `status`, `product_ids`. This is how 'zero the whole catalogue' is one call. `all: true` must be passed explicitly — the selector will not default to everything.",
      "- `product_update` / `variant_update` apply to everything selected; a per-row `update` wins over them.",
      "",
      "INVENTORY — `set_inventory: { quantity, ensure_managed, location_ids }`:",
      "- `quantity` is ABSOLUTE, not a delta. 0 zeroes the stock.",
      "- 🔑 `ensure_managed: true` is what makes this work on untracked variants. Medusa CANNOT turn inventory tracking on for a variant that already exists — core only ever turns it off — so a variant with `manage_inventory: false` has no inventory item and nothing to stock. With this flag the tool creates the inventory item, links it to the variant, seeds the levels, then writes the quantity. Without it, untracked variants come back `skipped` and their stock is untouched.",
      "- `location_ids` defaults to every location on the scoping sales channel.",
      "",
      "⚠️ `manage_inventory: false` is REFUSED here. Core dismisses the variant's inventory item and its levels with it, with no undo, so it is not something to do to a whole selector. Use `update_product_variant` one variant at a time.",
      "",
      "CATEGORIES & COLLECTIONS — the `selector` accepts `category_id` and `collection_id` as FILTERS to scope which products to update. You CANNOT set categories or collections via `product_update` or per-row `update` — those fields are not in the allow-list. To assign products to categories/collections in bulk, use `set_category_products` / `set_collection_products` after updating.",
      "PRICES cannot be set here: a `prices` field is refused. Use `set_variant_prices`, one variant at a time.",
      "Capped at 200 products per call.",
    ].join("\n"),
    method: "POST",
    path: "/admin/products/bulk-update",
    write: true,
    sensitive: true,
    // `preview`, NOT `dry_run`. The dispatcher consumes `dry_run` itself and
    // answers with a planned HTTP request, so the route's real per-row plan —
    // the before/after this tool's description promises — never reaches the
    // caller through that spelling (#1877). Kept in the list so an explicit
    // `dry_run: true` still fails safe rather than writing.
    bodyParams: [
      "products",
      "selector",
      "product_update",
      "variant_update",
      "set_inventory",
      "preview",
      "dry_run",
    ],
    inputSchema: obj({
      preview: {
        type: "boolean",
        description:
          "Rehearse without writing — returns the route's REAL per-row plan (every product and variant touched, with before/after quantities). Use this, not `dry_run`, which the dispatcher intercepts before the route runs. Defaults to false: omitting it APPLIES.",
      },
      products: {
        type: "array",
        description:
          "Named products. Omit a row's `variants` to target every variant of it.",
        items: {
          type: "object",
          properties: {
            product_id: STR("Product id, e.g. 'prod_...'."),
            update: {
              type: "object",
              description:
                "Product fields to change (title, subtitle, description, handle, status, material, hs_code, weight, metadata, …).",
              additionalProperties: true,
            },
            variants: {
              type: "array",
              description:
                "Specific variants only. Omit the key entirely to mean all of them.",
              items: {
                type: "object",
                properties: {
                  variant_id: STR("Variant id, e.g. 'variant_...'."),
                  update: {
                    type: "object",
                    description:
                      "Variant fields to change (title, sku, hs_code, origin_country, material, allow_backorder, weight, metadata, …).",
                    additionalProperties: true,
                  },
                },
                required: ["variant_id"],
                additionalProperties: false,
              },
            },
          },
          required: ["product_id"],
          additionalProperties: false,
        },
      },
      selector: {
        type: "object",
        description:
          "Filter-based targeting. Must narrow something; pass all: true to mean the whole catalogue.",
        properties: {
          all: BOOL("Every product in scope. Say this explicitly."),
          product_ids: { type: "array", items: { type: "string" }, description: "Specific product ids." },
          collection_id: { type: "array", items: { type: "string" }, description: "Restrict to these collections." },
          category_id: { type: "array", items: { type: "string" }, description: "Restrict to these categories." },
          status: { type: "array", items: { type: "string" }, description: "Restrict to these product statuses." },
        },
        additionalProperties: false,
      },
      product_update: {
        type: "object",
        description: "Product fields applied to every selected product.",
        additionalProperties: true,
      },
      variant_update: {
        type: "object",
        description:
          "Variant fields applied to every selected variant. manage_inventory: false is refused.",
        additionalProperties: true,
      },
      set_inventory: {
        type: "object",
        description: "Stock to write on every selected variant.",
        properties: {
          quantity: INT("Absolute on-hand quantity. NOT a delta; 0 zeroes it."),
          ensure_managed: BOOL(
            "Turn inventory tracking on where it is off, creating the inventory item, link and levels core never makes for an existing variant. Untracked variants are skipped without this."
          ),
          location_ids: {
            type: "array",
            items: { type: "string" },
            description:
              "Stock locations to write. Defaults to every location on the sales channel.",
          },
        },
        required: ["quantity"],
        additionalProperties: false,
      },
      dry_run: BOOL("Return the plan without writing. Do this first."),
    }),
    sideEffects:
      "Overwrites live catalogue fields and on-hand stock across many products at once. Enabling tracking creates inventory items and levels. Setting a quantity below a variant's reserved stock oversells open orders — the response warns, it does not block.",
    nextSteps: ["list_products", "get_product"],
  },
  // ===== Product categories (nested tree) =================================
  // Medusa's product_category model is self-referential (parent_category /
  // category_children) with a materialised path, so categories nest to any
  // depth. The admin MCP had no category CRUD tools — only the partner MCP
  // did. These mirror the partner surface but hit the Medusa built-in admin
  // routes (no store scoping).
  {
    name: "list_product_categories",
    description:
      "List product categories (paginated). Supports free-text search via q. Filter by parent_category_id to list children of a node, or pass include_descendants_tree / include_ancestors_tree to retrieve the full tree. Use is_active to see only visible categories.",
    method: "GET",
    path: "/admin/product-categories",
    queryParams: [
      "q",
      "limit",
      "offset",
      "parent_category_id",
      "is_active",
      "is_internal",
      "include_ancestors_tree",
      "include_descendants_tree",
    ],
    inputSchema: obj({
      ...PAGINATION,
      parent_category_id: STR("Filter to children of this parent category (for navigating the tree)."),
      is_active: BOOL("Filter to active/inactive categories."),
      is_internal: BOOL("Filter to internal-only categories."),
      include_ancestors_tree: BOOL("Include all ancestor categories in the response (walk up the tree)."),
      include_descendants_tree: BOOL("Include all descendant categories in the response (walk down the tree)."),
    }),
  },
  {
    name: "get_product_category",
    description:
      "Get a single product category by id. Pass include_ancestors_tree to see the full path from root, or include_descendants_tree to see all sub-categories.",
    method: "GET",
    path: "/admin/product-categories/:id",
    pathParams: ["id"],
    queryParams: ["include_ancestors_tree", "include_descendants_tree"],
    inputSchema: obj({
      id: STR("Category id."),
      include_ancestors_tree: BOOL("Include all ancestor categories (walk up to root)."),
      include_descendants_tree: BOOL("Include all descendant categories (walk down the tree)."),
    }),
  },
  {
    name: "create_product_category",
    description:
      "Create a product category. Categories can be NESTED: pass parent_category_id to make this a child of an existing category. Set is_active to true to make it visible on the storefront. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/product-categories",
    write: true,
    sensitive: true,
    bodyParams: [
      "name",
      "description",
      "handle",
      "is_active",
      "is_internal",
      "parent_category_id",
      "external_id",
      "metadata",
      "rank",
    ],
    inputSchema: obj(
      {
        name: STR("Category name (required)."),
        description: STR("Optional description."),
        handle: STR("Optional URL handle (auto-derived from name if omitted)."),
        is_active: BOOL("Whether the category is active/visible on the storefront."),
        is_internal: BOOL("Internal-only category (not shown to customers)."),
        parent_category_id: STR(
          "Parent category id for NESTING. Omit for a root-level category. Pass an existing category's id to make this a sub-category."
        ),
        external_id: STR("Optional external id for syncing with an external system."),
        metadata: { type: "object", additionalProperties: true, description: "Optional key/value metadata." },
        rank: INT("Sort rank within the parent (0 = first)."),
      },
      ["name"]
    ),
    nextSteps: ["list_product_categories", "update_product_category", "set_category_products"],
  },
  {
    name: "update_product_category",
    description:
      "Update a product category. Pass only the fields to change. To move a category in the tree, pass a new parent_category_id (or null to make it root). Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/product-categories/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    previewPath: "/admin/product-categories/:id",
    bodyParams: [
      "name",
      "description",
      "handle",
      "is_active",
      "is_internal",
      "parent_category_id",
      "external_id",
      "metadata",
      "rank",
    ],
    inputSchema: obj(
      {
        id: STR("Category id."),
        name: STR("New name."),
        description: STR("New description."),
        handle: STR("New URL handle."),
        is_active: BOOL("Active/visible on storefront."),
        is_internal: BOOL("Internal-only."),
        parent_category_id: STR(
          "New parent category id to MOVE this category in the tree. Pass null to make it root-level."
        ),
        external_id: STR("External id."),
        metadata: { type: "object", additionalProperties: true, description: "Metadata to merge." },
        rank: INT("New sort rank within the parent."),
      },
      ["id"]
    ),
  },
  {
    name: "delete_product_category",
    description:
      "Delete a product category. Cascades to child categories. Products in the category are unlinked, not deleted. Sensitive: requires confirm:true.",
    method: "DELETE",
    path: "/admin/product-categories/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    previewPath: "/admin/product-categories/:id",
    inputSchema: obj({ id: STR("Category id to delete.") }, ["id"]),
  },
  {
    name: "set_category_products",
    description:
      "Add and/or remove products from a category in one call. `add` and `remove` are arrays of product ids. A product can belong to multiple categories. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/product-categories/:id/products",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["add", "remove"],
    inputSchema: obj(
      {
        id: STR("Category id."),
        add: { type: "array", description: "Product ids to add to this category.", items: { type: "string" } },
        remove: {
          type: "array",
          description: "Product ids to remove from this category.",
          items: { type: "string" },
        },
      },
      ["id"]
    ),
  },
  // ===== Product collections ==============================================
  // Collections are FLAT merchandising groups (no nesting, unlike categories).
  // A product belongs to at most ONE collection (collection_id on the product).
  // Use categories for hierarchical organisation; use collections for
  // curated groups like "Summer Sale" or "New Arrivals".
  {
    name: "list_product_collections",
    description:
      "List product collections (paginated). Supports free-text search via q.",
    method: "GET",
    path: "/admin/collections",
    queryParams: ["q", "limit", "offset"],
    inputSchema: obj({ ...PAGINATION }),
  },
  {
    name: "get_product_collection",
    description: "Get a single product collection by id.",
    method: "GET",
    path: "/admin/collections/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Collection id.") }, ["id"]),
  },
  {
    name: "create_product_collection",
    description:
      "Create a product collection (a flat merchandising group, NOT nested). A product belongs to at most one collection. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/collections",
    write: true,
    sensitive: true,
    bodyParams: ["title", "handle", "external_id", "metadata"],
    inputSchema: obj(
      {
        title: STR("Collection title (required)."),
        handle: STR("Optional URL handle (auto-derived from title if omitted)."),
        external_id: STR("Optional external id for syncing with an external system."),
        metadata: { type: "object", additionalProperties: true, description: "Optional key/value metadata." },
      },
      ["title"]
    ),
    nextSteps: ["list_product_collections", "update_product_collection", "set_collection_products"],
  },
  {
    name: "update_product_collection",
    description: "Update a product collection. Pass only the fields to change. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/collections/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    previewPath: "/admin/collections/:id",
    bodyParams: ["title", "handle", "external_id", "metadata"],
    inputSchema: obj(
      {
        id: STR("Collection id."),
        title: STR("New title."),
        handle: STR("New URL handle."),
        external_id: STR("External id."),
        metadata: { type: "object", additionalProperties: true, description: "Metadata to merge." },
      },
      ["id"]
    ),
  },
  {
    name: "delete_product_collection",
    description:
      "Delete a product collection. Products are unlinked, not deleted. Sensitive: requires confirm:true.",
    method: "DELETE",
    path: "/admin/collections/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    previewPath: "/admin/collections/:id",
    inputSchema: obj({ id: STR("Collection id to delete.") }, ["id"]),
  },
  {
    name: "set_collection_products",
    description:
      "Add and/or remove products from a collection. `add`/`remove` are arrays of product ids. A product can belong to only ONE collection, so adding it to a new collection removes it from its previous one. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/collections/:id/products",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["add", "remove"],
    inputSchema: obj(
      {
        id: STR("Collection id."),
        add: { type: "array", description: "Product ids to add to this collection.", items: { type: "string" } },
        remove: {
          type: "array",
          description: "Product ids to remove from this collection.",
          items: { type: "string" },
        },
      },
      ["id"]
    ),
  },
  {
    name: "set_sales_channel_products",
    description:
      "Add and/or remove products from a sales channel — i.e. which storefronts can sell them. `add`/`remove` are arrays of product ids. Unlike a collection, a product can be in MANY sales channels, so adding one leaves its other channels alone. Use it to sell one product on a second partner store. 🔑 A product with managed inventory is only purchasable on a channel whose stock location holds it: check the channel's locations (list_stock_locations) before expecting checkout to work. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/sales-channels/:id/products",
    pathParams: ["id"],
    previewPath: "/admin/sales-channels/:id",
    write: true,
    sensitive: true,
    bodyParams: ["add", "remove"],
    inputSchema: obj(
      {
        id: STR("Sales channel id, e.g. 'sc_...' (a partner store's default channel from get_storefront_key / list_stores)."),
        add: { type: "array", description: "Product ids to add to this channel.", items: { type: "string" } },
        remove: {
          type: "array",
          description: "Product ids to remove from this channel. The product stays in its other channels.",
          items: { type: "string" },
        },
      },
      ["id"]
    ),
    sideEffects: "Links or unlinks the products from the sales channel; a published product appears on (or disappears from) that channel's storefront.",
    nextSteps: ["list_products", "get_product"],
  },
  // ===== Customs / HS codes ===============================================
  // Shiprocket rejects EVERY international shipment whose lines lack an HSN,
  // and the manual fix is one variant at a time. These two make it a bulk job.
  {
    name: "list_missing_hs_codes",
    description:
      "List catalogue items that have NO HS/HSN customs code at any level and would therefore fail an international shipping label. Each row carries the product title, description, material, type and categories so you can propose an accurate code, plus `suggested_target` telling you exactly which level and id to write it to. Read-only.",
    method: "GET",
    path: "/admin/customs/hs-codes/missing",
    queryParams: ["limit", "offset"],
    inputSchema: obj({
      limit: { type: "integer", description: "Max products to scan (default 50, max 200)." },
      offset: { type: "integer", description: "Pagination offset over products." },
    }),
    nextSteps: ["bulk_set_hs_codes"],
  },
  {
    name: "list_shawls_to_review",
    description:
      "Shawl-like products (by title or HSN 6117/6214) that are charged 18% GST because their price is over 2,500 rupees a piece and nobody at JYT has marked them handmade. Dearest first, with what the partner says (`partner_says`). Read only. A machine-made shawl belongs at 18%: being on this list does not mean a product is handmade.",
    method: "GET",
    path: "/admin/handmade-shawls",
    queryParams: ["limit", "offset"],
    inputSchema: obj({
      limit: INT("Max products (default 20, max 200)."),
      offset: INT("Pagination offset."),
    }),
    nextSteps: ["get_product_handmade_shawl", "set_product_handmade_shawl"],
  },
  {
    name: "get_product_handmade_shawl",
    description:
      "Whether JYT marked this product as a handmade shawl (GST 5% at any price), who did and why, and what the partner says. Read.",
    method: "GET",
    path: "/admin/products/:id/handmade-shawl",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Product id, e.g. 'prod_...'.") }, ["id"]),
    nextSteps: ["set_product_handmade_shawl"],
  },
  {
    name: "set_product_handmade_shawl",
    description:
      "Set or remove JYT's 'handmade shawl' mark on one product. SET = 5% GST at any price instead of 18% over 2,500 rupees. NEVER set it from the title, the HSN or the partner's word alone: a person at JYT must have said this product is made by hand. Refused unless the product's HSN is 6117 or 6214. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/products/:id/handmade-shawl",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["handmade", "note"],
    inputSchema: obj(
      {
        id: STR("Product id, e.g. 'prod_...'."),
        handmade: { type: "boolean", description: "true = handmade shawl, 5% GST. false = remove the mark." },
        note: STR("How JYT knows, in the person's own words."),
      },
      ["id", "handmade"]
    ),
    sideEffects:
      "New quotes, carts and order edits use the new rate. Orders already placed keep the GST they were charged, and issued invoices do not change.",
    nextSteps: ["list_shawls_to_review"],
  },
  {
    name: "bulk_set_hs_codes",
    description: [
      "Assign HS/HSN customs codes to many catalogue items in one call. Sensitive: requires confirm:true. Use dry_run first to review the batch. Returns a PER-ROW outcome — a bad id never discards the rest of the batch, so read `results`, not just the status.",
      "",
      "WHERE to write a code matters: a label reads the levels in a fixed order (variant → the variant's inventory item → the product), so a code written at the wrong level is invisible to it.",
      "- Variant manages its own inventory → write at `inventory_item`.",
      "- Product HAS variants but none of them manage inventory → write at `product`. The code then covers every sibling variant at once; writing per-variant there means N rows to maintain and N chances for one to drift.",
      "- Write at `variant` only when one specific variant genuinely differs from its siblings.",
      "`list_missing_hs_codes` already computes this for you as `suggested_target` — prefer it over deciding yourself.",
      "",
      "NEVER guess a code from an id or a SKU. Classify from the product title, description, material and category. If those don't identify the goods well enough, say so and ask — this is a customs declaration, and a wrong one is a misdeclaration.",
    ].join("\n"),
    method: "POST",
    path: "/admin/customs/hs-codes",
    write: true,
    sensitive: true,
    bodyParams: ["assignments"],
    inputSchema: obj(
      {
        assignments: {
          type: "array",
          description: "The codes to write (max 200 per call).",
          items: {
            type: "object",
            properties: {
              level: {
                type: "string",
                enum: ["variant", "inventory_item", "product"],
                description: "Which catalogue level to write the code to.",
              },
              id: STR("Id of the variant / inventory item / product."),
              hs_code: STR(
                "The HS/HSN code. 6 digits internationally; India's HSN runs to 8 and some tariff lines to 10."
              ),
              origin_country: STR("Optional ISO-2 country of manufacture."),
              material: STR("Optional material description for customs."),
            },
            required: ["level", "id", "hs_code"],
            additionalProperties: false,
          },
        },
      },
      ["assignments"]
    ),
    sideEffects:
      "Writes customs codes onto live catalogue records. Labels resolve HSN from the DB at generation time, so this immediately affects EXISTING orders too — no backfill needed.",
  },
  {
    name: "create_product_variant",
    description:
      "Add a NEW variant to an existing product (title, options, prices, sku, inventory flags). Sensitive: requires confirm:true. " +
      "Use this when a product needs another colourway/count/size — `create_product` makes a whole new product, and `update_product_variant` can only change one that already exists. " +
      "🔑 `options` must name values the product's options ALREADY have: core matches the variant to existing option values and will not invent one, so add the value to the product option first if it is new. " +
      "🔴 Pass `manage_inventory: false` EXPLICITLY for a variant a partner supplies. Core defaults it to TRUE, so omitting the flag does NOT leave it off — and a tracked variant with no stock is refused at checkout, where its untracked siblings sell freely. An inventory order line naming the variant is what creates its inventory item at our end.",
    method: "POST",
    path: "/admin/products/:product_id/variants",
    pathParams: ["product_id"],
    previewPath: "/admin/products/:product_id",
    write: true,
    sensitive: true,
    bodyParams: [
      "title",
      "sku",
      "options",
      "prices",
      "manage_inventory",
      "allow_backorder",
      "variant_rank",
      "metadata",
      ...PHYSICAL_AND_CUSTOMS_BODY_PARAMS,
    ],
    inputSchema: obj(
      {
        product_id: STR("Product to add the variant to, e.g. 'prod_...'."),
        title: STR("Variant title, e.g. '33s Kala Cotton'."),
        sku: STR("Optional SKU."),
        options: {
          type: "object",
          description:
            "Option values for this variant, keyed by OPTION TITLE — e.g. { \'HandSpun HandWoven\': \'33s\' }. Each value must already exist on that product option.",
        },
        prices: {
          type: "array",
          description:
            "Prices per currency, e.g. [{ amount: 165, currency_code: \'inr\' }]. REQUIRED by core even when the variant has no price: send [] rather than omitting the key, or the call is refused with \"Field 'prices' is required\". A variant with no price cannot be sold, but can still be ordered on an inventory order (the line carries its own price).",
          items: {
            type: "object",
            properties: {
              amount: { type: "number", description: "Price amount." },
              currency_code: { type: "string", description: "ISO currency, e.g. 'inr'." },
            },
            required: ["amount", "currency_code"],
          },
        },
        ...physicalAndCustomsSchemaProps(),
        manage_inventory: BOOL(
          "Track stock for this variant. Leave false/unset for partner-supplied goods."
        ),
        allow_backorder: BOOL("Allow ordering beyond stock."),
        variant_rank: { type: "number", description: "Display order among the product's variants." },
        metadata: { type: "object", description: "Optional key/value metadata." },
      },
      ["product_id", "title"]
    ),
  },
  {
    name: "rename_product_option",
    description: [
      "Rename a product option — the AXIS a variant varies along ('Fabric', 'Colour', 'Size'). Sensitive: requires confirm:true.",
      "🔑 A DIFFERENT resource from the option's values. `update_product_option` edits which values an option allows, via `/admin/products/:id/options/batch`; this edits the option itself, via the top-level `/admin/product-options/:id`. The nested `/admin/products/:id/options/:option_id` does NOT exist and 404s.",
      "🔴 CHECK `is_exclusive` FIRST, with get_product_option. An option with `is_exclusive: false` is SHARED across products, and renaming it renames it on every one of them — silently, with no indication in the response that more than one product changed. On prod today 114 options are exclusive and 1 is shared, so the odds say safe and the exception says catastrophic.",
      "Why this matters: a design auto-minted into a product gets one option titled after the garment ('Original', 'Type', 'Default option') whose only value is the product's own name. That is not an axis, so no second variant can be hung off it until the option is renamed to something real.",
      "⚠️ Renaming does NOT update variants' option VALUES. After renaming, a variant update that sets `options` must key on the NEW title.",
    ].join("\n"),
    method: "POST",
    path: "/admin/product-options/:id",
    pathParams: ["id"],
    previewPath: "/admin/product-options/:id",
    write: true,
    sensitive: true,
    bodyParams: ["title"],
    inputSchema: obj(
      {
        id: STR("Product option id, e.g. 'opt_...'. From `product.options[].id` via get_product."),
        title: STR("The new option title, e.g. 'Fabric', 'Colour', 'Size'."),
      },
      ["id", "title"]
    ),
  },
  {
    name: "get_product_option",
    description:
      "Get a single product option — its title, its values, and crucially `is_exclusive`. Read. 🔴 Call this before `rename_product_option`: `is_exclusive: false` means the option is SHARED and renaming it changes every product that uses it.",
    method: "GET",
    path: "/admin/product-options/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Product option id, e.g. 'opt_...'.") }, ["id"]),
  },
  {
    name: "update_product_variant",
    description: [
      "Update a single product variant (sku, title, customs fields, inventory flags, prices). Sensitive: requires confirm:true. For filling HS codes across many items use bulk_set_hs_codes instead.",
      "🔴 To change a price use set_variant_prices: it keeps the others and converts the store's other currencies. `prices` here does neither.",
      "🔴🔴 `prices` REPLACES THE WHOLE SET. A currency you leave out is DELETED, not left alone — this is the save that hard-deleted 11 price rows in one request. To change ONE currency, read the variant with get_product first and re-send EVERY price you intend to keep. Omit `prices` entirely and the set is untouched; that is the safe call when you only mean to rename or re-measure something.",
      "⚠️ A variant with no price cannot be sold: it renders a dead buy button rather than an error. `prices: []` on a live variant is how a product goes quietly unbuyable.",
    ].join("\n"),
    method: "POST",
    path: "/admin/products/:product_id/variants/:id",
    pathParams: ["product_id", "id"],
    previewPath: "/admin/products/:product_id/variants/:id",
    write: true,
    sensitive: true,
    bodyParams: [
      "title",
      "sku",
      "manage_inventory",
      "allow_backorder",
      "metadata",
      // Core's UpdateProductVariant validator accepts all of these; they were
      // simply never advertised, and the dispatcher drops unlisted keys in
      // silence. `weight` in particular blocked every freight quote.
      //
      // `prices` is the same omission with a sharper edge: there was NO tool
      // that could price an EXISTING variant (create_product_variant takes
      // prices but only mints new ones), so a variant shipped unpriced stayed
      // unbuyable and no amount of MCP could fix it. Found on a live one —
      // HandWoven Linen "Linen 40 lea", a weave a customer could select and
      // then not buy.
      "prices",
      ...PHYSICAL_AND_CUSTOMS_BODY_PARAMS,
    ],
    inputSchema: obj(
      {
        product_id: STR("Product id, e.g. 'prod_...'."),
        id: STR("Variant id, e.g. 'variant_...'."),
        title: STR("New variant title."),
        sku: STR("New SKU."),
        prices: {
          type: "array",
          description:
            "🔴 THE REPLACEMENT SET, not a patch. Every currency you want the variant to keep must be in this array — anything omitted is deleted. Omit the field entirely to leave prices alone. e.g. [{ amount: 700, currency_code: 'inr' }].",
          items: {
            type: "object",
            properties: {
              amount: { type: "number", description: "Price amount, in the currency's own units." },
              currency_code: { type: "string", description: "ISO currency, e.g. 'inr'." },
            },
            required: ["amount", "currency_code"],
          },
        },
        ...physicalAndCustomsSchemaProps(),
        manage_inventory: { type: "boolean", description: "Track stock for this variant." },
        allow_backorder: { type: "boolean", description: "Allow ordering beyond stock." },
        metadata: { type: "object", description: "Metadata to merge." },
      },
      ["product_id", "id"]
    ),
  },
  {
    name: "update_customer",
    description:
      "Update a customer's profile (name, email, phone, company, metadata). Sensitive: requires confirm:true. Use dry_run to see the current customer first. " +
      "Buyer type (#2949): set metadata { customer_type: 'business' | 'individual', company_name, gstin } to record whether this buyer is a business. A production run sent straight to a BUSINESS buyer books on the B2B courier lane, and its gstin is the consignee GST for a Delhivery B2B to-pay booking; an individual (or a buyer with no customer_type) goes by weight. The order's own metadata.customer_type wins over the customer's. Metadata is merged; send a key as '' to remove it.",
    method: "POST",
    path: "/admin/customers/:id",
    pathParams: ["id"],
    previewPath: "/admin/customers/:id",
    write: true,
    sensitive: true,
    bodyParams: ["first_name", "last_name", "email", "phone", "company_name", "metadata"],
    inputSchema: obj(
      {
        id: STR("Customer id, e.g. 'cus_...'."),
        first_name: STR("First name."),
        last_name: STR("Last name."),
        email: STR("Email address."),
        phone: STR("Phone number."),
        company_name: STR("Company name."),
        metadata: {
          type: "object",
          description:
            "Metadata to merge. Buyer type keys: customer_type ('business' | 'individual'), company_name, gstin (15-character GSTIN).",
        },
      },
      ["id"]
    ),
  },

  // ===== Partner ops (#843): inspect + act on a partner's sub-resources ===
  // These wrap ALREADY-EXISTING /admin/partners/:id/* routes — no new backend
  // surface, just registry rows exposing what admins can already do via the
  // partner detail page as chat-invokable tools (read + write).
  {
    name: "list_partner_tasks",
    description: "List all tasks assigned to a partner.",
    method: "GET",
    path: "/admin/partners/:id/tasks",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
  },
  {
    name: "get_partner_task",
    description: "Get a single task assigned to a partner by task id.",
    method: "GET",
    path: "/admin/partners/:id/tasks/:taskId",
    pathParams: ["id", "taskId"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        taskId: STR("Task id, e.g. 'task_...'."),
      },
      ["id", "taskId"]
    ),
  },
  {
    name: "list_partner_feedbacks",
    description: "List feedback entries linked to a partner.",
    method: "GET",
    path: "/admin/partners/:id/feedbacks",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
  },
  {
    name: "list_partner_people",
    description: "List persons (contacts) linked to a partner.",
    method: "GET",
    path: "/admin/partners/:id/people",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
  },
  {
    name: "get_partner_fees",
    description:
      "Get a partner's transaction-fee (commission) ledger and roll-up summary (totals, by-status, by-currency).",
    method: "GET",
    path: "/admin/partners/:id/fees",
    pathParams: ["id"],
    queryParams: ["limit", "offset", "status"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        limit: { type: "integer", description: "Max results (default 50)." },
        offset: { type: "integer", description: "Pagination offset." },
        status: STR("Optional fee status filter."),
      },
      ["id"]
    ),
  },
  {
    name: "get_partner_subscription",
    description: "Get a partner's subscriptions (with plan and payments) plus the list of active plans.",
    method: "GET",
    path: "/admin/partners/:id/subscription",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
  },

  // ---- Partner ops writes -------------------------------------------------
  {
    name: "create_partner_task",
    description:
      "Create a new task and assign it to a partner. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/tasks",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: [
      "title",
      "description",
      "status",
      "priority",
      "start_date",
      "end_date",
      "estimated_cost",
      "cost_currency",
      "cost_type",
      "metadata",
      "production_run_id",
    ],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        title: STR("Task title (required)."),
        description: STR("Task description."),
        status: STR("Task status."),
        priority: STR("Task priority: 'low' | 'medium' | 'high'."),
        start_date: STR("Start date (ISO string)."),
        end_date: STR("Due date (ISO string)."),
        estimated_cost: { type: "number", description: "Estimated cost, set at creation." },
        cost_currency: STR("Currency code for estimated/actual cost."),
        cost_type: STR("'per_unit' | 'total'."),
        metadata: { type: "object", description: "Optional key/value metadata." },
        production_run_id: STR(
          "Optional production run this task is done for (e.g. a photo shoot for a run). Any partner's run. The task stays a partner task: it does not decide when the run completes, and completing or cancelling the run leaves it alone."
        ),
      },
      ["id", "title"]
    ),
    sideEffects: "Creates and assigns a new task to the partner.",
    nextSteps: ["get_partner_task", "update_partner_task"],
  },
  {
    name: "update_partner_task",
    description:
      "Update a task assigned to a partner (title/description/status/priority/dates/cost fields). Sensitive: requires confirm:true. Use dry_run to see the current task first.",
    method: "PATCH",
    path: "/admin/partners/:id/tasks/:taskId",
    pathParams: ["id", "taskId"],
    previewPath: "/admin/partners/:id/tasks/:taskId",
    write: true,
    sensitive: true,
    bodyParams: [
      "title",
      "description",
      "status",
      "priority",
      "start_date",
      "end_date",
      "estimated_cost",
      "actual_cost",
      "cost_currency",
      "cost_type",
      "metadata",
      "production_run_id",
    ],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        taskId: STR("Task id, e.g. 'task_...'."),
        title: STR("New title."),
        description: STR("New description."),
        status: STR("New status."),
        priority: STR("New priority: 'low' | 'medium' | 'high'."),
        start_date: STR("New start date (ISO string)."),
        end_date: STR("New due date (ISO string)."),
        estimated_cost: { type: "number", description: "New estimated cost." },
        actual_cost: { type: "number", description: "New actual cost (recorded at finish)." },
        cost_currency: STR("Currency code for cost fields."),
        cost_type: STR("'per_unit' | 'total'."),
        metadata: { type: "object", description: "Metadata to merge." },
        production_run_id: {
          type: ["string", "null"],
          description: "Production run this task is done for; null detaches it.",
        },
      },
      ["id", "taskId"]
    ),
  },
  {
    name: "create_partner_feedback",
    description:
      "Create a feedback entry linked to a partner. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/feedbacks",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: [
      "rating",
      "comment",
      "status",
      "submitted_by",
      "submitted_at",
      "reviewed_by",
      "reviewed_at",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        rating: STR("'one' | 'two' | 'three' | 'four' | 'five' (required)."),
        comment: STR("Feedback comment."),
        status: STR("'pending' | 'reviewed' | 'resolved' (required)."),
        submitted_by: STR("Who submitted the feedback (required)."),
        submitted_at: STR("Submission timestamp (ISO string, required)."),
        reviewed_by: STR("Who reviewed the feedback."),
        reviewed_at: STR("Review timestamp (ISO string)."),
        metadata: { type: "object", description: "Optional key/value metadata." },
      },
      ["id", "rating", "status", "submitted_by", "submitted_at"]
    ),
    sideEffects: "Creates a feedback record linked to the partner.",
  },
  {
    name: "link_partner_people",
    description:
      "Link existing persons (contacts) to a partner by id. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/people",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["person_ids"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        person_ids: {
          type: "array",
          items: { type: "string" },
          description: "Person ids to link to the partner (required, non-empty).",
        },
      },
      ["id", "person_ids"]
    ),
    sideEffects: "Links the given persons to the partner as contacts.",
  },
  {
    /**
     * #2480 follow-up. `link_partner_people` links EXISTING persons and nothing
     * could create one — adding Devdaru's 11 tailors on 2026-11-01 had to go
     * round the agent surface to the raw API.
     */
    name: "create_person",
    description:
      "Create a person (an artisan, tailor, weaver or contact in the people directory). first_name, last_name and email are REQUIRED by the route — for an artisan with no surname or email the convention is last_name '-' and a placeholder email such as '<first>.<partner>@jaalyantra.com', with metadata.email_is_placeholder: true. Email must be unique. Sensitive: requires confirm:true.\nUsually followed by: link_partner_people (to put them under a partner), add_person_types (to give them a role).",
    method: "POST",
    path: "/admin/persons",
    write: true,
    sensitive: true,
    bodyParams: ["first_name", "last_name", "email", "date_of_birth", "state", "metadata"],
    inputSchema: obj(
      {
        first_name: STR("First name (required)."),
        last_name: STR("Last name (required). '-' when there is none."),
        email: STR("Email (required, unique). A placeholder is allowed — flag it in metadata."),
        date_of_birth: STR("Optional date of birth, YYYY-MM-DD."),
        state: {
          type: "string",
          enum: ["Onboarding", "Onboarding Finished", "Stalled", "Conflicted"],
          description: "Lifecycle state. Defaults to Onboarding.",
        },
        metadata: { type: "object", description: "Optional key/value metadata (e.g. email_is_placeholder, work)." },
      },
      ["first_name", "last_name", "email"]
    ),
    sideEffects: "Creates a person row. Links it to nothing and sends no message.",
  },
  {
    name: "list_person_types",
    description:
      "List the person types (roles) that exist platform-wide — Tailor, Embroidery, Self Help Group Weaver, Designer… — with their ids, for add_person_types.",
    method: "GET",
    path: "/admin/persontypes",
    queryParams: ["limit", "offset", "q"],
    inputSchema: obj({
      limit: { type: "integer", description: "Max results (default 20)." },
      offset: { type: "integer", description: "Pagination offset." },
      q: STR("Free-text search filter."),
    }),
  },
  {
    name: "add_person_types",
    description:
      "Give a person one or more roles (person types), by id from list_person_types. ADDS to the roles they already have; it does not replace them. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/persons/:id/types",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["personTypeIds"],
    inputSchema: obj(
      {
        id: STR("Person id."),
        personTypeIds: {
          type: "array",
          items: { type: "string" },
          description: "Person type ids to add (required, non-empty).",
        },
      },
      ["id", "personTypeIds"]
    ),
    sideEffects: "Links the person to the given person types. Existing roles are kept.",
  },
  {
    name: "create_partner_subscription",
    description:
      "Assign a subscription plan to a partner (admin can comp/trial via skip_payment). Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/subscription",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["plan_id", "payment_provider", "skip_payment", "notes"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        plan_id: STR("Plan id to assign (required)."),
        payment_provider: STR("Payment provider, e.g. 'manual' (defaults to 'manual')."),
        skip_payment: {
          type: "boolean",
          description: "If true and the plan has a cost, record a manual comp/trial payment instead of requiring real payment.",
        },
        notes: STR("Optional admin notes, recorded on the payment/metadata."),
      },
      ["id", "plan_id"]
    ),
    sideEffects: "Creates an active subscription for the partner, optionally recording a manual payment.",
  },

  // ===== Partner ops (#843 tier 3): CRUD parity + admins/comms/artisan ===
  // Round 2 of partner coverage: the core partner record (create/update/
  // delete), task-assign, person-types, unlinking contacts, partner-admin
  // user management, WhatsApp connect/disconnect, the email-verification
  // bypass, and the artisan product approve/reject/proposal trio. Same
  // wrap-an-existing-route pattern as the #1164 tier.
  {
    name: "create_partner",
    description:
      "Create a new partner (seller/manufacturer/individual/designer). 🔑 MAKER = set partner.accepts_partner_work (and dropship_listed). PRODUCER = pass `plan` with a plan whose features carry producer:true (Growth); producer tools are gated by the plan. The plan id is checked before anything is created. WITH `admin`: registers real auth credentials for that admin and EMAILS them a temp password. WITHOUT `admin`: creates the partner only, with no login and no email. Use that for a supplier we only buy from; add_partner_admin can invite someone to the portal later. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners",
    write: true,
    sensitive: true,
    bodyParams: ["partner", "admin", "plan"],
    inputSchema: obj(
      {
        partner: {
          type: "object",
          description: "Partner data: { name (required), handle, logo, status, is_verified, workspace_type }.",
          properties: {
            name: STR("Partner name (required)."),
            handle: STR(
              "Unique handle. Omitted/blank derives one as partner_<name-slug> (suffixed -2, -3, … if taken); an explicit handle that already exists is a 422."
            ),
            logo: STR("Logo URL."),
            status: STR("'active' | 'inactive' | 'pending' (defaults to 'pending')."),
            is_verified: { type: "boolean", description: "Verification flag (defaults to false)." },
            workspace_type: STR("'seller' | 'manufacturer' | 'individual' | 'designer' (defaults to 'manufacturer')."),
            accepts_partner_work: { type: "boolean", description: "Maker: producers can find them and send estimate requests (#2753). Omit to leave undecided (counts as on once they have a rate)." },
            dropship_listed: { type: "boolean", description: "Maker: sellers can find them in the drop-ship maker directory (defaults to true). false hides them." },
          },
          required: ["name"],
        },
        plan: {
          type: "object",
          description: "Optional. PRODUCER: start a subscription on this plan (a plan with features.producer true). Get plan ids from GET /admin/partners/:id/subscription's `plans`.",
          properties: {
            plan_id: STR("Plan id (required)."),
            skip_payment: { type: "boolean", description: "Comp the first month: records a manual paid payment instead of asking the partner to pay." },
            notes: STR("Admin note stored on the subscription."),
          },
          required: ["plan_id"],
        },
        admin: {
          type: "object",
          description: "Optional primary admin: { email, first_name, last_name (required), phone, role }. Sending it emails that address a temp password. Omit it for a partner nobody signs in to.",
          properties: {
            email: STR("Admin email (required)."),
            first_name: STR("Admin first name (required)."),
            last_name: STR("Admin last name (required)."),
            phone: STR("Admin phone number."),
            role: STR("'owner' | 'admin' | 'manager' (defaults to 'owner')."),
          },
          required: ["email", "first_name", "last_name"],
        },
      },
      ["partner"]
    ),
    sideEffects: "Creates the partner record. With `plan`: starts a subscription on it (and records a manual payment when skip_payment). Only when `admin` is sent: registers an auth identity for the admin and emails a temp password.",
    nextSteps: ["get_partner", "add_partner_admin"],
  },
  {
    name: "update_partner",
    description:
      "Update a partner's profile (name, handle, logo, status, verification, workspace type, maker switches accepts_partner_work / dropship_listed, onboarded_by_jyt, metadata). To make a partner a PRODUCER, use create_partner_subscription with a producer plan. Sensitive: requires confirm:true. Use dry_run to see the current partner first.",
    method: "PUT",
    path: "/admin/partners/:id",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id",
    write: true,
    sensitive: true,
    bodyParams: [
      "name",
      "handle",
      "logo",
      "status",
      "is_verified",
      "is_public",
      "workspace_type",
      "accepts_partner_work",
      "dropship_listed",
      "onboarded_by_jyt",
      "materials_on_account",
      "materials_on_account_limit",
      "materials_on_account_unlimited",
      "payout_retention_bps",
      "tax_id",
      "tax_id_type",
      "country_code",
      "currency_code",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        name: STR("New name. Use the LEGAL entity name — this is what invoices and shipping labels carry."),
        handle: STR("New handle. Safe to change while the partner has no storefront_domain/custom_domain; a live storefront URL depends on it."),
        logo: STR("New logo URL."),
        status: STR("New status: 'active' | 'inactive' | 'pending'."),
        is_verified: { type: "boolean", description: "New verification flag." },
        is_public: { type: "boolean", description: "Show this partner's public page on the shop (/partners/<handle>): what they make, pieces made, team roles (counts, never names), measured energy. Off by default. 🔑 Turn on only when the partner agreed to be shown (#2444)." },
        accepts_partner_work: { type: "boolean", description: "Maker: producers can find them and send estimate requests (#2753). false = explicitly off." },
        dropship_listed: { type: "boolean", description: "Maker: sellers can find them in the drop-ship maker directory (defaults to true). false hides them." },
        onboarded_by_jyt: { type: "boolean", description: "JYT brought this partner onto the platform (defaults to true — founder 2026-12-08: every current partner is). Set false only for a partner who joined on their own. Recorded for the seller terms' 15% on JYT-onboarded makers; changes no fee by itself (#2732)." },
        materials_on_account: { type: "boolean", description: "TRUSTED partner (#2990): may attach JYT's own material to a design at once, without paying first. The bill line is still made ('on account'); it is never free. Off by default. Does nothing until materials_on_account_limit is set or materials_on_account_unlimited is true." },
        materials_on_account_limit: { type: "number", description: "The most this partner may owe on account for JYT materials at one time, in INR (#2990). null = no limit decided, and on-account attaches are refused until one is set (or materials_on_account_unlimited is true)." },
        payout_retention_bps: { type: ["integer", "null"], description: "Share of each run payout HELD until quality is known, in basis points (1500 = 15%) (#3095). null = the policy default (15% for every maker until staff mark them trusted); 0 = trusted, nothing held. Whole number 0–10000. Only when the founder or staff decide a maker is trusted." },
        materials_on_account_unlimited: { type: "boolean", description: "Staff's explicit choice that this partner has NO on-account limit for JYT materials (#2990). Off by default. Not the same as a null limit, which is refused. Only set when the founder asks; the bill line is still made, never free." },
        workspace_type: STR("New workspace type: 'seller' | 'manufacturer' | 'individual' | 'designer'. 🔑 Do NOT 'correct' this to describe what a partner does — the enum conflates 'sells direct' with 'handles physical goods', which are independent (#2061/#2067)."),
        tax_id: STR(
          "The partner's own tax registration number — a GSTIN in India. 🔴 Load-bearing for compliance, NOT decoration: while it is null, invoice and label generation falls back to the PLATFORM's tax ID (#348), so every document raised for this partner silently carries OUR registration instead of theirs. Send tax_id_type with it."
        ),
        tax_id_type: STR(
          "What kind of number tax_id is: 'GSTIN' | 'VAT' | 'PAN'. Send it alongside tax_id — a bare number cannot be validated or printed correctly without knowing what it is."
        ),
        country_code: STR(
          "The partner's home country, ISO-3166 alpha-2 upper case, e.g. 'IN', 'DE'."
        ),
        currency_code: STR(
          "The partner's currency, ISO-4217 lower case, e.g. 'inr', 'eur'."
        ),
        metadata: { type: "object", description: "Metadata to merge." },
      },
      ["id"]
    ),
  },
  {
    name: "disable_partner",
    description:
      "Disable a partner WITHOUT deleting them: detach their storefront domain(s) (provider domain + our DNS) and set status to 'inactive', so the storefront goes dark. Reversible — products, orders, admins and the hosting project all survive, and the partner can be re-enabled by setting status back to 'active' via update_partner. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/disable",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id",
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Partner id to disable, e.g. 'partner_...'.") }, ["id"]),
    sideEffects:
      "Detaches the partner's storefront subdomain and custom domain from the hosting provider, removes our DNS record, clears the storefront domain columns, and sets status='inactive'. Does NOT delete products, orders, admins or the hosting project.",
    nextSteps: ["get_partner", "update_partner"],
  },
  {
    name: "delete_partner",
    description:
      "Permanently delete a partner. PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, and is only available when ADMIN_MCP_ENABLE_DANGEROUS is enabled. Always dry_run first.",
    method: "DELETE",
    path: "/admin/partners/:id",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id",
    write: true,
    dangerous: true,
    inputSchema: obj({ id: STR("Partner id to delete, e.g. 'partner_...'.") }, ["id"]),
    sideEffects: "Irreversibly removes the partner and its admin/auth records.",
  },
  {
    name: "assign_partner_task",
    description:
      "Assign an existing task to a partner (notifies the partner and starts the assignment workflow). Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/tasks/:taskId/assign",
    pathParams: ["id", "taskId"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        taskId: STR("Task id, e.g. 'task_...'."),
      },
      ["id", "taskId"]
    ),
    sideEffects: "Links the task to the partner and notifies them; starts the assignment/acceptance workflow.",
  },
  {
    name: "list_partner_person_types",
    description: "List the person types (roles/categories) linked to a partner.",
    method: "GET",
    path: "/admin/partners/:id/person-types",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
  },
  {
    name: "set_partner_person_types",
    description:
      "Set (replace) the person types linked to a partner. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/person-types",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["person_type_ids"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        person_type_ids: {
          type: "array",
          items: { type: "string" },
          description: "Person type ids to set on the partner (required; replaces the existing set).",
        },
      },
      ["id", "person_type_ids"]
    ),
    sideEffects: "Replaces the partner's full set of linked person types.",
  },
  {
    name: "unlink_partner_people",
    description:
      "Unlink persons (contacts) from a partner. Sensitive: requires confirm:true.",
    method: "DELETE",
    path: "/admin/partners/:id/people",
    pathParams: ["id"],
    write: true,
    bodyParams: ["person_ids"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        person_ids: {
          type: "array",
          items: { type: "string" },
          description: "Person ids to unlink from the partner (required, non-empty).",
        },
      },
      ["id", "person_ids"]
    ),
    sideEffects: "Removes the contact link between the given persons and the partner.",
  },
  {
    name: "list_partner_admins",
    description:
      "List the admin users (owner/admin/manager) belonging to a partner, each with `last_login` (last sign-in), `last_active_at` (last use of the partner app, recorded at most every 10 minutes) and `last_active_client` ('web' | 'android' | 'ios' | null). null means NOT SEEN SINCE TRACKING BEGAN on 2026-12-23, NOT necessarily never: a partner who last opened the app before that day reads null. A WhatsApp-link sign-in is recorded against one login of the partner, not a named person.",
    method: "GET",
    path: "/admin/partners/:id/admins",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
  },
  {
    name: "add_partner_admin",
    description:
      "Add a new admin user to an existing partner. Registers auth credentials and emails them a temp password. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/admins",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id/admins",
    write: true,
    sensitive: true,
    bodyParams: ["email", "first_name", "last_name", "phone", "role"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        email: STR("Admin email (required)."),
        first_name: STR("Admin first name (required)."),
        last_name: STR("Admin last name (required). Send an empty string \"\" when the person has no surname — never invent one."),
        phone: STR("Admin phone number."),
        role: STR("'owner' | 'admin' | 'manager' (defaults to 'admin')."),
      },
      ["id", "email", "first_name", "last_name"]
    ),
    sideEffects: "Creates an auth identity for the new admin and emails a temp password.",
    nextSteps: ["list_partner_admins", "update_partner_admin"],
  },
  {
    name: "update_partner_admin",
    description:
      "Update a partner admin's profile (name, phone, role, preferred language, active flag). Sensitive: requires confirm:true. Use dry_run to see the partner's admins first.",
    method: "PATCH",
    path: "/admin/partners/:id/admins/:adminId",
    pathParams: ["id", "adminId"],
    previewPath: "/admin/partners/:id/admins",
    write: true,
    sensitive: true,
    bodyParams: ["first_name", "last_name", "phone", "role", "preferred_language", "is_active"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        adminId: STR("Partner admin id to update."),
        first_name: STR("New first name."),
        last_name: STR("New last name."),
        phone: STR("New phone number."),
        role: STR("New role: 'owner' | 'admin' | 'manager'."),
        preferred_language: STR("New preferred language code."),
        is_active: { type: "boolean", description: "Whether the admin account is active." },
      },
      ["id", "adminId"]
    ),
  },
  {
    name: "connect_partner_whatsapp",
    description:
      "Set a partner's WhatsApp number and send the welcome template to start onboarding. Sensitive: requires confirm:true. Pass use_prose:true to send the PROSE carrier for this one call — a sentence written for this partner instead of the fixed welcome — which is how the carrier gets tested on a real number without flipping it on for every new partner. 🔴 REFUSED (409, naming the holder) when ANOTHER partner already has this number — one number belongs to one partner (#2350: Tankaprint was once connected to Chikankala boutique's number and its job alerts went there). Before connecting, compare with list_partner_admins phones and the partner's existing conversation; if they disagree, ask — a message to the wrong phone cannot be recalled.",
    method: "POST",
    path: "/admin/partners/:id/whatsapp-verify",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["phone", "use_prose"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        phone: STR("WhatsApp number with country code, e.g. '919876543210' (required)."),
        use_prose: BOOL(
          "Force the prose carrier (jyt_partner_message_v1) for this send. Cannot opt OUT of a rollout that is already on."
        ),
      },
      ["id", "phone"]
    ),
    sideEffects: "Sends a WhatsApp welcome template to the partner and records the conversation.",
  },
  {
    name: "disconnect_partner_whatsapp",
    description: "Disconnect WhatsApp from a partner. Sensitive: requires confirm:true.",
    method: "DELETE",
    path: "/admin/partners/:id/whatsapp-verify",
    pathParams: ["id"],
    write: true,
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
    sideEffects: "Clears the partner's WhatsApp number and verification flag.",
  },
  {
    name: "bypass_partner_email_verification",
    description:
      "Mark every team member's email as verified for this partner, bypassing the login gate (members added later included). Idempotent. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/bypass-email-verification",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
    sideEffects: "Marks the partner admin's email verified so they can log in without clicking the email link.",
  },
  {
    name: "reset_partner_two_step",
    description:
      "Turn two-step sign-in (authenticator-app codes) OFF for ONE team member of a partner, named by their sign-in email. Use only when that person has lost BOTH their phone and their recovery codes and cannot sign in: afterwards their password alone signs them in and they can set two-step up again from Settings, Security. This removes a security step, so first make sure the person asking really is that team member (call the number already on file). Idempotent: answers was_on:false if it was not on. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/two-step/reset",
    pathParams: ["id"],
    bodyParams: ["email"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        email: STR("The team member's sign-in email. Two-step sign-in belongs to a person, not to the partner."),
      },
      ["id", "email"]
    ),
    sideEffects:
      "Turns off that person's authenticator app and deletes their recovery codes. Their password alone signs them in until they set two-step up again.",
  },

  // ---- Capability library + onboarding questionnaire: the admin half of the
  // partner surfaces (#1531 / #648). Until these existed, "what can this
  // partner make" and "how far did onboarding get" were questions the admin
  // assistant could not touch — the capability library and the questionnaire
  // were reachable only behind partner auth, so an operator onboarding a
  // partner over WhatsApp had no way to file what was said.
  {
    name: "list_partner_capabilities",
    description:
      "List a partner's capability samples — photographs of things they have actually made, with the technique, material, product_type and actions (spin/weave/dye/print/embroider/stitch/…) beside each, plus the KNOWLEDGE learned about each one and partner_knowledge for partner-wide facts. Read this BEFORE asking a partner for a new photograph: they have usually already shown you the thing they are being asked about. Filter by technique or material to answer 'who can do kani in pashmina' style questions for THIS partner. Each row carries captured_at — when the work was actually on the loom, NOT when it was recorded — and the source (partner wizard/WhatsApp, a website scan, or an admin typing it up).",
    method: "GET",
    path: "/admin/partners/:id/capabilities",
    pathParams: ["id"],
    queryParams: ["technique", "material", "product_type", "limit", "offset"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        technique: STR("Filter by technique, e.g. 'kani twill'."),
        material: STR("Filter by material, e.g. 'pashmina'."),
        product_type: STR("Filter by product type, e.g. 'stole'."),
        limit: { type: "integer", description: "Max results (default 20, max 100)." },
        offset: { type: "integer", description: "Pagination offset." },
      },
      ["id"]
    ),
    nextSteps: ["create_partner_capability", "update_partner_capability", "delete_partner_capability"],
  },
  {
    name: "create_partner_capability",
    description:
      "Record a capability sample for a partner: a photograph of something they have made, with the textile facts beside it (technique, material, notes). Use when a partner shows work in a conversation and you are filing it as evidence — the sample OUTLIVES the conversation and is what future 'can they make this' searches run against. The photograph must be UPLOADED FIRST — pass the resulting media ids as media_file_ids, this tool cannot receive a file. 🔑 ASK when the photo was taken and pass it as captured_at: a photo typed up three weeks later describes a capability that may already be gone, and when it is omitted the route defaults it to now and says so in captured_at_defaulted. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/capabilities",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["title", "technique", "material", "product_type", "actions", "media_file_ids", "notes", "captured_at"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        title: STR("What this is, in the partner's own words (required), e.g. 'kani twill, off-white'."),
        technique: STR("The weaving technique, e.g. 'kani twill'."),
        material: STR("The material, e.g. 'pashmina'."),
        product_type: STR("The kind of product, e.g. 'stole', 'saree', 'yardage'."),
        actions: {
          type: "array",
          items: { type: "string", enum: [...CAPABILITY_ACTIONS] },
          description: "What the partner DOES for this item, from a fixed list. Unknown words are dropped.",
        },
        media_file_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Ids of already-uploaded photographs. 🔴 There is no way to pass a file through this tool. Without ids the sample is a title with no evidence, which is exactly what the library exists to stop.",
        },
        notes: STR("Free-form notes about this sample."),
        captured_at: STR("ISO date the photograph was TAKEN (ask, do not default silently)."),
      },
      ["id", "title"]
    ),
    sideEffects:
      "Adds a permanent sample to the partner's library, stamped source='admin'. Does NOT attach itself to anything; it is searchable by technique and material from then on.",
    nextSteps: ["list_partner_capabilities"],
  },
  {
    name: "update_partner_capability",
    description:
      "Correct one capability sample of a partner in place: title, technique, material, product_type, actions, notes, or when the photo was taken. Send only what changes; null clears a field. The id is kept, so rates, briefs and quotes that point at it still do. product_type decides which of the maker's rates a producer sees for a product: a rate linked to a 'shirt' sample is shown for shirts only. The photos cannot be changed here. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/capabilities/:sampleId",
    pathParams: ["id", "sampleId"],
    previewPath: "/admin/partners/:id/capabilities",
    write: true,
    sensitive: true,
    bodyParams: ["title", "technique", "material", "product_type", "actions", "notes", "captured_at"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        sampleId: STR("Capability sample id, e.g. 'pcap_...'. Get it from list_partner_capabilities."),
        title: STR("What this is, in the partner's own words."),
        technique: STR("How it was made, e.g. 'kani twill'."),
        material: STR("The material, e.g. 'pashmina'."),
        product_type: STR("The kind of product, e.g. 'shirt', 'stole'."),
        actions: {
          type: "array",
          items: { type: "string", enum: [...CAPABILITY_ACTIONS] },
          description: "What the partner DOES for this item. Replaces the list.",
        },
        notes: STR("Free-form notes about this sample."),
        captured_at: STR("ISO date the photograph was TAKEN."),
      },
      ["id", "sampleId"]
    ),
    nextSteps: ["list_partner_capabilities"],
  },
  {
    name: "delete_partner_capability",
    description:
      "Delete a capability sample from a partner's library — a wrong or obsolete entry. Sensitive (every DELETE is): requires confirm:true. Use list_partner_capabilities first to find the sample id. The sample must belong to the named partner; another partner's id is a 404, not a deletion. The uploaded photographs are NOT deleted.",
    method: "DELETE",
    path: "/admin/partners/:id/capabilities/:sampleId",
    pathParams: ["id", "sampleId"],
    previewPath: "/admin/partners/:id/capabilities",
    write: true,
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        sampleId: STR("Capability sample id, e.g. 'pcap_...'. Get it from list_partner_capabilities."),
      },
      ["id", "sampleId"]
    ),
    sideEffects: "Removes the sample row. The uploaded photographs survive — other samples may reference them.",
    nextSteps: ["list_partner_capabilities"],
  },
  // Website scan → capability library (#2249). Scan proposes and stores;
  // commit files chosen proposals by KEY, copying photos into media.
  {
    name: "scan_partner_website",
    description:
      "Read a partner's own website (Shopify /products.json, else the page's product data and text) and PROPOSE capability samples — product type, technique, material, actions, photos, publish date — plus knowledge facts. Writes NOTHING to the library: it stores a scan and returns its proposals with keys (s1, s2… for samples, k1… for knowledge). Show the proposals to the admin, then call commit_partner_capability_scan with the keys they approve. `grouped_by: 'fallback'` means the model did not run and technique/material were NOT read — say so. Only public http(s) sites; private/internal addresses are refused. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/capabilities/scan",
    pathParams: ["id"],
    write: true,
    // Sensitive although it files nothing: it makes outbound requests on our
    // behalf and spends a model call, and every admin write is gated.
    sensitive: true,
    bodyParams: ["url"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        url: STR("The partner's website, e.g. 'neelkala.example' or 'https://www.example.com/'. A product page is fine; the whole store is read."),
      },
      ["id", "url"]
    ),
    sideEffects:
      "Fetches the site and calls a model; stores one partner_capability_scan row. Creates no capability, knowledge or media.",
    nextSteps: ["commit_partner_capability_scan", "get_partner_capability_scan"],
  },
  {
    name: "scan_partner_records",
    description:
      "PROPOSE capability samples for a partner from OUR OWN records: production runs they COMPLETED (design, tasks done → actions like stitch/embroider/print, quantity, date, and the photos they sent for that run), cloth they SUPPLIED us on Shipped/Delivered inventory orders (material, colour), and products they list with us. The strongest evidence we hold — prefer this over a website scan, and it works for partners with no website. Writes NOTHING to the library: stores a scan and returns keyed proposals (s1…, k1…); show them to the admin, then commit_partner_capability_scan with the approved keys. `weave` is only credited for supplied cloth when the partner told us they weave. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/capabilities/scan-records",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
    sideEffects:
      "Reads runs, inventory orders and products; may call a model; stores one partner_capability_scan row (kind='records'). Creates no capability, knowledge or media.",
    nextSteps: ["commit_partner_capability_scan", "get_partner_capability_scan"],
  },
  {
    name: "list_partner_capability_scans",
    description:
      "List a partner's capability scans (website or records), newest first, without their proposals: id, kind, status, grouped_by and proposal counts. Use it to find a scan whose request timed out at the gateway — the server usually finished and stored it — then read it with get_partner_capability_scan.",
    method: "GET",
    path: "/admin/partners/:id/capabilities/scans",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
    nextSteps: ["get_partner_capability_scan", "commit_partner_capability_scan"],
  },
  {
    name: "get_partner_capability_scan",
    description:
      "Read a stored capability scan (website or records): its proposals and which keys are already committed (committed_keys maps key → created row id).",
    method: "GET",
    path: "/admin/partners/:id/capabilities/scans/:scanId",
    pathParams: ["id", "scanId"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        scanId: STR("Scan id, 'pcscan_...', from scan_partner_website or scan_partner_records."),
      },
      ["id", "scanId"]
    ),
    nextSteps: ["commit_partner_capability_scan"],
  },
  {
    name: "commit_partner_capability_scan",
    description:
      "File approved proposals from a capability scan (website or records) into the partner's capability library. Select by KEY only — content cannot be edited in transit, so every row is what its source said. Omit both key lists to commit everything. Photos are downloaded into media and attached; a photo that fails is a warning, not a failure. Keys already committed are skipped, so a retry cannot duplicate. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/capabilities/scans/:scanId/commit",
    pathParams: ["id", "scanId"],
    previewPath: "/admin/partners/:id/capabilities/scans/:scanId",
    write: true,
    sensitive: true,
    bodyParams: ["sample_keys", "knowledge_keys"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        scanId: STR("Scan id, 'pcscan_...'."),
        sample_keys: { type: "array", items: { type: "string" }, description: "Sample proposal keys to commit, e.g. ['s1','s3']. Omit for all." },
        knowledge_keys: { type: "array", items: { type: "string" }, description: "Knowledge proposal keys, e.g. ['k2']. Omit for all." },
      },
      ["id", "scanId"]
    ),
    sideEffects:
      "Creates capability samples (source='website' or 'records', captured_at = the evidence's earliest date, or the scan date with metadata.captured_at_defaulted) and knowledge rows; photos we already hold are linked, others are copied into the partner's capability media folder.",
    nextSteps: ["list_partner_capabilities"],
  },
  {
    name: "add_partner_capability_knowledge",
    description:
      "Append one thing learned about a partner's capability — 'handles 60 lea linen', '10 m takes three weeks', 'no natural indigo in monsoon'. About one sample (sample_id) or the partner as a whole. Append-only: a new fact never edits an old one; if something stopped being true, add the newer fact. ADMIN-ONLY — the partner does not see knowledge. 🔑 ASK when it was observed and pass observed_at. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/capabilities/knowledge",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["fact", "sample_id", "source_url", "observed_at"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        fact: STR("One fact, in plain words."),
        sample_id: STR("Capability sample id ('pcap_...') the fact is about; omit for partner-wide."),
        source_url: STR("Where it was read, if from a page."),
        observed_at: STR("ISO date the fact was observed (ask, do not default silently)."),
      },
      ["id", "fact"]
    ),
    sideEffects: "Adds a permanent knowledge row, stamped source='admin'.",
    nextSteps: ["list_partner_capabilities"],
  },
  // #2596 — technique vocabulary, rate estimates per technique, and
  // capability search / recipes across all partners (index-backed, no AI).
  {
    name: "list_capability_techniques",
    description:
      "The platform's technique vocabulary (#2596): slug, label, broad action, other names it goes by, suggested alternatives, and the usual rate unit. Rates, searches and recipes take these slugs — read this before create_partner_capability_rate or search_capabilities.",
    method: "GET",
    path: "/admin/capabilities/techniques",
    inputSchema: obj({}, []),
    nextSteps: ["search_capabilities", "create_partner_capability_rate"],
  },
  {
    name: "search_capabilities",
    description:
      "Which partners can do something, across ALL partners: filter by technique slug, material (substring: 'cotton' matches 'kala cotton'), product_type, or free text q over the sample photos' own words ('acrylic', 'gusset'). Each partner comes with the evidence samples and LIVE rate estimates (stale=true when older than ~6 months; needs_rate=true when there is no confirmed rate for the quantity → say 'ask', never ₹0). Material + technique must hold on the SAME sample. Search reads Medusa's index, which can lag a write by a moment.",
    method: "GET",
    path: "/admin/capabilities/search",
    queryParams: ["technique", "material", "product_type", "q", "quantity", "limit"],
    inputSchema: obj(
      {
        technique: { type: "string", enum: [...TECHNIQUE_SLUGS], description: "Technique slug." },
        material: STR("Material substring, e.g. 'cotton', 'merino'."),
        product_type: STR("Product type substring, e.g. 'tote', 'stole'. A rate linked to a sample of another product is left out."),
        q: STR("Free text over sample titles/words (2+ chars)."),
        quantity: INT("Order quantity — marks which rates fit."),
        limit: INT("Max partners (default 50, max 200)."),
      },
      []
    ),
    nextSteps: ["preview_capability_recipe", "list_partner_capabilities", "create_partner_capability_rate"],
  },
  {
    name: "preview_capability_recipe",
    description:
      "Build a recipe: an ordered list of steps (e.g. 'handloom_weaving:cotton,block_print,stitching'), each with the partners who can do it, their rate estimates, alternative techniques with how many partners do those, and gap=true where nobody can (→ we must find a partner). Read-only; writes nothing.",
    method: "GET",
    path: "/admin/capabilities/recipe",
    queryParams: ["steps", "quantity"],
    inputSchema: obj(
      {
        steps: STR("Comma-separated technique slugs in order, optionally ':material', e.g. 'handloom_weaving:kala cotton,block_print,stitching'."),
        quantity: INT("Order quantity — marks which rates fit."),
      },
      ["steps"]
    ),
    nextSteps: ["search_capabilities"],
  },
  {
    name: "list_partner_capability_rates",
    description:
      "A partner's rate estimates per technique (#2596): low–high per unit for a quantity band, setup fee, lead days, whether GST was included, where the number came from and when. A technique with no row means 'ask', not free.",
    method: "GET",
    path: "/admin/partners/:id/capability-rates",
    pathParams: ["id"],
    queryParams: ["technique", "kind"],
    inputSchema: obj({ id: STR("Partner id."), technique: STR("Only this technique slug."), kind: { type: "string", enum: [...RATE_KINDS], description: "Only what the maker charges us (maker_cost) or what we sell at (sell)." } }, ["id"]),
    nextSteps: ["create_partner_capability_rate", "update_partner_capability_rate"],
  },
  {
    name: "create_partner_capability_rate",
    description:
      "Record what a partner charges (an ESTIMATE band is fine) for one technique — e.g. after a call: hand_painting, ₹300–500 a piece for 50–200 pieces, 7 days. 🔑 ASK whether the number included GST and when it was given. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/capability-rates",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["technique", "kind", "sample_id", "unit", "min_qty", "max_qty", "currency_code", "price_low", "price_high", "setup_fee", "lead_days", "tax_basis", "source", "status", "observed_at", "notes"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        technique: { type: "string", enum: [...TECHNIQUE_SLUGS], description: "Technique slug — see list_capability_techniques." },
        kind: { type: ["string", "null"], enum: [...RATE_KINDS, null], description: "maker_cost = what the maker charges us (never shown to a buyer or another partner). sell = what we sell at (never shown to the maker; the only kind an automatic quote uses). null = not said. ASK which one it is." },
        sample_id: STR("Optional capability sample ('pcap_...') this rate was quoted against. Must be this partner's."),
        unit: { type: "string", enum: [...RATE_UNITS], description: "What one price covers. Defaults to the technique's usual unit." },
        min_qty: INT("Smallest order this range holds for (omit = any)."),
        max_qty: INT("Largest order this range holds for (omit = any)."),
        currency_code: STR("3-letter currency, default 'inr'."),
        price_low: NUM("Low end of the estimate, per unit, in major units (₹350 → 350)."),
        price_high: NUM("High end; omit when the partner gave one number."),
        setup_fee: NUM("One-off cost per order (screens, blocks, set-up)."),
        lead_days: INT("Working days this step takes."),
        tax_basis: { type: "string", enum: ["gst_exclusive", "gst_inclusive", "unknown"], description: "Whether the partner's number included GST. ASK; default 'unknown'." },
        source: { type: "string", enum: ["partner_quoted", "admin_estimate", "from_past_runs"], description: "partner_quoted = the partner said it; admin_estimate = our guess." },
        status: { type: "string", enum: ["proposed", "confirmed"], description: "from_past_runs defaults to 'proposed' until a person confirms." },
        observed_at: STR("ISO date the number was given (ask, do not default silently)."),
        notes: STR("Anything that qualifies the number."),
      },
      ["id", "technique", "price_low"]
    ),
    sideEffects: "Adds a rate row and links it to the partner so searches and recipes show it.",
    nextSteps: ["list_partner_capability_rates", "search_capabilities"],
  },
  {
    name: "update_partner_capability_rate",
    description:
      "Change one rate estimate (new numbers, confirm a proposed rate, mark the GST basis). Only the fields sent change. The rate must belong to the named partner. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/capability-rates/:rateId",
    pathParams: ["id", "rateId"],
    previewPath: "/admin/partners/:id/capability-rates",
    write: true,
    sensitive: true,
    bodyParams: ["technique", "kind", "sample_id", "unit", "min_qty", "max_qty", "currency_code", "price_low", "price_high", "setup_fee", "lead_days", "tax_basis", "source", "status", "observed_at", "notes"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        rateId: STR("Rate id ('pcrate_...')."),
        technique: { type: "string", enum: [...TECHNIQUE_SLUGS], description: "Technique slug — see list_capability_techniques." },
        kind: { type: ["string", "null"], enum: [...RATE_KINDS, null], description: "maker_cost = what the maker charges us (never shown to a buyer or another partner). sell = what we sell at (never shown to the maker; the only kind an automatic quote uses). null = not said. ASK which one it is." },
        sample_id: STR("Optional capability sample ('pcap_...') this rate was quoted against. Must be this partner's."),
        unit: { type: "string", enum: [...RATE_UNITS], description: "What one price covers. Defaults to the technique's usual unit." },
        min_qty: INT("Smallest order this range holds for (omit = any)."),
        max_qty: INT("Largest order this range holds for (omit = any)."),
        currency_code: STR("3-letter currency, default 'inr'."),
        price_low: NUM("Low end of the estimate, per unit, in major units (₹350 → 350)."),
        price_high: NUM("High end; omit when the partner gave one number."),
        setup_fee: NUM("One-off cost per order (screens, blocks, set-up)."),
        lead_days: INT("Working days this step takes."),
        tax_basis: { type: "string", enum: ["gst_exclusive", "gst_inclusive", "unknown"], description: "Whether the partner's number included GST. ASK; default 'unknown'." },
        source: { type: "string", enum: ["partner_quoted", "admin_estimate", "from_past_runs"], description: "partner_quoted = the partner said it; admin_estimate = our guess." },
        status: { type: "string", enum: ["proposed", "confirmed"], description: "from_past_runs defaults to 'proposed' until a person confirms." },
        observed_at: STR("ISO date the number was given (ask, do not default silently)."),
        notes: STR("Anything that qualifies the number."),
      },
      ["id", "rateId"]
    ),
    sideEffects: "Updates the rate row in place.",
    nextSteps: ["list_partner_capability_rates"],
  },
  {
    name: "delete_partner_capability_rate",
    description:
      "Remove a wrong or withdrawn rate estimate (soft delete; drops it from search). The rate must belong to the named partner. Sensitive (every DELETE is): requires confirm:true.",
    method: "DELETE",
    path: "/admin/partners/:id/capability-rates/:rateId",
    pathParams: ["id", "rateId"],
    previewPath: "/admin/partners/:id/capability-rates",
    write: true,
    inputSchema: obj({ id: STR("Partner id."), rateId: STR("Rate id ('pcrate_...').") }, ["id", "rateId"]),
    sideEffects: "Soft-deletes the rate and unlinks it from search.",
    nextSteps: ["list_partner_capability_rates"],
  },
  {
    name: "get_partner_onboarding_profile",
    description:
      "Read a partner's onboarding questionnaire (what they sell, price range, person type, team size, payment/selling mode, commission, supplier capability, completion flag). Returns null when the partner has not started the wizard — a partner with no profile is an ordinary state, not an error. Use to see how far onboarding has progressed and what is still missing.",
    method: "GET",
    path: "/admin/partners/:id/onboarding-profile",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
    nextSteps: ["update_partner_onboarding_profile"],
  },
  {
    name: "update_partner_onboarding_profile",
    description:
      "Upsert a partner's onboarding questionnaire — file answers the partner gave outside the wizard (a call, WhatsApp) rather than making them complete it themselves. Only supplied fields are written, so you can record one answer at a time. Use dry_run to see the current answers first. Sensitive: requires confirm:true.",
    method: "PUT",
    path: "/admin/partners/:id/onboarding-profile",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id/onboarding-profile",
    write: true,
    sensitive: true,
    bodyParams: [
      "what_they_sell",
      "price_range",
      "has_inventory_info",
      "does_stock",
      "does_weaving",
      "person_type",
      "team_size",
      "payment_collection",
      "selling_mode",
      "commission_bps",
      "supplies_to_platform",
      "completed",
    ],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        what_they_sell: STR("'apparel' | 'home_textiles' | 'fabric' | 'yarn' | 'accessories' | 'other'."),
        price_range: STR("'economy' | 'mid' | 'premium' | 'luxury'."),
        has_inventory_info: BOOL("Whether they can share inventory info."),
        does_stock: BOOL("Whether they hold stock themselves."),
        does_weaving: BOOL("Whether they do weaving in-house."),
        person_type: STR("'individual' | 'business' | 'manufacturer' | 'wholesaler' | 'retailer' | 'artisan' | 'other'."),
        team_size: INT("How many people work in their team (0–100000)."),
        payment_collection: STR("'through_us' (JYT collects customer payments) | 'themselves'."),
        selling_mode: STR("'dedicated_storefront' | 'core_channel_listing' (listing on the core channel at an agreed commission)."),
        commission_bps: INT(
          "Agreed commission in basis points (1000 = 10.00%, max 10000). This is the per-partner BILLING override — what the platform keeps on this partner's sales. Set it deliberately, never incidentally."
        ),
        supplies_to_platform: BOOL("Whether the platform places production/inventory orders WITH this partner (a supplier) — orthogonal to selling_mode."),
        completed: BOOL("Mark the questionnaire complete."),
      },
      ["id"]
    ),
    sideEffects:
      "Creates the profile on first save, updates it thereafter. commission_bps overrides the platform default fee rate for this partner.",
    nextSteps: ["get_partner_onboarding_profile"],
  },
  {
    name: "get_partner_product_proposal",
    description:
      "Read the artisan-proposal state of a product: whether it's artisan-owned, its status, owning partner, and whether it can currently be approved/rejected.",
    method: "GET",
    path: "/admin/partners/products/:id/proposal",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Product id, e.g. 'prod_...'.") }, ["id"]),
  },
  {
    name: "approve_partner_product",
    description:
      "Approve an artisan's proposed product: publishes it and attaches the core sales channel. Sensitive: requires confirm:true. Use get_partner_product_proposal first to check can_approve.",
    method: "POST",
    path: "/admin/partners/products/:id/approve",
    pathParams: ["id"],
    previewPath: "/admin/partners/products/:id/proposal",
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Product id, e.g. 'prod_...'.") }, ["id"]),
    sideEffects: "Publishes the product and emits partner_product.approved (cross-list subscriber attaches the core sales channel).",
  },
  {
    name: "reject_partner_product",
    description:
      "Reject an artisan's proposed product, optionally with a reason shown to the artisan. Sensitive: requires confirm:true. Use get_partner_product_proposal first to check can_reject.",
    method: "POST",
    path: "/admin/partners/products/:id/reject",
    pathParams: ["id"],
    previewPath: "/admin/partners/products/:id/proposal",
    write: true,
    sensitive: true,
    bodyParams: ["rejection_reason"],
    inputSchema: obj(
      {
        id: STR("Product id, e.g. 'prod_...'."),
        rejection_reason: STR("Optional reason shown to the artisan in the rejection email."),
      },
      ["id"]
    ),
    sideEffects: "Sets the product to 'rejected' and emits partner_product.rejected.",
  },

  // ===== Orders ops (#1165): fulfillment, shipping and order edits =======
  // Wraps the order detail page's actions. Fulfilling and shipping are
  // `sensitive` (they notify the customer and hit a live carrier API);
  // cancelling an order or a fulfillment, and confirming an order edit, are
  // `dangerous` — irreversible once the workflow runs.
  {
    name: "list_order_changes",
    description:
      "List the change history of an order (order edits, returns, exchanges, claims) with their status and type. Use to explain why an order's totals or line items differ from the original.",
    method: "GET",
    path: "/admin/orders/:id/changes",
    pathParams: ["id"],
    queryParams: ["status", "change_type"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        status: STR("Optional change status filter."),
        change_type: STR("Optional change type filter, e.g. 'edit' | 'return' | 'exchange'."),
      },
      ["id"]
    ),
  },
  {
    name: "list_order_designs",
    description:
      "List the designs attached to an order's line items. Use before produce_order_designs to see what would be sent to production.",
    method: "GET",
    path: "/admin/orders/:id/design",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
  },
  {
    name: "list_order_shipping_rates",
    description:
      "List the available courier options for an order (rate, ETA, recommended flag). Call this before create_order_shipping_label to pick a preferred_courier_id.",
    method: "GET",
    path: "/admin/orders/:id/fulfillment-rates",
    pathParams: ["id"],
    // 🔴 The box, not just the weight. `parseRateQuery` has accepted
    // length/width/height all along — the quote workflow forwards them to the
    // carrier precisely because "a cross-border quote is priced on volumetric
    // weight too" — and this tool advertised only the weight. So an agent could
    // not ask for the price of the parcel it was about to ship: on order #3 a
    // 38x23x20cm box has a volumetric weight of 3.54kg against 2.5kg actual,
    // and the carrier bills the greater. The quote had to be hand-computed.
    queryParams: [
      "carrier",
      "weight_grams",
      "length_cm",
      "width_cm",
      "height_cm",
      "include_lane",
    ],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        include_lane: { type: "boolean", description: "Set true to also get `lane` (b2c or b2b, with the chargeable weight) and `b2b_options`: above 10 kg chargeable, the DTDC B2B and Delhivery B2B accounts, whether each can be used, why not, and its quote." },
        carrier: STR("Optional carrier to scope the quote to. Omit for the configured default."),
        weight_grams: { type: "number", description: "Actual shipment weight in grams. Send the REAL weight — the default is 500 g, and a quote at the wrong weight can offer a courier that will not carry the parcel." },
        length_cm: { type: "number", description: "Parcel length in cm. Send all three sides or none — a partial box is dropped rather than guessed." },
        width_cm: { type: "number", description: "Parcel width in cm (the carrier calls it breadth)." },
        height_cm: { type: "number", description: "Parcel height in cm. With all three, the carrier prices on volumetric weight where that exceeds actual." },
      },
      ["id"]
    ),
    nextSteps: ["create_order_shipping_label"],
  },
  {
    name: "get_order_fulfillment_label",
    description:
      "Get the shipping label for an existing fulfillment (label URL / waybill). Returns 404 if the fulfillment has no waybill yet.",
    method: "GET",
    path: "/admin/orders/:id/fulfillments/:fulfillmentId/label",
    pathParams: ["id", "fulfillmentId"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        fulfillmentId: STR("Fulfillment id, e.g. 'ful_...'."),
      },
      ["id", "fulfillmentId"]
    ),
  },
  {
    name: "get_order_fulfillment_tracking",
    description:
      "Ask the courier where an order's parcel is right now: current status (for example 'Picked up', 'In transit', 'Delivered'), origin, destination and every scan with its time. Read. Use it to answer 'has it been picked up?' or 'where is the parcel?'. `source` is 'carrier' when the courier answered now; 'saved' when these are the scans the courier sent us earlier (India Post, which we do not ask on each call); anything else is put together from our own saved dates and may be older. The waybill (AWB) is in `waybill`. Find the fulfillment id with get_order. Each call asks the courier once, so do not poll.",
    method: "GET",
    path: "/admin/orders/:id/fulfillments/:fulfillmentId/tracking",
    pathParams: ["id", "fulfillmentId"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        fulfillmentId: STR("Fulfillment id, e.g. 'ful_...'."),
      },
      ["id", "fulfillmentId"]
    ),
    nextSteps: ["schedule_order_pickup", "attach_order_awb", "mark_order_fulfillment_delivered"],
  },

  // ---- Order writes -------------------------------------------------------
  {
    name: "update_order",
    description:
      "Update an order's email or shipping/billing address. Sensitive: requires confirm:true. Use dry_run to see the current order first. Does NOT change line items — use the order-edit tools for that. " +
      "Buyer type (#2949): metadata { customer_type: 'business' | 'individual', company_name, gstin } records who THIS sale's buyer is, and wins over the customer record. A production run sent to this order's customer books B2B for a business, by weight for an individual or an untyped buyer. Metadata is merged; send a key as '' to remove it.",
    method: "POST",
    path: "/admin/orders/:id",
    pathParams: ["id"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    bodyParams: ["email", "shipping_address", "billing_address", "metadata"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        email: STR("New order email."),
        shipping_address: {
          type: "object",
          description:
            "Replacement shipping address: { first_name, last_name, phone, company, address_1, address_2, city, province, postal_code, country_code }.",
        },
        billing_address: {
          type: "object",
          description: "Replacement billing address (same shape as shipping_address).",
        },
        metadata: {
          type: "object",
          description:
            "Metadata to merge. Buyer type keys: customer_type ('business' | 'individual'), company_name, gstin (15-character GSTIN).",
        },
      },
      ["id"]
    ),
  },
  {
    name: "create_order_fulfillment",
    description:
      "Fulfil items on an order — creates a fulfillment for the given line items at a stock location. A shopper's order on an India Post option is NOT booked by this: the team is emailed to book it by hand, not on the contract account. Sensitive: requires confirm:true. Call get_order first to read the line item ids and quantities.",
    method: "POST",
    path: "/admin/orders/:id/fulfillments",
    pathParams: ["id"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    bodyParams: ["items", "location_id", "shipping_option_id", "no_notification", "metadata", "additional_data"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        items: {
          type: "array",
          description:
            "Line items to fulfil (required, non-empty). Each: { id: order line item id, quantity: number }.",
          items: obj(
            {
              id: STR("Order line item id."),
              quantity: { type: "number", description: "Quantity to fulfil." },
            },
            ["id", "quantity"]
          ),
        },
        location_id: STR("Stock location to fulfil from."),
        shipping_option_id: STR("Shipping option to use."),
        no_notification: { type: "boolean", description: "Suppress the customer notification." },
        metadata: { type: "object", description: "Optional key/value metadata." },
        additional_data: {
          type: "object",
          description:
            "Set { allow_carrier_booking: true } ONLY to book the option's carrier on purpose. A shipping option whose provider is a carrier (delhivery_*, dtdc_*, …) books a real waybill the moment the fulfilment exists; on a partner's order that is refused without this flag. To book a different courier, fulfil on a manual (Self-ship) option, then create_order_shipping_label.",
        },
      },
      ["id", "items"]
    ),
    sideEffects: "Reserves/deducts inventory at the location and notifies the customer unless no_notification is set. 🔴 If the shipping option's provider is a carrier (e.g. delhivery_delhivery), core BOOKS A WAYBILL immediately — check list_shipping_options provider_id first.",
    nextSteps: ["create_order_shipment", "create_order_shipping_label"],
  },
  {
    name: "create_order_shipment",
    description:
      "Mark a fulfillment as SHIPPED, optionally attaching tracking numbers/URLs. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/orders/:id/fulfillments/:fulfillmentId/shipments",
    pathParams: ["id", "fulfillmentId"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    bodyParams: ["items", "labels", "no_notification", "metadata"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        fulfillmentId: STR("Fulfillment id, e.g. 'ful_...'."),
        items: {
          type: "array",
          description: "Items being shipped (required; may be empty). Each: { id, quantity }.",
          items: obj(
            {
              id: STR("Order line item id."),
              quantity: { type: "number", description: "Quantity shipped." },
            },
            ["id", "quantity"]
          ),
        },
        labels: {
          type: "array",
          description:
            "Tracking labels. Each requires { tracking_number, tracking_url, label_url } — URLs must be http(s).",
          items: obj(
            {
              tracking_number: STR("Carrier tracking number."),
              tracking_url: STR("Tracking URL (http/https)."),
              label_url: STR("Label PDF URL (http/https)."),
            },
            ["tracking_number", "tracking_url", "label_url"]
          ),
        },
        no_notification: { type: "boolean", description: "Suppress the shipment email." },
        metadata: { type: "object", description: "Optional key/value metadata." },
      },
      ["id", "fulfillmentId", "items"]
    ),
    sideEffects: "Marks the fulfillment shipped and emails the customer unless no_notification is set.",
    nextSteps: ["mark_order_fulfillment_delivered"],
  },
  {
    name: "mark_order_fulfillment_delivered",
    description:
      "Mark a fulfillment as DELIVERED. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/orders/:id/fulfillments/:fulfillmentId/mark-as-delivered",
    pathParams: ["id", "fulfillmentId"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    bodyParams: ["no_notification"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        fulfillmentId: STR("Fulfillment id, e.g. 'ful_...'."),
        no_notification: { type: "boolean", description: "Suppress the customer notification." },
      },
      ["id", "fulfillmentId"]
    ),
  },
  {
    name: "schedule_order_pickup",
    description:
      "Book the carrier pickup for a fulfillment that already has a waybill. Creating the label and scheduling the collection are DELIBERATELY separate: a manifest can be made the evening before, while a pickup slot is a real-world commitment for a date, a package count and a warehouse — booking one automatically on every fulfillment would send couriers to locations that are not packed. `pickup_date` and `pickup_time` are both REQUIRED; there is no default, because the slot is a promise to a driver. A carrier that has already queued the shipment answers 'Already in Pickup Queue' — that is a refusal to double-book, not a failure. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/orders/:id/fulfillments/:fulfillmentId/pickup",
    pathParams: ["id", "fulfillmentId"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    bodyParams: ["pickup_date", "pickup_time", "expected_package_count"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        fulfillmentId: STR("Fulfillment id that holds the waybill, e.g. 'ful_...'."),
        pickup_date: STR("Collection date, YYYY-MM-DD. Required. The admin UI defaults to TOMORROW — a slot later today is usually already past the carrier's cut-off."),
        pickup_time: STR("Collection time, HH:mm. Required. The admin UI defaults to 14:00."),
        expected_package_count: {
          type: "number",
          description: "Number of boxes the driver should expect (default 1).",
        },
      },
      ["id", "fulfillmentId", "pickup_date", "pickup_time"]
    ),
    sideEffects:
      "Books a real collection with the carrier for that date and warehouse. `pickup_persisted: false` means the booking is LIVE at the carrier but was not saved here — the cancellation token then exists only in the server log.",
  },
  {
    name: "get_export_igst_status",
    description:
      "What an export label would declare for IGST right now, and why (#1216). Answers 'B' (a live LUT is on file, so the export is zero-rated) or 'C' (IGST paid and reclaimed — an LUT is recorded but none is currently in force). Read-only. Use it when a cross-border booking is refused or a customs figure looks wrong: it comes from the SAME resolver the label path uses, so it cannot disagree with what was actually declared. `days_until_expiry` is the number worth watching — an LUT lapses silently and the declaration flips to 'C' with nothing else changing.",
    method: "GET",
    path: "/admin/customs/export-igst-status",
    queryParams: ["country"],
    inputSchema: obj({
      country: STR("ISO-2 destination country to resolve for. Defaults to the platform's configured export country."),
    }),
  },
  {
    name: "cancel_order_shipment",
    description:
      "Void a fulfillment's carrier waybill when the parcel cannot go out as booked — a pickup that never happened, a partner change, an address caught late. Cancels at the CARRIER first, then clears the carrier refs off the fulfillment so a fresh label can be generated on it (possibly with a different courier), reverses the partner's freight deduction when there was one, and emails the customer that their courier is changing. 🔑 PREFER THIS over cancel_order_fulfillment when only the SHIPMENT is wrong: this keeps the fulfillment and its items intact, while cancel_order_fulfillment reverses the whole fulfillment and restocks everything, forcing a re-fulfil. An already-shipped fulfillment is refused unless force:true — a parcel physically in the carrier's network whose waybill is voided is a box nobody can route. PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, which is also what the audit entry and the courier-changed email are built from. Always dry_run first.",
    method: "POST",
    path: "/admin/orders/:id/fulfillments/:fulfillmentId/cancel-shipment",
    pathParams: ["id", "fulfillmentId"],
    previewPath: "/admin/orders/:id",
    write: true,
    dangerous: true,
    // Same arrangement as cancel_production_run: the dangerous rail's `reason`
    // doubles as the route's cancellation reason, so the audited "why" is what
    // gets persisted on the fulfillment's cancellation record. The customer
    // email is rendered from a template and never quotes it.
    bodyParams: ["reason", "force", "notify_customer"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        fulfillmentId: STR("Fulfillment id whose waybill to void, e.g. 'ful_...'."),
        force: {
          type: "boolean",
          description:
            "Cancel even though the fulfillment is already marked shipped. Off by default — voiding a waybill for a parcel already moving strands a box nobody can route.",
        },
        notify_customer: {
          type: "boolean",
          description:
            "Email the customer that their courier is changing. Defaults to TRUE — they are the one person guaranteed to notice the tracking link going dead.",
        },
      },
      ["id", "fulfillmentId"]
    ),
    sideEffects:
      "Cancels the waybill at the live carrier (irreversible there), nulls the carrier refs on fulfillment.data, appends a cancelled_shipments audit entry, credits back the partner's freight deduction when there was one, and emails the customer. The fulfillment and its items SURVIVE — book a new label with create_order_shipping_label.",
  },
  {
    name: "cancel_order_fulfillment",
    description:
      "Cancel a fulfillment and return its items to stock. ⚠️ If only the SHIPMENT is wrong (a pickup that never happened, a bad AWB), use cancel_order_shipment instead — it voids just the waybill and leaves the fulfillment intact, where this reverses everything and forces a re-fulfil. PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, and is only available when ADMIN_MCP_ENABLE_DANGEROUS is enabled. Cannot be undone — a cancelled fulfillment must be re-created. Always dry_run first.",
    method: "POST",
    path: "/admin/orders/:id/fulfillments/:fulfillmentId/cancel",
    pathParams: ["id", "fulfillmentId"],
    previewPath: "/admin/orders/:id",
    write: true,
    dangerous: true,
    bodyParams: ["no_notification"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        fulfillmentId: STR("Fulfillment id, e.g. 'ful_...'."),
        no_notification: { type: "boolean", description: "Suppress the customer notification." },
      },
      ["id", "fulfillmentId"]
    ),
    sideEffects: "Reverses the fulfillment and restocks its items. Already-shipped fulfillments cannot be cancelled.",
  },
  {
    name: "cancel_order",
    description:
      "Cancel an entire order. PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, and is only available when ADMIN_MCP_ENABLE_DANGEROUS is enabled. Irreversible — the order cannot be un-cancelled. Always dry_run first.",
    method: "POST",
    path: "/admin/orders/:id/cancel",
    pathParams: ["id"],
    previewPath: "/admin/orders/:id",
    write: true,
    dangerous: true,
    inputSchema: obj({ id: STR("Order id to cancel, e.g. 'order_...'.") }, ["id"]),
    sideEffects: "Cancels payments and fulfillments on the order and notifies the customer. Fails if the order is already fulfilled or captured.",
  },
  {
    name: "complete_order",
    description:
      "Mark an order as complete (closes it for further edits). Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/orders/:id/complete",
    pathParams: ["id"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
    sideEffects: "Sets the order to 'completed'; further order edits are blocked.",
  },
  {
    name: "produce_order_designs",
    description:
      "Send an order's design line items to production: creates one production run per design, collated into a single design work-order. Idempotent — re-running does not duplicate runs. Sensitive: requires confirm:true. Call list_order_designs first.",
    method: "POST",
    path: "/admin/orders/:id/design/produce",
    pathParams: ["id"],
    previewPath: "/admin/orders/:id/design",
    write: true,
    sensitive: true,
    bodyParams: ["partner_id"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        partner_id: STR("Optional partner to assign every created run to."),
      },
      ["id"]
    ),
    sideEffects: "Creates production runs and a collated design work-order for the order.",
    nextSteps: ["list_production_runs", "approve_production_run"],
  },
  {
    name: "create_order_shipping_label",
    description:
      "One-click ship: create (or reuse) a fulfillment for the whole order, book the carrier shipment and buy the label. Sensitive: requires confirm:true. Call list_order_shipping_rates first to choose preferred_courier_id.",
    method: "POST",
    path: "/admin/orders/:id/fulfillment-label",
    pathParams: ["id"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    // 🔴 weight_grams + dimensions_cm are listed because the ROUTE has taken
    // them all along and this tool did not forward them. bodyParams is an
    // allowlist walk, so an unlisted key is dropped SILENTLY — every label an
    // agent booked went out at DEFAULT_WEIGHT_GRAMS (500 g) in a 10×10×10 cm
    // box, whatever the real parcel was, while `list_order_shipping_rates`
    // quoted the courier on the true weight. The quote and the booking
    // disagreed and nothing reported it.
    //
    // That is not cosmetic. On order #3 the five-garment, ~2.5 kg parcel to
    // Switzerland was booked on SRX Economy — a lane that does not serve 2.5 kg
    // at all (it disappears from the quote at that weight) — and the pickup was
    // scanned "Not Picked - Shipment not received from client".
    bodyParams: ["carrier", "preferred_courier_id", "weight_grams", "dimensions_cm"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        carrier: STR("Carrier to book with (defaults to the configured provider)."),
        preferred_courier_id: STR("Courier id from list_order_shipping_rates."),
        weight_grams: {
          type: "number",
          description:
            "Real parcel weight in grams. ALWAYS send this: without it the booking uses 500 g regardless of the box, which can put the parcel on a lane that cannot carry it. Quote the same weight in list_order_shipping_rates so the rate and the booking agree.",
        },
        dimensions_cm: {
          type: "object",
          description:
            "Parcel dimensions in CENTIMETRES: { length, width, height }. All three are required together — any missing one and the carrier defaults the whole box to 10×10×10 cm. Volumetric weight can exceed actual weight and decide the price.",
          properties: {
            length: { type: "number", description: "Length in cm." },
            width: { type: "number", description: "Width in cm (sent to the carrier as breadth)." },
            height: { type: "number", description: "Height in cm." },
          },
        },
      },
      ["id"]
    ),
    sideEffects: "Calls the live carrier API, books a real shipment and buys a label — this costs money and is NOT undone by cancelling the fulfillment (use cancel_order_shipment to void the waybill).",
  },
  {
    name: "attach_order_awb",
    description:
      "Attach an EXISTING carrier waybill (AWB) to an order — reuses or creates a manual fulfillment, looks the AWB up read-only, and stamps the carrier refs. Use when a shipment was booked outside the platform. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/orders/:id/shiprocket-attach-awb",
    pathParams: ["id"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    bodyParams: ["awb"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        awb: STR("The existing carrier waybill number (required)."),
      },
      ["id", "awb"]
    ),
    sideEffects: "Does NOT book a new shipment — it only links an already-booked AWB and syncs its status.",
  },
  /**
   * #2900 — book the courier LATER, at a set date and time. Booking a label
   * (DTDC especially) also files the pickup, so booking before the maker has
   * packed gets "Not Picked" scans (order #5024's AWB failed 3× and was voided).
   * Each booking is a one-shot VISUAL FLOW that calls the
   * `book-order-shipping-label` workflow at `book_at`; it skips an order that
   * already has a live waybill.
   */
  {
    name: "schedule_order_label_booking",
    description:
      "Schedule the courier booking (shipment + label + pickup) for a whole order at a set date and time, instead of booking now. Creates a one-time visual flow that, at book_at, books with the given carrier and parcel. Sensitive: requires confirm:true. " +
      "book_at MUST carry a time zone, e.g. '2026-12-19T10:00:00+05:30' for 10 am India time; it must be in the future and within 60 days. weight_grams is required (DTDC has no rate quotes). " +
      "Refused if the order already has a live waybill, is cancelled, or already has a booking scheduled (cancel that first). At run time it books nothing if a live waybill exists by then. The admin feed gets a 'Courier booked' (with AWB) or 'FAILED' note.",
    method: "POST",
    path: "/admin/orders/:id/scheduled-label-bookings",
    pathParams: ["id"],
    bodyParams: ["book_at", "carrier", "weight_grams", "dimensions_cm", "preferred_courier_id", "note"],
    previewPath: "/admin/orders/:id/scheduled-label-bookings",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        book_at: STR("When to book, ISO date-time WITH offset, e.g. '2026-12-19T10:00:00+05:30'."),
        carrier: {
          type: "string",
          enum: ["dtdc", "delhivery", "shiprocket", "bluedart"],
          description: "Carrier to book with.",
        },
        weight_grams: { type: "number", description: "Real parcel weight in grams (required)." },
        dimensions_cm: {
          type: "object",
          description: "Parcel box in CENTIMETRES { length, width, height } — all three or none.",
          properties: {
            length: { type: "number", description: "Length in cm." },
            width: { type: "number", description: "Width in cm." },
            height: { type: "number", description: "Height in cm." },
          },
        },
        preferred_courier_id: STR("Shiprocket courier id from list_order_shipping_rates (Shiprocket only)."),
        note: STR("Why / context, shown on the flow (optional)."),
      },
      ["id", "book_at", "carrier", "weight_grams"]
    ),
    sideEffects:
      "Now: creates one active one-time visual flow; nothing is booked and nobody is messaged. At book_at: books a REAL carrier shipment + label and files the pickup — costs wallet money, not undone by cancelling the fulfillment (void with cancel_order_shipment). Skips if a live waybill exists by then.",
    nextSteps: ["list_order_label_bookings", "cancel_order_label_booking"],
  },
  /**
   * Our own label for an already-booked shipment: Jaal Yantra name and look,
   * the courier's AWB as a Code 128 barcode their scanner reads. New bookings
   * get one automatically; this reprints or backfills.
   */
  {
    name: "create_order_branded_label",
    description:
      "Make OUR OWN shipping label (Jaal Yantra Textiles style) for an already-booked shipment: our name on top, the courier's AWB as the barcode the courier scans (Code 128), ship-to, PIN, order number and contents. Printed ALONGSIDE the courier's label, never instead. Stores the PDF and records it as the fulfillment's branded_label_url; returns the link. No carrier call, no message. Sensitive: requires confirm:true. " +
      "Domestic DTDC, Delhivery, Blue Dart, India Post and Shiprocket couriers only; international parcels must use the courier's label. New bookings already get one (create_order_shipping_label returns branded_label_url).",
    method: "POST",
    path: "/admin/orders/:id/fulfillments/:fulfillmentId/branded-label",
    pathParams: ["id", "fulfillmentId"],
    previewPath: "/admin/orders/:id",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        fulfillmentId: STR("Fulfillment id carrying the live waybill ('ful_...')."),
      },
      ["id", "fulfillmentId"]
    ),
    sideEffects: "Uploads a PDF and sets fulfillment.data.branded_label_url. Does not touch the courier's label, the waybill or the order.",
    nextSteps: ["get_order"],
  },
  {
    name: "list_order_label_bookings",
    description:
      "List an order's scheduled courier bookings (from schedule_order_label_booking) with their state — scheduled, running, done, failed or cancelled — and the order's live waybill if it has one. Read.",
    method: "GET",
    path: "/admin/orders/:id/scheduled-label-bookings",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
    nextSteps: ["schedule_order_label_booking", "cancel_order_label_booking"],
  },
  {
    name: "cancel_order_label_booking",
    description:
      "Call off a scheduled courier booking that has NOT run yet. Switches its flow off; books nothing, voids nothing. Sensitive: requires confirm:true. A booking that already ran cannot be cancelled here — void its waybill with cancel_order_shipment.",
    method: "POST",
    path: "/admin/orders/:id/scheduled-label-bookings/:bookingId/cancel",
    pathParams: ["id", "bookingId"],
    bodyParams: ["reason"],
    previewPath: "/admin/orders/:id/scheduled-label-bookings",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        bookingId: STR("Booking id from list_order_label_bookings (a 'vflow_...' id)."),
        reason: STR("Why it was called off (optional)."),
      },
      ["id", "bookingId"]
    ),
    sideEffects: "Switches the one-time booking flow off and marks it cancelled. No carrier call, no message.",
    nextSteps: ["list_order_label_bookings"],
  },

  // ---- Order edits (line-item changes on a placed order) ------------------
  // A staged workflow: create an edit -> add/update items -> request ->
  // confirm. Nothing touches the real order until confirm_order_edit runs,
  // which is why only that last step is `dangerous`.
  {
    name: "create_order_edit",
    description:
      "Start an order edit — a staged draft for changing a placed order's line items. Nothing changes on the order until confirm_order_edit. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/order-edits",
    write: true,
    sensitive: true,
    bodyParams: ["order_id", "description", "internal_note", "metadata"],
    inputSchema: obj(
      {
        order_id: STR("Order id to edit, e.g. 'order_...' (required)."),
        description: STR("Customer-facing description of the edit."),
        internal_note: STR("Internal note for the ops team."),
        metadata: { type: "object", description: "Optional key/value metadata." },
      },
      ["order_id"]
    ),
    sideEffects: "Creates a draft order-change. The order itself is untouched until the edit is confirmed.",
    nextSteps: ["add_order_edit_items", "update_order_edit_item", "request_order_edit"],
  },
  {
    name: "add_order_edit_items",
    description:
      "Add new line items to an in-progress order edit. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/order-edits/:id/items",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["items"],
    inputSchema: obj(
      {
        id: STR("Order edit (order-change) id."),
        items: {
          type: "array",
          description: "Items to add. Each: { variant_id, quantity, unit_price?, internal_note? }.",
          items: obj(
            {
              variant_id: STR("Product variant id to add."),
              quantity: { type: "number", description: "Quantity to add." },
              unit_price: { type: "number", description: "Override unit price." },
              internal_note: STR("Internal note on the added item."),
            },
            ["variant_id", "quantity"]
          ),
        },
      },
      ["id", "items"]
    ),
  },
  {
    name: "update_order_edit_item",
    description:
      "Change the quantity or price of an EXISTING line item within an in-progress order edit (this is how you remove an item — set quantity to 0). Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/order-edits/:id/items/item/:itemId",
    pathParams: ["id", "itemId"],
    write: true,
    sensitive: true,
    bodyParams: ["quantity", "unit_price", "internal_note"],
    inputSchema: obj(
      {
        id: STR("Order edit (order-change) id."),
        itemId: STR("The ORIGINAL order line item id being changed."),
        quantity: { type: "number", description: "New quantity (required). 0 removes the item." },
        unit_price: { type: "number", description: "New unit price." },
        internal_note: STR("Internal note on the change."),
      },
      ["id", "itemId", "quantity"]
    ),
  },
  {
    name: "request_order_edit",
    description:
      "Move an order edit from draft to 'requested' (awaiting confirmation). Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/order-edits/:id/request",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Order edit (order-change) id.") }, ["id"]),
    nextSteps: ["confirm_order_edit", "cancel_order_edit"],
  },
  {
    name: "confirm_order_edit",
    description:
      "APPLY an order edit to the real order — recalculates totals and may create a payment or refund. PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, and is only available when ADMIN_MCP_ENABLE_DANGEROUS is enabled. Always dry_run first.",
    method: "POST",
    path: "/admin/order-edits/:id/confirm",
    pathParams: ["id"],
    write: true,
    dangerous: true,
    inputSchema: obj({ id: STR("Order edit (order-change) id to apply.") }, ["id"]),
    sideEffects: "Mutates the placed order's line items and totals, and can trigger an additional charge or a refund. Not reversible by cancelling the edit.",
  },
  {
    name: "cancel_order_edit",
    description:
      "Discard an in-progress order edit without applying it. Safe to call on any unconfirmed edit. Sensitive: requires confirm:true.",
    method: "DELETE",
    path: "/admin/order-edits/:id",
    pathParams: ["id"],
    write: true,
    inputSchema: obj({ id: STR("Order edit (order-change) id to discard.") }, ["id"]),
    sideEffects: "Throws away the draft edit. The underlying order is unaffected.",
  },

  // ===== Production runs (#1167): the admin lifecycle levers =============
  // create -> approve (this is where partners are assigned) -> either
  // send-to-production (instantiate task templates) OR start/resume-dispatch
  // -> cancel. Accept/start/finish are PARTNER-side routes and deliberately
  // absent here. Statuses: draft | pending_review | approved | sent_to_partner
  // | in_progress | completed | cancelled | awaiting_reassignment.
  {
    name: "get_production_run",
    description:
      "Get a single production run by id, with its linked tasks and its assigned materials. Use to read the run's status, quantity, assigned partner, dispatch state and cost fields. `materials` is what THIS run was allocated; `materials_constrained: false` means no selection was made and the partner may use the design's whole bill of materials.\n\nTo answer 'why has this run not started', read its two upstream edges: `depends_on_inventory_order_ids` (goods being supplied to this partner — met only at `Delivered`) and `depends_on_run_ids` (another partner's run — met at `completed`, derived from the assignment order at approval or attached with update_production_run). A run sitting at `approved` with either of these non-empty is WAITING, not stuck.\n\n`send_to` is where staff said the finished goods go (a stock location, or the customer of an order); null means nobody has said, and the partner cannot send the goods on from their app until set_production_run_send_to is called.",
    method: "GET",
    path: "/admin/production-runs/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Production run id.") }, ["id"]),
  },
  {
    name: "get_entity_neighbours",
    description:
      "Read one entity's GRAPH: its neighbours, the edges joining them, and — the part no list can answer — the edges the model EXPECTS and that are missing. `spine` is the kind of thing you are centring on: 'production_run' | 'design' | 'partner' | 'website' | 'social_platform' | 'queue'. Each edge carries a `state`: 'present' (a real link with a record on the other end), 'derived' (the neighbour exists and is not doing its job — an assigned partner who never answered), or 'absent' (expected and not there, with `action` naming what would create it). Use it to answer 'why has this not moved' and 'what is missing here' in one call instead of four. On a production run the two edges worth reading first are the upstream ones: materials (met only at `Delivered`, never `Shipped`) and another partner's run (met at `completed`). An unknown spine is an error naming the valid keys — never an empty graph.",
    method: "GET",
    path: "/admin/graph/:spine/:id",
    pathParams: ["spine", "id"],
    inputSchema: obj(
      {
        spine: STR(
          "What kind of thing the id is: 'production_run' | 'design' | 'partner' | 'website' | 'social_platform' | 'queue'."
        ),
        id: STR("The entity's id. For the 'queue' spine this is the queue's name, not a record id."),
      },
      ["spine", "id"]
    ),
  },
  {
    name: "attach_design_customer",
    description:
      "Say whose design this is — write (or clear) the design\u2194customer link. THIS IS WHAT MAKES A DESIGN NOTIFIABLE: every customer email about a design (production started, production complete, materials linked, materials delivered, status changed) resolves its recipient through this link and returns SILENTLY when there is none. A design with no customer is not 'unnotified', it is unreachable, and nothing anywhere reports that. Distinct from attach_design_order_customer, which needs a design ORDER and a cart line; this one works on a bare design, which is how designs that came out of a conversation rather than a checkout get an owner. Pass customer_id null to detach.",
    method: "POST",
    path: "/admin/designs/:id/customer",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["customer_id"],
    inputSchema: obj(
      {
        id: STR("Design id."),
        customer_id: STR("Customer id to attach, or null to detach the current one."),
      },
      ["id"]
    ),
  },
  {
    name: "list_design_inventory_orders",
    description:
      "What material a design is WAITING FOR — the inventory orders attached to it, with each one's status, quantity and expected delivery, plus whether the client is told when it lands and whether they already were. Read. Note this is NOT a bill of materials: it says an order is FOR this design, not how much the design consumes (that is the run's allocation and its consumption logs).",
    method: "GET",
    path: "/admin/designs/:id/inventory-orders",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Design id.") }, ["id"]),
  },
  {
    name: "attach_design_inventory_order",
    description:
      "Attach an incoming inventory order to a design — 'this cloth is for that piece'. Attaching is what makes the arrival tellable: when the order reaches `Delivered` (never `Shipped`), the design's customer is emailed that their material has arrived. Set notify_customer false for cloth bought speculatively or for a client who asked not to be told; omitted, it sends. \u26a0\ufe0f Attaching sends NOTHING now \u2014 it arms a future status change, so an order already Delivered when you attach it will never fire, and that client has to be told by hand.",
    method: "POST",
    path: "/admin/designs/:id/inventory-orders",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["inventory_order_id", "notify_customer", "note"],
    inputSchema: obj(
      {
        id: STR("Design id."),
        inventory_order_id: STR("The inventory order to attach."),
        notify_customer: STR(
          "'false' to suppress the arrival email for this design. Defaults to sending."
        ),
        note: STR("Why this order is for this design, in your own words."),
      },
      ["id", "inventory_order_id"]
    ),
  },
  {
    name: "list_production_run_activities",
    description:
      "Read a production run's activity timeline (reminders sent, lifecycle events, notes), newest first. Use to answer 'what happened on this run'.",
    method: "GET",
    path: "/admin/production-runs/:id/activities",
    pathParams: ["id"],
    queryParams: ["limit", "offset", "activity_type", "kind"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        limit: { type: "integer", description: "Max rows (default 100, max 500)." },
        offset: { type: "integer", description: "Pagination offset." },
        activity_type: STR("'reminder_sent' | 'lifecycle_event' | 'note' | 'system'."),
        kind: STR("Optional free-text activity kind filter."),
      },
      ["id"]
    ),
  },
  {
    name: "get_production_run_cost_summary",
    description:
      "Get a production run's computed cost rollup: material, energy, labour and partner cost, grand total and cost per unit. A per-unit partner rate is multiplied by the pieces MADE (capped at ordered); `partner.quantity_basis` says \"ordered\" while nothing has been recorded as made yet.",
    method: "GET",
    path: "/admin/production-runs/:id/cost-summary",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Production run id.") }, ["id"]),
  },
  // #2322 — profit share on partner runs made with OUR material.
  {
    name: "get_production_run_profit_share",
    description:
      "A run's profit-share position (#2322): the share of GROSS sales the partner pays us, every sale they made (qty × unit price), every payment they made us (bank transfer or cash), and what is still owed — computed, never stored, with its working. Use for runs where the PARTNER made pieces on OUR material and sells them (the reverse of a payout). 🔑 `owed: null` means no arrangement on this run; `owed: 0` with status `no_sales` means an arrangement with nothing sold yet.",
    method: "GET",
    path: "/admin/production-runs/:id/profit-share",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Production run id (prod_run_...).") }, ["id"]),
    nextSteps: ["set_production_run_profit_share", "record_production_run_sale", "record_profit_share_payment"],
  },
  {
    name: "set_production_run_profit_share",
    description:
      "Set the share (0-100) of GROSS sale price a partner pays us on a run they made with our material (#2322), e.g. 50. Pass percent: null to remove the arrangement. Sensitive: requires confirm:true. Only the percent changes; recorded sales and payments are kept, and what is owed is recomputed from them.",
    method: "POST",
    path: "/admin/production-runs/:id/profit-share",
    pathParams: ["id"],
    bodyParams: ["percent"],
    previewPath: "/admin/production-runs/:id/profit-share",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Production run id."),
        percent: {
          type: ["number", "null"],
          description: "Share of gross sales owed to us, 0-100. null removes the arrangement.",
        },
      },
      ["id", "percent"]
    ),
    sideEffects: "Writes `profit_share_percent` on the run. Changes the computed amount owed.",
    nextSteps: ["get_production_run_profit_share", "record_production_run_sale"],
  },
  {
    name: "record_production_run_sale",
    description:
      "Record pieces a partner SOLD from a profit-share run (#2322): quantity and the GROSS price of ONE piece. Sensitive: requires confirm:true. Refused when the run has no profit-share percent, or when it would report more pieces sold than the run made. Partial reports are ordinary (4 of 10 this month). A mistaken row is removed with DELETE /admin/production-runs/:id/profit-share/sales/:saleId.",
    method: "POST",
    path: "/admin/production-runs/:id/profit-share/sales",
    pathParams: ["id"],
    bodyParams: ["quantity", "unit_price", "currency_code", "sold_at", "note"],
    previewPath: "/admin/production-runs/:id/profit-share",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Production run id."),
        quantity: { type: "number", description: "Pieces sold in this line. > 0." },
        unit_price: {
          type: "number",
          description: "GROSS sale price of ONE piece, in major units (e.g. 5700 for ₹5,700) — before any of the partner's costs or fees.",
        },
        currency_code: STR("Lowercase 3-letter code. Defaults to the run's cost currency, else 'inr'."),
        sold_at: STR("ISO date-time of the sale. Defaults to now."),
        note: STR("Optional note, e.g. who bought or an invoice reference."),
      },
      ["id", "quantity", "unit_price"]
    ),
    sideEffects: "Creates a production_run_sale row; the amount owed rises by qty × unit_price × percent.",
    nextSteps: ["get_production_run_profit_share", "record_profit_share_payment"],
  },
  {
    name: "record_profit_share_payment",
    description:
      "Record money a partner PAID US against a profit-share run (#2322) — by bank transfer or cash. Recorded, not collected: no link is sent. Sensitive: requires confirm:true. Partial payments are ordinary; the balance stays open. A mistaken row is removed with DELETE /admin/production-runs/:id/profit-share/settlements/:settlementId.",
    method: "POST",
    path: "/admin/production-runs/:id/profit-share/settlements",
    pathParams: ["id"],
    bodyParams: ["amount", "method", "currency_code", "paid_at", "reference", "receipt_url", "note"],
    previewPath: "/admin/production-runs/:id/profit-share",
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Production run id."),
        amount: { type: "number", description: "Amount received, major units." },
        method: { type: "string", enum: ["bank_transfer", "cash"], description: "How it was paid." },
        currency_code: STR("Lowercase 3-letter code. Defaults to the run's cost currency, else 'inr'."),
        paid_at: STR("ISO date-time received. Defaults to now."),
        reference: STR("UTR for a bank transfer; the person who received it for cash."),
        receipt_url: STR("Optional receipt / photo URL."),
        note: STR("Optional note."),
      },
      ["id", "amount", "method"]
    ),
    sideEffects: "Creates a production_run_settlement row; the balance owed falls by the amount.",
    nextSteps: ["get_production_run_profit_share"],
  },
  // #2271 — replay completion against prod data with no side effects.
  {
    name: "preview_production_run_completion",
    description:
      "What completing a production run WOULD do, writing nothing — a GET, safe on prod. Reports: whether the completion gate would refuse; the per-size/colour split it would record (confirmed → plan → the run's only combination, else refused); the stock path (legacy single variant | one variant per size/colour | skipped with a reason); every write it would make (mint a DRAFT product and at what price, add Size/Color options, create or reuse variants, stock +N at which warehouse). On an already-completed, unbanked run it shows what the bank-unstocked-run job would do. Pass produced_quantity / rejected_quantity / produced_output ('S:1,M:2') to ask 'what if'.",
    method: "GET",
    path: "/admin/production-runs/:id/completion-preview",
    pathParams: ["id"],
    queryParams: ["produced_quantity", "rejected_quantity", "produced_output", "allow_shortfall", "notes"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        produced_quantity: { type: "number", description: "Good pieces to complete with. Defaults to what the run recorded." },
        rejected_quantity: { type: "number", description: "Rejected pieces. Defaults to what the run recorded." },
        produced_output: STR("The split per size/colour, e.g. 'S:1,M:2' or 'S/Indigo:1'."),
        allow_shortfall: STR("'true' to preview a deliberate shortfall."),
        notes: STR("Completion notes, as the shortfall gate reads them."),
      },
      ["id"]
    ),
  },
  // ----- What a run actually consumed (#1974) -----------------------------
  // `get_production_run_cost_summary` could REPORT a cost but nothing here
  // could CREATE one, so a run with no consumption logs was uncostable through
  // the MCP and `approve_production_run` refused it — correctly, and with no
  // reachable way to fix it. The rollup reads these three; now they can be
  // written. See approval-pricing.ts: price = cost per unit x 1.40.
  {
    name: "list_energy_rates",
    description:
      "List the platform's energy and LABOUR rates — the per-unit figures the run cost rollup falls back to when a consumption log carries no `unitCost` of its own. Read. 🔑 The labour rate lives here too, as `energy_type: \"labor\"`: a labour log with no unit cost is priced at this rate per hour, and if NO active labour rate exists such a log contributes ZERO to the run's cost. Check here before logging labour without a unit cost.",
    method: "GET",
    path: "/admin/energy-rates",
    queryParams: ["energy_type", "is_active", "region", "limit", "offset"],
    inputSchema: obj({
      energy_type: STR(
        "'labor' | 'energy_electricity' | 'energy_water' | 'energy_gas'."
      ),
      is_active: STR("'true' to list only active rates."),
      region: STR("Optional region filter."),
      limit: INT("Max results (default 50)."),
      offset: INT("Pagination offset."),
    }),
  },
  {
    name: "list_run_consumption_logs",
    description:
      "Read what a production run consumed — the material, energy and labour logs behind `get_production_run_cost_summary`. Read. A run with zero logs cannot be priced from its own cost, which is why approval refuses it.",
    method: "GET",
    path: "/admin/production-runs/:id/consumption-logs",
    pathParams: ["id"],
    queryParams: [
      "consumption_type",
      "is_committed",
      "consumed_by",
      "inventory_item_id",
      "limit",
      "offset",
    ],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        consumption_type: STR(
          "'sample' | 'production' | 'wastage' | 'energy_electricity' | 'energy_water' | 'energy_gas' | 'labor'."
        ),
        is_committed: STR(
          "'true' for logs already deducted from stock, 'false' for uncommitted ones."
        ),
        consumed_by: STR("Who recorded it, e.g. 'admin' or a partner id."),
        inventory_item_id: STR("Only logs against this inventory item."),
        limit: INT("Max results."),
        offset: INT("Pagination offset."),
      },
      ["id"]
    ),
  },
  {
    name: "log_run_consumption",
    description:
      "Record what a production run consumed — one material, energy or labour line. Sensitive: requires confirm:true. This is what makes a run COSTABLE: `get_production_run_cost_summary` sums these into `cost_per_unit`, and `approve_production_run` prices the minted product at cost x 1.40 from it, preferring a run's real cost over the design's typed estimate.\n\n🔴 `unitCost` is NOT resolved from the raw material. The workflow stores `unit_cost: input.unit_cost ?? null`, and the rollup prices a line with no unit cost from the raw material's own `unit_cost` if it has one. A line that neither states a cost nor has a costed material makes the run's material total UNKNOWN (`material.total: null`, `unknown` lists material) and its `cost_per_unit` null, so approval falls back to the design's estimate. Pass `unitCost` explicitly unless you have confirmed the material carries one.\n\n🔑 `inventoryItemId` is REQUIRED even for a labour or energy line, and must be a real `iitem_` id — note `list_raw_materials` returns LINK rows, so take its `inventory_item_id` field, never the `link_` id. The run's design/product anchor is read off the run itself and cannot be passed in.\n\nLogging does not deduct stock; committing does (see the commit route).",
    method: "POST",
    path: "/admin/production-runs/:id/consumption-logs",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: [
      "inventoryItemId",
      "rawMaterialId",
      "quantity",
      "quantityBasis",
      "unitCost",
      "unitOfMeasure",
      "consumptionType",
      "notes",
      "locationId",
      "consumedAt",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        inventoryItemId: STR(
          "Inventory item consumed (`iitem_...`). REQUIRED even for labour/energy lines. From list_inventory_items, or the `inventory_item_id` field of list_raw_materials — NOT its `link_...` id."
        ),
        rawMaterialId: STR("Optional raw-material id for provenance."),
        quantity: {
          type: "number",
          description:
            "How much was consumed — metres of cloth, kWh, or HOURS for a labour line. Must be positive.",
        },
        quantityBasis: STR(
          "'total' (default) or 'per_piece' — whether `quantity` is the whole run or one garment."
        ),
        unitCost: {
          type: "number",
          description:
            "Cost per unit, in the platform's costing currency (INR). Must be positive. Omit ONLY when the material carries its own unit cost or, for labour/energy, an active rate exists — otherwise this line is worth zero. See the description.",
        },
        unitOfMeasure: STR(
          "'Meter' | 'Yard' | 'Kilogram' | 'Gram' | 'Piece' | 'Roll' | 'kWh' | 'Liter' | 'Cubic_Meter' | 'Hour' | 'Other'. Use 'Hour' for labour."
        ),
        consumptionType: STR(
          "'production' (default use for a real run) | 'sample' | 'wastage' | 'labor' | 'energy_electricity' | 'energy_water' | 'energy_gas'. Material types are sample/production/wastage; these are what the rollup counts as material."
        ),
        notes: STR("Free-text note recorded on the log."),
        locationId: STR(
          "Stock location the material came from (`sloc_...`). Consumption is only ever deducted from a core location."
        ),
        consumedAt: STR(
          "When the material was actually USED, as an ISO date-time (e.g. 2026-07-14T00:00:00Z). Omit for something used now. Set it when recording a run that finished earlier: the latest-used log sets the material's unit cost on commit, so a late entry stamped today would overwrite the current price with an old one. A future date is refused."
        ),
        metadata: {
          type: "object",
          description: "Arbitrary metadata to store on the log.",
          additionalProperties: true,
        },
      },
      ["id", "inventoryItemId", "quantity"]
    ),
  },
  {
    name: "list_production_run_partner_tasks",
    description:
      "List partner tasks done FOR a production run (e.g. a photographer's shoot for a weaver's run), with each task's partner, status and cost. These are separate from the run's own steps (get_production_run_task).",
    method: "GET",
    path: "/admin/production-runs/:id/partner-tasks",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Production run id.") }, ["id"]),
  },
  {
    name: "get_production_run_task",
    description: "Get a single task belonging to a production run.",
    method: "GET",
    path: "/admin/production-runs/:id/tasks/:taskId",
    pathParams: ["id", "taskId"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        taskId: STR("Task id, e.g. 'task_...'."),
      },
      ["id", "taskId"]
    ),
  },
  {
    name: "change_order_item_design",
    description:
      "Attach, replace or DETACH the design behind an order line item, and email the customer what changed. Sensitive: requires confirm:true. 🔑 This is the ORDER line-item link (#1919) — the older cart-level link dies at checkout, which is why a paid order could never be re-pointed before. Send `design_id` to attach or replace; send an explicit **null** to detach. Omitting `design_id` is REJECTED, because a forgotten field and a deliberate detach must not look the same when the result is unlinking a garment somebody paid for. Detaching keeps the item's `metadata.design_id` provenance, so 'unlinked' stays distinguishable from 'never had a design'. 🔑 ALWAYS run with `dry_run: true` first: it returns the exact change AND the email the customer would receive, including each garment's real production state, without writing or sending. The email tells the customer the truth per garment — 'already made' only when a run actually completed; a cancelled run or no run at all is reported as not started, never as reassurance. Use `notify: false` for a correction the customer should not see.",
    method: "POST",
    path: "/admin/designs/orders/:lineItemId/design",
    pathParams: ["lineItemId"],
    write: true,
    sensitive: true,
    bodyParams: ["design_id", "notify", "dry_run"],
    inputSchema: obj(
      {
        lineItemId: STR(
          "The ORDER line item id (starts `ordli_`), from get_order or list_order_designs. NOT a cart line item (`cali_`) and not the order id."
        ),
        design_id: STR(
          "The design to point this item at. Send an explicit null to DETACH. Required — omitting it is an error, not a detach."
        ),
        notify: BOOL(
          "Whether to email the customer what changed. Defaults to true. Set false only for a correction the customer should not see."
        ),
        dry_run: BOOL(
          "Preview the change and the email WITHOUT writing the link or sending anything. Do this first."
        ),
      },
      ["lineItemId"]
    ),
  },

  // ---- Platform cost config (#1939) --------------------------------------
  {
    name: "get_platform_cost_config",
    description:
      "Read the platform's ECONOMIC POLICY — the five numbers that decide what a design costs and what a buyer pays: the platform commission, the production overhead, the fallback material cost, the custom-design markup and the approval markup. Call this BEFORE quoting, explaining or changing any price, and before answering 'what do we charge': these numbers were previously compiled into the code and this is the only place they can be read. 🔑 A null field means NOT CONFIGURED, not zero — the code falls back to its own constant, so never report a null as 'we charge nothing'. ⚠️ There are TWO markups and they are different shapes: `custom_design_markup_percent` is a PERCENT (20 = +20%) on the quote/retail path, `approval_markup_multiplier` is a MULTIPLIER (1.4 = list at 140% of cost) on the run-approval path; at ×1.40 the MARGIN is 28.6%, not 40%. Pass `at` (an ISO date) to see the policy that was in force at a past moment — that is how a price quoted months ago is explained, since the table is effective-dated and old rows are kept.",
    method: "GET",
    path: "/admin/platform-cost-config",
    queryParams: ["at"],
    inputSchema: obj({
      at: STR(
        "ISO date/time to resolve the policy AT, e.g. '2026-03-01T00:00:00Z'. Omit for the policy in force now. Use it to explain a price that was quoted under an older policy."
      ),
    }),
  },
  {
    name: "set_platform_cost_config",
    description:
      "Set the platform's next economic policy. ⚠️ THIS CHANGES WHAT CUSTOMERS PAY AND WHAT PARTNERS ARE PAID — it is not a settings tweak. Sensitive: requires confirm:true. 🔑 It INSERTS a new effective-dated policy rather than editing the current one, so every price already quoted stays explicable under the policy it was quoted under; there is deliberately no update tool. Fields you OMIT carry forward from the policy currently in force — so sending only `custom_design_markup_percent` changes the markup and leaves the other four alone. Sending a field as null UNSETS it, which makes the code fall back to its compiled-in constant; that is rarely what you want, so only send null when the intent is genuinely 'we have no policy on this'. ALWAYS call get_platform_cost_config first and tell the admin what is changing FROM and TO before you write. Pass a future `effective_from` to stage a change without applying it.",
    method: "POST",
    path: "/admin/platform-cost-config",
    write: true,
    sensitive: true,
    bodyParams: [
      "effective_from",
      "notes",
      "platform_fee_percent",
      "production_overhead_percent",
      "default_material_cost",
      "default_material_cost_currency",
      "custom_design_markup_percent",
      "approval_markup_multiplier",
    ],
    inputSchema: obj({
      effective_from: STR(
        "ISO date/time this policy takes effect. Defaults to now. A FUTURE date stages it without applying it; a PAST date back-dates a correction and inherits from whatever was in force at that moment, not from today's policy."
      ),
      notes: STR(
        "Why the policy changed — write the DECISION and who made it, not the number (the number is its own field). This is what a person reads in six months asking why a price moved."
      ),
      platform_fee_percent: {
        type: "number",
        description:
          "JYT's commission on partner production work, as a PERCENTAGE of material cost. 0 is meaningful and means 'we take no commission'; omit the field to leave it unchanged.",
      },
      production_overhead_percent: {
        type: "number",
        description:
          "Production overhead as a PERCENTAGE of material cost.",
      },
      default_material_cost: {
        type: "number",
        description:
          "Fallback per-unit material cost used ONLY when a BOM material has no resolved price (no order history, no unit cost, no consumption log). A guess standing in for a fact — raising it silently raises every design priced without real purchase data.",
      },
      default_material_cost_currency: STR(
        "Currency of default_material_cost, e.g. 'INR'. Send it whenever you send the cost — an amount with no currency cannot be added up."
      ),
      custom_design_markup_percent: {
        type: "number",
        description:
          "Markup on a custom/commissioned design, as a PERCENTAGE (20 = +20%). Applies to the quote path and, since the 2026-09-09 decision, to retail.",
      },
      approval_markup_multiplier: {
        type: "number",
        description:
          "Markup applied when an approved run's output is listed, as a MULTIPLIER on cost (1.4 = list at 140% of cost). NOT a percentage — sending 40 here would list at 40x cost. At 1.4 the margin is 28.6%.",
      },
    }),
  },

  {
    name: "get_production_run_policy",
    description:
      "Read the platform's production-run policy: which run statuses each lifecycle transition (approve, dispatch, send-to-production, accept, start, finish, decline) is allowed from.",
    method: "GET",
    path: "/admin/production-run-policy",
    inputSchema: obj({}),
  },

  // ---- Production run writes ---------------------------------------------
  {
    name: "create_production_run",
    description:
      "Create a production run for a design. Sensitive: requires confirm:true. The run starts in 'pending_review' — partners are assigned later via approve_production_run, not here.\n\n⚠️ Upstream dependencies are NOT set here, and the omission is deliberate. A run only waits on anything once it is `approved` — the release subscriber's candidate set is `status: 'approved'` — so a dependency written onto this 'pending_review' parent would never be read. Declare it per assignment on approve_production_run, or add it afterwards with update_production_run.",
    method: "POST",
    path: "/admin/production-runs",
    write: true,
    sensitive: true,
    bodyParams: [
      "design_id",
      "partner_id",
      "quantity",
      "run_type",
      "product_id",
      "variant_id",
      "order_id",
      "order_line_item_id",
      "metadata",
      "materials",
      "planned_output",
    ],
    inputSchema: obj(
      {
        design_id: STR("Design id to produce (required)."),
        partner_id: STR("Optional partner to pre-assign."),
        quantity: { type: "number", description: "Units to produce (defaults to 1)." },
        run_type: STR("'production' (default) | 'sample'."),
        product_id: STR("Optional linked product id."),
        variant_id: STR("Optional linked variant id."),
        order_id: STR("Optional originating order id."),
        order_line_item_id: STR("Optional originating order line item id."),
        metadata: { type: "object", description: "Optional key/value metadata." },
        materials: RUN_MATERIALS_PARAM,
        planned_output: RUN_PLANNED_OUTPUT_PARAM,
      },
      ["design_id"]
    ),
    sideEffects: "Creates a run in 'pending_review'. It does no work until it is approved.",
    nextSteps: ["approve_production_run", "get_production_run"],
  },
  {
    name: "update_production_run",
    description:
      "Update a production run's quantity, role, run type, assigned materials, partner cost estimate, what it waits on (goods via depends_on_inventory_order_ids, other runs via depends_on_run_ids), or correct the output the partner reported (produced_quantity / rejected_quantity). Sensitive: requires confirm:true. Structural edits (quantity/role/run_type) are REJECTED once the run has been accepted or started, and any edit is rejected on a cancelled run — but output corrections are allowed precisely BECAUSE the run is completed. Use dry_run to see the current run first.",
    method: "POST",
    path: "/admin/production-runs/:id",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    sensitive: true,
    bodyParams: [
      "quantity",
      "role",
      "run_type",
      "partner_cost_estimate",
      "cost_type",
      "produced_quantity",
      "rejected_quantity",
      "produced_output",
      "correction_reason",
      "materials",
      "depends_on_inventory_order_ids",
      "depends_on_run_ids",
      "dispatch_template_ids",
    ],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        quantity: {
          type: "number",
          description:
            "New ORDERED quantity (pre-acceptance only). This is what was asked for — to correct what was actually MADE, use produced_quantity instead.",
        },
        role: STR("New role for the run (pre-acceptance only)."),
        run_type: STR("'production' | 'sample' (pre-acceptance only)."),
        produced_quantity: {
          type: "number",
          description:
            "Correct the number of good pieces the partner reported making. Partners self-report this at completion and do over-report. Editable after completion. Feeds cost-per-unit, the design cost engine, goods-transfer quantities and the public production story, so pass correction_reason too.",
        },
        rejected_quantity: {
          type: "number",
          description: "Correct the number of rejected pieces the partner reported.",
        },
        produced_output: {
          type: "array",
          description:
            "Correct the per-size/colour split of what a COMPLETED run made, e.g. a piece recorded as Kala Cotton Red that is really Kala Cotton Greens Light. REPLACES the whole split. Lines must use the run's own size/colour names (see its snapshot) and add up to its good units (produced_quantity). Does NOT re-post stock. Pass correction_reason.",
          items: {
            type: "object",
            properties: {
              size_label: { type: "string", description: "One of the run's sizes, or omit if it has none." },
              color: { type: "string", description: "One of the run's colour names, or omit if it has none." },
              quantity: { type: "number", description: "Pieces of this combination." },
            },
            required: ["quantity"],
          },
        },
        correction_reason: STR(
          "Why the reported output is being corrected (e.g. 'physical count was 3'). Recorded on the run's activity timeline alongside the before/after values."
        ),
        partner_cost_estimate: {
          type: "number",
          description:
            "Partner cost estimate. REQUIRES cost_type alongside it unless the run already carries one — the route refuses a cost with no type, because 'per_unit' and 'total' differ by the run quantity and a per-piece rate stored as a total is paid once. Note: the dispatcher drops null arguments, so this tool can set a cost but not clear one — clear it from the admin UI.",
        },
        cost_type: STR(
          "How partner_cost_estimate is expressed: 'per_unit' (a rate per finished piece — multiply by quantity to get the payout) or 'total' (the whole run). Send it whenever you send a cost; there is no safe default, and the run's stored default is 'total'."
        ),
        materials: {
          ...RUN_MATERIALS_PARAM,
          description:
            RUN_MATERIALS_PARAM.description +
            " REPLACES the run's whole allocation — it is not merged, so send the complete list. Send [] to clear it and make the run unconstrained again. ADD-ONLY once the partner has accepted or started (#2111): you may issue MORE material to a running job, but removing an item, lowering a quantity or changing its location is refused. Before acceptance it is freely replaceable.",
        },
        depends_on_inventory_order_ids: {
          ...RUN_INVENTORY_DEPENDENCY_PARAM,
          description:
            RUN_INVENTORY_DEPENDENCY_PARAM.description +
            "\n\nOn THIS tool: REPLACES the whole list, and `[]` clears it — which is how you unblock a run by hand when the supply order is cancelled rather than delivered. Pre-acceptance only, and for a stronger reason than the other frozen fields: the dependency is read ONLY at dispatch and at release (candidates limited to `approved`), so setting one on a started or completed run would record a wait nothing will ever read.",
        },
        depends_on_run_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Other PRODUCTION RUNS this run waits on (prod_run_ ids — the partner's CHILD run, not the parent). The run stays approved and undispatched until every listed run is `completed`, then dispatches itself with its recorded templates — or, if it has none, a person is told to dispatch it by hand. The upstream may sit under ANY parent.\n\nUse it for stages on the SAME pieces in sequence (embroider → stitch), which assignment `order` cannot express because it splits pieces between partners. REPLACES the whole list; `[]` clears it.\n\nRefused: a run waiting on itself, an id that is not a run, a CANCELLED run (it never completes), and anything that makes a loop. Pre-acceptance only. ⚠️ If every listed run is ALREADY completed, saving this dispatches the run immediately and messages its partner — the response's `dependency_release` says so.",
        },
        dispatch_template_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Task template IDS (from list_task_templates) this run will be dispatched with when its waits are met. Without them a released run lands as 'ready, dispatch by hand' and an admin is notified instead — so set them together with depends_on_run_ids for a hand-over that needs nobody. Only while the run is approved and not yet dispatched; unknown ids are refused. ⚠️ If the run's waits are ALREADY met, saving this dispatches it immediately and messages its partner.",
        },
      },
      ["id"]
    ),
  },
  {
    name: "approve_production_run",
    description:
      "Approve a production run and assign partners to it. THIS is where partner assignment happens: each assignment fans out a child run, and children carrying template_names are auto-dispatched. Sensitive: requires confirm:true. Use dry_run to see the current run first.",
    method: "POST",
    path: "/admin/production-runs/:id/approve",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    sensitive: true,
    bodyParams: ["assignments"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        assignments: {
          type: "array",
          description:
            "Partner assignments. Each: { partner_id (required), role?, quantity?, order? (dispatch sequence), template_ids?/template_names? (task templates to auto-dispatch; omit or null for none), materials? (the subset of the design's inventory THIS partner is sent) }. Different partners can be given different materials from the same design — that is what makes this an assignment rather than a copy of the design.",
          items: obj(
            {
              partner_id: STR("Partner to assign (required)."),
              role: STR("Role this partner plays in the run."),
              quantity: { type: "number", description: "Units for this partner." },
              order: {
                type: "integer",
                description:
                  "Dispatch sequence position — and the ONLY way to express a run-to-run dependency. Approval turns it into `depends_on_run_ids`: every child at order N waits on every child at the order below it, met at `completed`. `order` SPLITS the pieces between partners; for two partners working the SAME pieces in turn (embroider, then stitch), create the runs and then attach the wait with update_production_run's depends_on_run_ids.",
              },
              template_names: {
                type: "array",
                items: { type: "string" },
                description: "Task templates to instantiate and auto-dispatch for this partner. A name may match two templates, and dispatch REFUSES an ambiguous one — prefer template_ids.",
              },
              template_ids: {
                type: "array",
                items: { type: "string" },
                description: "The same selection BY ID, and the preferred form (#1268): an id survives a rename and cannot be ambiguous. Wins over template_names when both are sent.",
              },
              materials: RUN_MATERIALS_PARAM,
              depends_on_inventory_order_ids: RUN_INVENTORY_DEPENDENCY_PARAM,
            },
            ["partner_id"]
          ),
        },
      },
      ["id"]
    ),
    sideEffects: "Creates one child run per assignment and auto-dispatches those with template_names — skipped for the WHOLE batch if any child carries an upstream edge (an assignment `order`, or depends_on_inventory_order_ids), because those must be sequenced rather than started together.",
    nextSteps: ["send_production_run_to_production", "start_production_run_dispatch"],
  },
  {
    name: "send_production_run_to_production",
    description:
      "Instantiate task templates on an approved production run — this creates the partner's tasks and hands the run over. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/production-runs/:id/send-to-production",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    sensitive: true,
    bodyParams: ["template_names", "template_ids"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        template_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Task template IDS to instantiate — PREFERRED, and the only way to pick between two same-named templates. Get them from list_task_templates. Wins over template_names.",
        },
        template_names: {
          type: "array",
          items: { type: "string" },
          description:
            "Task template names to instantiate. ⚠️ A name that matches MORE THAN ONE template (e.g. 'Stitching', which exists in both Pre Production and Production) is REJECTED — the dispatch fails and nothing is created. Use template_ids for those.",
        },
      },
      ["id"]
    ),
    sideEffects: "Creates partner tasks from the templates and notifies the assigned partner.",
  },
  {
    name: "add_production_run_steps",
    description:
      "Give steps (tasks) to a production run that is ALREADY with its maker (sent, accepted or in progress) and has none — e.g. a maker's estimate job or a partner's own run made before runs got steps. Uses the same task creator as dispatch. Does NOT change the run's status and does NOT message the maker again. Refused (409) when the run already has steps; asking again for exactly the steps it has answers already:true and writes nothing. For a run still waiting for dispatch use send_production_run_to_production. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/production-runs/:id/add-steps",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    sensitive: true,
    bodyParams: ["template_ids"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        template_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Task template ids in the order the maker works them (from list_task_templates; JYT's or the run partner's own). Leave out for JYT's defaults for the job's technique (stitching: Pattern Cutting, Stitching, Finishing, Quality Check, JYT Quality Check).",
        },
      },
      ["id"]
    ),
    sideEffects: "Creates the run's parent task and one child task per step, linked to the run, its partner and design. No status change, no message.",
  },
  {
    name: "list_task_templates",
    description:
      "List the task templates available to dispatch a production run with, ORGANISED BY CATEGORY — the catalogue of process steps. Categories are the real structure: 'Pre Production' (Sampling, Cutting, Measurement, Stitching, Embroidery and Painting), 'Production' (Research, Pattern Cutting, Stitching, Finishing, Quality Check, Block Printing), 'Design Orders' and 'Partner Orders' (the partner-* lifecycle templates). Every tool that takes template_names needs names FROM HERE: a name that does not exist fails the dispatch with 'Missing task templates'. Use it to show the user a real choice instead of guessing. ⚠️ A NAME ALONE MAY NOT IDENTIFY A TEMPLATE — 'Stitching' exists in BOTH Pre Production and Production, and they are different steps. Always read `category.name` alongside the name, present the category to the user when a name is duplicated, and narrow with category_name when you know which stage you mean.",
    method: "GET",
    path: "/admin/task-templates",
    // ONLY the filters the handler actually forwards. `limit`, `offset`,
    // `fields` and `expand` are accepted by the route and then DROPPED —
    // listTaskTemplatesStep discards `input.config` — so declaring them would
    // silently ignore the model's paging, the same defect as #1172. The route
    // returns every template.
    queryParams: ["name", "priority", "category_id", "category_name"],
    inputSchema: obj({
      name: STR(
        "Exact template name. Omit to get every template — the list is small and unpaginated."
      ),
      category_name: STR(
        "Only templates in this category, BY NAME: 'Pre Production' | 'Production' | 'Design Orders' | 'Partner Orders' | 'Research'. The way to disambiguate a name that exists in more than one category."
      ),
      priority: STR("Filter by priority: 'low' | 'medium' | 'high'."),
      category_id: STR(
        "Only templates in this category, by id. Prefer category_name unless you already hold an id."
      ),
    }),
    nextSteps: [
      "redispatch_parked_production_runs",
      "send_production_run_to_production",
      "resume_production_run_dispatch",
    ],
  },
  {
    name: "create_task_template",
    description:
      "Create a task template — a reusable process step that production-run dispatch can attach to a run. Use it when the work a run needs has no template yet (a photoshoot stage, a new finishing service), because dispatch resolves templates BY NAME and a name that does not exist fails the whole dispatch with 'Missing task templates'. 🔑 ALWAYS call list_task_templates first: 23+ already exist, names are not unique across categories, and creating a near-duplicate ('Stitching' when 'Stitching (Pre Production)' is what you meant) makes every later dispatch ambiguous. Give the template a `category_id` from that listing when the category already exists. ⚠️ If it does NOT exist, pass `category` (a NAME) instead and the route CREATES it — `checkCategory` looks the name up and creates a category when nothing matches. That is real power and a real hazard: a name that differs by so much as a space ('Photoshoot' when 'Photo Shoot' exists) silently creates a SECOND category and splits the taxonomy, and nothing over HTTP can merge or rename them afterwards (the categories route is read-only). So call list_task_templates first and reuse an EXACT existing name; pass `category` only when you have confirmed the category is genuinely absent. Cost and duration are what make a step accountable rather than a checkbox: `estimated_cost` + `cost_currency` and `estimated_duration` (MINUTES) are copied onto every task dispatched from it. ⚠️ `required_fields` must be an OBJECT here — the route's validator declares `z.record`, so the ARRAY form used by the in-process seeds (ship-to-next-location, the photoshoot templates) is REJECTED with a 400. A template needing array-shaped field configs has to be seeded, not created here. [sensitive: requires confirm:true]",
    method: "POST",
    path: "/admin/task-templates",
    bodyParams: [
      "name",
      "description",
      "category",
      "category_id",
      "estimated_duration",
      "estimated_cost",
      "cost_currency",
      "priority",
      "required_fields",
      "eventable",
      "notifiable",
      "message_template",
      "metadata",
      "done_by",
    ],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        done_by: {
          type: "string",
          enum: ["partner", "jyt"],
          description:
            "Who completes tasks made from it: 'partner' (default, the maker) or 'jyt' (JYT staff, e.g. 'JYT Quality Check'). A partner can never accept, finish or complete a 'jyt' task; only admin ticks it.",
        },
        name: STR(
          "The template's name. This is the DISPATCH KEY — runs are dispatched by name, so make it unambiguous across categories (prefer 'Stitching (Finishing)' over 'Stitching'). Required."
        ),
        description: STR(
          "What the step actually involves, written for the partner who will do it. Required by the route — not optional."
        ),
        category: STR(
          "The category this step belongs to, BY NAME — use this only when the category does not exist yet, because the route CREATES it when no category matches the name. Match an existing name EXACTLY or you create a duplicate that cannot be merged over HTTP. Ignored when category_id is given and resolves."
        ),
        category_id: STR(
          "The category this step belongs to, from list_task_templates' `category.id`. Prefer this whenever the category already exists — an id cannot typo into a new category the way a name can. Omit both only for a deliberately uncategorised step."
        ),
        estimated_duration: INT(
          "Expected hands-on time in MINUTES — not hours, and not elapsed/transit time. Copied onto each dispatched task."
        ),
        estimated_cost: {
          type: "number",
          description:
            "Default cost of this step, per task, in `cost_currency`. Omit for our own time rather than sending 0 — a 0 asserts the step is free, which is a different claim from 'not costed'.",
        },
        cost_currency: STR(
          "Currency of estimated_cost, e.g. 'INR'. Send it whenever estimated_cost is set; a cost with no currency cannot be added up."
        ),
        priority: STR("'low' | 'medium' | 'high'. Defaults to 'medium'."),
        required_fields: {
          type: "object",
          description:
            "Field configuration the task collects, as an OBJECT keyed by field name. ⚠️ An ARRAY is rejected by the validator (see the tool description) even though the seeded templates carry one.",
          additionalProperties: true,
        },
        eventable: BOOL("Whether completing this task emits an event."),
        notifiable: BOOL("Whether this task notifies the assignee."),
        message_template: STR(
          "Notification body, with {{placeholders}} — e.g. 'Order {{order_id}} has been sent to partner.'"
        ),
        metadata: {
          type: "object",
          description:
            "Free-form template metadata. Conventionally carries `entity` (what it attaches to, e.g. 'production_run') and, for a step the partner UI renders a real form for, `action` + `endpoint`.",
          additionalProperties: true,
        },
      },
      ["name", "description"]
    ),
    sideEffects:
      "Creates a task template that becomes dispatchable by name immediately. It is not attached to any run until a dispatch names it.",
    nextSteps: ["list_task_templates", "send_production_run_to_production"],
  },
  {
    name: "assign_production_run_partner",
    description:
      "Assign — or RE-assign — one production run to a partner. The single-run counterpart to redispatch_parked_production_runs, and the only way a run parked in 'awaiting_reassignment' gets back out. Unlike that batch tool this takes an explicit partner_id, so it can send the run somewhere NEW as well as back to the partner who let it lapse; pass the same partner to mean 'send it to them again'. 🔴 THE RUN LANDS ON `approved`, NOT `sent_to_partner` — nothing is messaged and no tasks are created by this call. Dispatch is what collects templates and templates are what seed the partner's tasks, so the next step is send_production_run_to_production (or redispatch_parked_production_runs, which does assign + dispatch in one). ⚠️ update_production_run deliberately does NOT forward partner_id: ownership moves through this guarded route, which runs the assignment workflow, checks the policy's assign_partner_from list and records the change on the run's activity feed. Refused once a run has been accepted or reached a terminal state. [sensitive: requires confirm:true]",
    method: "POST",
    path: "/admin/production-runs/:id/assign-partner",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    sensitive: true,
    bodyParams: ["partner_id", "note"],
    inputSchema: obj(
      {
        id: STR("Production run id, e.g. 'prod_run_...'."),
        partner_id: STR(
          "The partner to give the run to, e.g. '01FAKE9005...'. May be the partner it was already parked from — that is the ordinary 'they say they will take it now' case. Required."
        ),
        note: STR(
          "Why, in a human's words. Recorded on the run's activity feed, so it is what a later session reads when it asks why ownership moved. Max 500 characters."
        ),
      },
      ["id", "partner_id"]
    ),
    sideEffects:
      "Sets partner_id, moves the run to `approved`, clears the parked cancellation reason and resets reassign_retry_count, keeping the prior owner on previous_partner_id. Tells the partner NOTHING on its own — dispatch does that.",
    nextSteps: [
      "send_production_run_to_production",
      "redispatch_parked_production_runs",
    ],
  },
  {
    name: "redispatch_parked_production_runs",
    description:
      "Re-send production runs parked in 'awaiting_reassignment' back to the PARTNER THEY CAME FROM, and dispatch them again — the batch answer to 'this partner says they'll take their lapsed runs now'. Each run goes to its own previous_partner_id; partner_id only FILTERS which parked runs are considered, so this can never hand one partner's work to another. THE DRY-RUN RECOVERS WHAT EACH RUN WAS DISPATCHED WITH LAST TIME (from its own tasks) and lists every available template, so you can show the user a real selection instead of asking them to remember: read `would_redispatch[].previous_template_names` and `available_template_names`. Then confirm with use_previous_templates:true to send each run back with ITS OWN set (parked runs usually do NOT share one), or template_names/template_ids to override them all. Recovered history dispatches by template ID where it identified one, so a run that used 'Stitching (Production)' cannot come back as 'Stitching (Pre Production)'; a run that would go out on an AMBIGUOUS name is reported as would_fail_on_ambiguous_name and must be given template_ids. Dry-run by default. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/production-runs/redispatch-parked",
    write: true,
    sensitive: true,
    bodyParams: [
      "partner_id",
      "template_names",
      "template_ids",
      "use_previous_templates",
      "limit",
      "note",
      "dry_run",
      "confirm",
    ],
    inputSchema: obj({
      partner_id: STR(
        "Only consider runs parked FROM this partner. Omit for every parked run."
      ),
      template_names: {
        type: "array",
        items: { type: "string" },
        description:
          "Dispatch EVERY selected run with these templates, overriding recovered history. Use only when the runs really should share one set — otherwise prefer use_previous_templates. ⚠️ An ambiguous name is REJECTED at dispatch; use template_ids for those.",
      },
      template_ids: {
        type: "array",
        items: { type: "string" },
        description:
          "The same override BY ID — unambiguous, and what to use when a name matches two templates. Wins over template_names. Ids come from list_task_templates or the dry-run's available_templates_by_category[].templates[].id.",
      },
      use_previous_templates: {
        type: "boolean",
        description:
          "Dispatch each run with the templates IT used last time, recovered per run from its own tasks. The safe way to re-send a mixed batch end-to-end.",
      },
      limit: { type: "integer", description: "Cap how many runs are re-sent." },
      note: STR("Admin note recorded on each run's activity feed."),
      dry_run: {
        type: "boolean",
        description: "Default true — preview which runs would be re-sent.",
      },
      confirm: { type: "boolean", description: "Required to actually re-send." },
    }),
    sideEffects:
      "Assigns each run to its previous partner and starts dispatch, which notifies the partner. Runs dispatched with no template selection (neither template_names nor a recoverable history under use_previous_templates) stay in 'awaiting_templates' until resume_production_run_dispatch is called with the returned transaction_id.",
    nextSteps: [
      "list_task_templates",
      "resume_production_run_dispatch",
      "list_production_runs",
    ],
  },
  {
    name: "start_production_run_dispatch",
    description:
      "Begin the interactive dispatch of a production run. Returns a transaction_id and PARKS the workflow with the run in 'awaiting_templates' — you MUST follow up with resume_production_run_dispatch or the run stays stuck. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/production-runs/:id/start-dispatch",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Production run id.") }, ["id"]),
    sideEffects: "Leaves the run parked in dispatch_state 'awaiting_templates' until resume_production_run_dispatch is called with the returned transaction_id.",
    nextSteps: ["resume_production_run_dispatch"],
  },
  {
    name: "resume_production_run_dispatch",
    description:
      "Complete a parked dispatch by supplying the chosen task templates. Requires the transaction_id returned by start_production_run_dispatch. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/production-runs/:id/resume-dispatch",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["template_names", "template_ids", "transaction_id"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        template_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Task template IDS to dispatch — PREFERRED. The only unambiguous selection; wins over template_names.",
        },
        template_names: {
          type: "array",
          items: { type: "string" },
          description:
            "Task template names to dispatch. ⚠️ An ambiguous name (one matching several templates, like 'Stitching') is REJECTED rather than guessed at — pass template_ids instead.",
        },
        transaction_id: STR("The transaction_id returned by start_production_run_dispatch (required)."),
      },
      ["id", "transaction_id"]
    ),
  },
  {
    name: "accept_production_run",
    description:
      "Accept a production run ON THE PARTNER'S BEHALF, when they agreed by phone or in person and will not press Accept themselves. Sensitive: requires confirm:true. Only a run that has been sent to its partner (status sent_to_partner) can be accepted. Accepting LOCKS the agreed rate, so check partner_cost_estimate with get_production_run first. It moves the run to in_progress but does not stamp the start of work: follow with start_production_run.",
    method: "POST",
    path: "/admin/production-runs/:id/accept",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    sensitive: true,
    bodyParams: [],
    inputSchema: obj({ id: STR("Production run id (the partner's run, not the parent).") }, ["id"]),
    sideEffects: "Sets status in_progress, stamps accepted_at and records that an admin accepted for the partner. Holds the run's issued materials. Posts a notice to the admin feed. Sends the partner no message. Usually followed by: start_production_run.",
  },
  {
    name: "start_production_run",
    description:
      "Start work on a production run ON THE PARTNER'S BEHALF: stamps when work began on an accepted run. Sensitive: requires confirm:true. The run must be accepted first (accept_production_run, or the partner's own Accept). Not the same as start_production_run_dispatch, which only prepares the task-template choice before a run is sent.",
    method: "POST",
    path: "/admin/production-runs/:id/start",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    sensitive: true,
    bodyParams: [],
    inputSchema: obj({ id: STR("Production run id (the partner's run, not the parent).") }, ["id"]),
    sideEffects: "Stamps started_at and moves the design to In_Development (Sample_Production for a sample run). Posts a notice to the admin feed. Sends the partner no message.",
  },
  {
    name: "cancel_production_run",
    description:
      "Cancel a production run, its open tasks and all of its child runs. PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, and is only available when ADMIN_MCP_ENABLE_DANGEROUS is enabled. Cascades to the parent run when every sibling is terminal. Always dry_run first.",
    method: "POST",
    path: "/admin/production-runs/:id/cancel",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    dangerous: true,
    // The dangerous rail's `reason` doubles as the route's cancellation reason:
    // it is injected onto the schema by buildToolInputSchema and picked up here
    // as a body param, so the audited "why" is what gets persisted on the run.
    bodyParams: ["reason"],
    inputSchema: obj({ id: STR("Production run id to cancel.") }, ["id"]),
    sideEffects: "Cancels the run's non-terminal tasks, cascades to child runs, mirrors the state to the unified order and emits production_run.cancelled. Cancelled runs are terminal — they cannot be reopened.",
  },
  {
    name: "update_production_run_task",
    description:
      "Update a task on a production run (title, description, status, priority, dates). Sensitive: requires confirm:true. Use dry_run to see the current task first. NOTE: this route does not validate enums server-side — only send the documented values.",
    method: "POST",
    path: "/admin/production-runs/:id/tasks/:taskId",
    pathParams: ["id", "taskId"],
    previewPath: "/admin/production-runs/:id/tasks/:taskId",
    write: true,
    sensitive: true,
    bodyParams: [
      "title",
      "description",
      "status",
      "priority",
      "start_date",
      "end_date",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        taskId: STR("Task id, e.g. 'task_...'."),
        title: STR("New title."),
        description: STR("New description."),
        status: STR(
          "New status — one of exactly: 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'accepted' | 'blocked'."
        ),
        priority: STR("New priority — one of exactly: 'low' | 'medium' | 'high'."),
        start_date: STR("New start date (ISO string)."),
        end_date: STR("New due date (ISO string)."),
        metadata: { type: "object", description: "Metadata to merge." },
      },
      ["id", "taskId"]
    ),
  },
  {
    name: "update_production_run_policy",
    description:
      "Replace the platform-wide production-run policy config (which statuses each lifecycle transition is allowed from). This is a FULL REPLACE, not a merge, and it affects every run on the platform. Sensitive: requires confirm:true. Always call get_production_run_policy and dry_run first.",
    method: "PUT",
    path: "/admin/production-run-policy",
    previewPath: "/admin/production-run-policy",
    write: true,
    sensitive: true,
    bodyParams: ["config"],
    inputSchema: obj(
      {
        config: {
          type: "object",
          description:
            "The COMPLETE replacement policy config, e.g. { transitions: { approve_from: [...], dispatch_from: [...] } }. Read the current one with get_production_run_policy and send it back with your edits applied.",
        },
      },
      ["config"]
    ),
    sideEffects: "Overwrites the singleton policy for ALL production runs; omitted keys are lost, not preserved.",
  },

  // ===== Design ORDERS (#1970 PR10): the create half ======================
  // A "design order" is not an entity — it is a CART carrying custom-priced
  // design line items, shared with the buyer as a link they agree to before it
  // becomes an order. Until now the whole create half was invisible here: the
  // agent could read an order's designs and send them to production, but could
  // not create the order, attach the buyer, price it, or convert it. Every one
  // of those was admin-UI-only, so an operator asking for a design order over
  // chat had to be sent to a screen.
  //
  // 🔴 The buyer lives in TWO places — the design↔customer link AND
  // `cart.customer_id` — and the detail read falls back between them, so a
  // write that touches one side leaves an order that reads as owned on screen
  // and checks out ANONYMOUS (or the reverse). `attach_design_order_customer`
  // wraps the route that writes both, cart first. Never write one side by hand.
  {
    name: "list_design_orders",
    description:
      "List design orders — the carts carrying custom-priced design line items, each with its buyer (if attached), price and whether it has been converted to a real order yet. Start here to find a `lineItemId` for the mutation tools below.",
    method: "GET",
    path: "/admin/designs/orders",
    queryParams: ["limit", "offset"],
    inputSchema: obj({
      limit: INT("Max results (default 20)."),
      offset: INT("Pagination offset."),
    }),
    nextSteps: ["get_design_order", "attach_design_order_customer"],
  },
  {
    name: "get_design_order",
    description:
      "Get one design order by its LINE ITEM id: the design behind it, the buyer resolved across all three sources (design↔customer link, cart.customer_id, the converted order's customer), the price, and whether it is converted. Read this before any mutation — the mutation tools refuse a converted order with 409.",
    method: "GET",
    path: "/admin/designs/orders/:lineItemId",
    pathParams: ["lineItemId"],
    inputSchema: obj(
      {
        lineItemId: STR(
          "The design order's CART line item id (starts `cali_`), from list_design_orders. Not an order line item (`ordli_`) and not a cart id."
        ),
      },
      ["lineItemId"]
    ),
  },
  {
    name: "preview_design_order",
    description:
      "Price a design order WITHOUT creating anything: what each selected design would cost, in which currency, and the order total. Read-only and free of side effects — use it to check a price before `create_design_order`, especially when passing `price_overrides`.",
    method: "POST",
    path: "/admin/designs/draft-order/preview",
    bodyParams: [
      "design_ids",
      "product_lines",
      "currency_code",
      "price_overrides",
      "quantities",
      "override_currency",
      "country_code",
      "deposit_pct",
      "deposit_amount",
      "balance_trigger",
    ],
    inputSchema: obj(
      {
        design_ids: {
          type: "array",
          items: { type: "string" },
          description: "Designs to price into one order.",
        },
        product_lines: {
          type: "array",
          description:
            "#2595 — shop products (one variant each) to sell on this order instead of minting a design for them. Each: { variant_id, price (unit, MAJOR units, in override_currency else the order's currency), quantity? (default 1), fulfil: 'stock' | 'make', partner_id? (make only: who makes it), design_id? (only when the product sits under several designs) }. The line shows the SHOP name and size, e.g. 'Tangaliya Weave Shirt (M)'. 'stock' takes the piece off the shelf when the order is placed (so the shop stops overselling a one-of-one); 'make' makes a run for that product with its partner when the order is produced. A product line is never refused as 'already in checkout'. The product must have a design behind it.",
          items: {
            type: "object",
            properties: {
              variant_id: { type: "string" },
              price: { type: "number" },
              quantity: { type: "integer" },
              fulfil: { type: "string", enum: ["stock", "make"] },
              partner_id: { type: "string" },
              design_id: { type: "string" },
            },
            required: ["variant_id", "price", "fulfil"],
          },
        },
        currency_code: STR(
          "Currency for the order, e.g. 'inr'. Defaults to the house store's default."
        ),
        price_overrides: {
          type: "object",
          description:
            "Per-design unit price override, as { design_id: price } in MAJOR units. Use when the agreed price is not the design's estimated cost.",
        },
        quantities: {
          type: "object",
          description:
            "Pieces per design, { design_id: n } — whole numbers from 1 to 10,000. The price (override or estimate) stays PER PIECE: a batch of 6 at 1,000 each is quantities {id: 6} with price_overrides {id: 1000}, not one piece at 6,000. A design not named is one piece.",
          additionalProperties: { type: "integer", minimum: 1, maximum: 10000 },
        },
        override_currency: STR(
          "Currency that `price_overrides` are expressed in. Defaults to the store default — set it whenever you set overrides, or the number is valued by one currency and labelled by another."
        ),
        country_code: STR(
          "ISO-2 country the buyer purchases from, e.g. 'se'. 🔑 SET IT. The cart carries the country, and without one `resolveCartCheckoutLink` refuses to build a link at all — the order is created and `checkout_url` comes back null. A hand-written URL does not rescue it either: the storefront re-resolves the region from the cart and a Swedish buyer lands on /al/. Must be a country the order's own region serves."
        ),
        deposit_pct: {
          type: "number",
          description:
            "Optional: preview a deposit of this % (0–100, exclusive). Returned as `deposit` — split of the PRE-tax total; nothing is saved.",
        },
        deposit_amount: {
          type: "number",
          description: "Optional: preview a FIXED deposit instead of deposit_pct.",
        },
        balance_trigger: {
          type: "string",
          enum: ["manual", "dispatch"],
          description: "With a deposit only: when the balance would be asked for.",
        },
      },
      []
    ),
    nextSteps: ["create_design_order"],
  },
  {
    name: "create_design_order",
    description: [
      "Collate one or more designs into a single design order (a draft cart the buyer agrees to before it becomes an order). Sensitive: requires confirm:true. Run `preview_design_order` first to see the price.",
      "",
      "🔑 The buyer is OPTIONAL and leaving it off is ordinary — a design order with no customer is a draft somebody is attached to later, at checkout or when the order is claimed. What is NOT ordinary is a cart attached to the WRONG customer, so never pass a `customer_id` you are not sure of; attach it afterwards with `attach_design_order_customer`.",
      "",
      "⚠️ Passing a `customer_id` attaches the buyer AND sends them the design-order email with a checkout link. Do not pass one unless the operator has said the customer should be emailed.",
      "",
      "🔑 Pass `country_code`. Without it the cart names no country, `checkout_url` comes back null and the buyer cannot be sent anywhere — which then needs the `set-design-order-country` maintenance job to repair by hand. This is what happened to the €91 EUR order minted 2026-09-19.",
      "",
      "Refuses designs that are already in an open checkout rather than creating a second cart for them. Shop products go in `product_lines` (#2595), not as designs: they keep the shop name and size, are never refused as 'already in checkout', and either come off the shelf (`fulfil: 'stock'`) or are made to order by a partner (`fulfil: 'make'`).",
      "",
      "💰 DEPOSIT AT CREATION: pass `deposit_pct` (e.g. 50) OR `deposit_amount` (fixed, in the order's currency), and optionally `balance_trigger` ('manual' default | 'dispatch'). The deposit is set BEFORE the PayU link and the email, so the first link charges ONLY the deposit and the email states the deposit due now, the balance and when it is due. 🔴 If the operator has agreed a deposit, pass it here — creating without it and setting it later means the buyer's first link asks for the full total. If the deposit is refused (e.g. a fixed amount not below the real total) the order still exists but NOTHING is sent; the error names the cart — fix it with set_design_order_deposit.",
    ].join("\n"),
    method: "POST",
    path: "/admin/designs/draft-order",
    write: true,
    sensitive: true,
    bodyParams: [
      "design_ids",
      "product_lines",
      "customer_id",
      "currency_code",
      "price_overrides",
      "quantities",
      "override_currency",
      "country_code",
      "deposit_pct",
      "deposit_amount",
      "balance_trigger",
    ],
    inputSchema: obj(
      {
        design_ids: {
          type: "array",
          items: { type: "string" },
          description: "Designs to collate into ONE order. Give designs, product_lines, or both.",
        },
        customer_id: STR(
          "Optional buyer. Attaching one here also EMAILS them a checkout link — omit it to create the order unattached and decide separately."
        ),
        product_lines: {
          type: "array",
          description:
            "#2595 — shop products (one variant each) to sell on this order instead of minting a design for them. Each: { variant_id, price (unit, MAJOR units, in override_currency else the order's currency), quantity? (default 1), fulfil: 'stock' | 'make', partner_id? (make only: who makes it), design_id? (only when the product sits under several designs) }. The line shows the SHOP name and size, e.g. 'Tangaliya Weave Shirt (M)'. 'stock' takes the piece off the shelf when the order is placed (so the shop stops overselling a one-of-one); 'make' makes a run for that product with its partner when the order is produced. A product line is never refused as 'already in checkout'. The product must have a design behind it.",
          items: {
            type: "object",
            properties: {
              variant_id: { type: "string" },
              price: { type: "number" },
              quantity: { type: "integer" },
              fulfil: { type: "string", enum: ["stock", "make"] },
              partner_id: { type: "string" },
              design_id: { type: "string" },
            },
            required: ["variant_id", "price", "fulfil"],
          },
        },
        currency_code: STR(
          "Currency for the order, e.g. 'inr'. Defaults to the house store's default."
        ),
        price_overrides: {
          type: "object",
          description:
            "Per-design unit price override, as { design_id: price } in MAJOR units.",
        },
        quantities: {
          type: "object",
          description:
            "Pieces per design, { design_id: n } — whole numbers from 1 to 10,000. The price (override or estimate) stays PER PIECE: a batch of 6 at 1,000 each is quantities {id: 6} with price_overrides {id: 1000}, not one piece at 6,000. A design not named is one piece.",
          additionalProperties: { type: "integer", minimum: 1, maximum: 10000 },
        },
        override_currency: STR(
          "Currency that `price_overrides` are expressed in. Set it whenever you set overrides."
        ),
        country_code: STR(
          "ISO-2 country the buyer purchases from, e.g. 'se'. 🔑 SET IT. The cart carries the country, and without one `resolveCartCheckoutLink` refuses to build a link at all — the order is created and `checkout_url` comes back null. A hand-written URL does not rescue it either: the storefront re-resolves the region from the cart and a Swedish buyer lands on /al/. Must be a country the order's own region serves."
        ),
        deposit_pct: {
          type: "number",
          description:
            "Optional deposit: percentage of the total (tax included) collected now, greater than 0 and less than 100. Follows the live total. Instead of deposit_amount.",
        },
        deposit_amount: {
          type: "number",
          description:
            "Optional FIXED deposit in the order's currency, above 0 and below the total. Instead of deposit_pct.",
        },
        balance_trigger: {
          type: "string",
          enum: ["manual", "dispatch"],
          description:
            "With a deposit only: 'manual' (default — raised with request_order_balance) or 'dispatch' (raised when the order ships). The email tells the buyer which.",
        },
      },
      []
    ),
    sideEffects:
      "Creates a cart with one custom-priced line item per design and per product line (a from-stock product line carries its variant, so its stock is reserved when the order is placed); with a deposit, opens its payment schedule before any link or email. With a customer_id, also attaches the buyer and emails them a checkout link (and PayU link for INR) for what is due now.",
    nextSteps: ["get_design_order", "attach_design_order_customer"],
  },
  {
    name: "attach_design_order_customer",
    description: [
      "Attach a buyer to an existing design order, or DETACH one by sending `customer_id: null`. Sensitive: requires confirm:true.",
      "",
      "🔑 Writes BOTH sides — `cart.customer_id` and the design↔customer link — cart first. The detail read falls back between them, so a one-sided write leaves an order that reads as owned on screen and checks out ANONYMOUS. This is the only correct way to set a design order's buyer.",
      "",
      "The link is a list on both sides, so attaching also dismisses stale buyer links rather than accumulating them — otherwise the reader takes row [0] and whose order it is becomes a lottery.",
      "",
      "Refuses a CONVERTED design order with 409: once the order exists, change the customer on the order itself. Surface that message verbatim — a generic failure leaves an operator retrying something that can never succeed.",
    ].join("\n"),
    method: "POST",
    path: "/admin/designs/orders/:lineItemId/customer",
    pathParams: ["lineItemId"],
    write: true,
    sensitive: true,
    bodyParams: ["customer_id"],
    inputSchema: obj(
      {
        lineItemId: STR("The design order's cart line item id (`cali_...`)."),
        customer_id: STR(
          "Customer to attach. Send null to DETACH the buyer. Required — omitting it is an error, not a detach."
        ),
      },
      ["lineItemId"]
    ),
    sideEffects:
      "Sets the cart's customer and email, and replaces the design's customer link.",
    nextSteps: ["get_design_order", "convert_design_order"],
  },
  {
    name: "reprice_design_order",
    description: [
      "Set the agreed unit price and/or the QUANTITY on a design order's line. Sensitive: requires confirm:true. Give `unit_price`, `quantity`, or both — whichever is left out keeps its current value, and both are written in one go.",
      "",
      "🔑 `unit_price` is PER PIECE, in MAJOR units of the cart's OWN currency. A batch of 6 agreed at 6,000 is quantity 6 at unit_price 1,000 — not quantity 1 at 6,000. The order line, the invoice and the maker's run all read the quantity. There is no currency argument on purpose — the cart's region fixes the currency.",
      "",
      "Design lines are `is_custom_price: true`, so nothing ever recalculates them: a wrong price stays wrong until somebody writes it again. Refuses (400) a price that is not > 0, and a quantity that is not a whole number from 1 to 10,000 (a string, 0, 1.5 are all refused, never rounded).",
      "",
      "Refuses a CONVERTED design order with 409: change it through an order edit, not the cart. With an UNPAID percentage deposit the deposit is re-split on the new total (returned as `deposit`); a paid, quote or fixed-amount deposit refuses with 409 has_deposit. A checkout that already holds a payment refuses with 409 collection_has_payments.",
      "",
      "🔴 Like amend_design_order: the buyer's unpaid checkout payment request is cancelled and cleared (checkout opens a new one for the new figures), and a fresh PayU link is minted for an INR order (`payment_link`; any other currency returns none with `payment_link_reason`). The PayU link in an earlier email has the OLD amount fixed in it. Nothing is sent to the buyer unless `notify: true`.",
    ].join("\n"),
    method: "POST",
    path: "/admin/designs/orders/:lineItemId/reprice",
    pathParams: ["lineItemId"],
    write: true,
    sensitive: true,
    bodyParams: ["unit_price", "quantity", "notify"],
    inputSchema: obj(
      {
        lineItemId: STR(
          "The cart line item id (`cali_...`) of the LINE to change — each line of the order has its own."
        ),
        unit_price: {
          type: "number",
          description:
            "The agreed price PER PIECE, in MAJOR units of the cart's own currency. Must be greater than 0. Optional when `quantity` is given.",
        },
        quantity: {
          type: "integer",
          minimum: 1,
          maximum: 10000,
          description:
            "Pieces on this line, a whole number from 1 to 10,000. Optional when `unit_price` is given.",
        },
        notify: {
          type: "boolean",
          description:
            "true emails the buyer the updated order with the fresh checkout link and PayU link. Default false: nothing is sent.",
        },
      },
      ["lineItemId"]
    ),
    sideEffects:
      "Overwrites the agreed price and/or quantity on the design order's line, recomputes tax, re-splits an unpaid percentage deposit, cancels and clears an unpaid checkout payment request, mints a fresh PayU link (INR only), and emails the buyer only when notify is true.",
    nextSteps: ["get_design_order", "convert_design_order"],
  },
  {
    name: "send_design_order",
    description: [
      "Send a design order to its buyer by email: the current lines with their quantities, the total, what is due now (the deposit when there is one), and the checkout link — with a PayU link for an INR order, none for any other currency. It is the same email that creating the order sends. Sensitive: requires confirm:true. `lineItemId` is any line of the order; it only identifies the cart.",
      "",
      "🔑 Run with preview:true FIRST: it returns who it goes to, the subject, the lines and the amounts, and sends nothing.",
      "",
      "It only ever goes to the customer attached to the order. `to_email` is a check, not a redirect: if given it must be that customer's email, else the send is refused.",
      "",
      "Refuses (409) when no customer is attached (attach_design_order_customer first), when the order is converted (use send_order_invoice or send_order_payment_link), cancelled, when its deposit is already paid (convert it and use request_order_balance for the balance) or when the checkout already holds a payment. A second send within two minutes is refused (429).",
    ].join("\n"),
    method: "POST",
    path: "/admin/designs/orders/:lineItemId/send",
    pathParams: ["lineItemId"],
    write: true,
    sensitive: true,
    bodyParams: ["preview", "to_email"],
    inputSchema: obj(
      {
        lineItemId: STR("Any cart line item id (`cali_...`) of the design order."),
        preview: {
          type: "boolean",
          description:
            "true returns the recipient, subject, lines and amounts without sending or writing anything. Do this first.",
        },
        to_email: STR(
          "Optional check: must equal the attached customer's email, or the send is refused. It cannot send the order to another address."
        ),
      },
      ["lineItemId"]
    ),
    sideEffects:
      "Emails the attached buyer the design order with its checkout link, mints a fresh PayU link for an INR order (replacing the earlier one), and records who sent it on the order. With preview:true it does nothing.",
    nextSteps: ["get_design_order"],
  },
  {
    name: "amend_design_order",
    description: [
      "Amend a design order the buyer has NOT paid yet: add designs or shop products (add_product_lines) as new lines and/or take lines off. Sensitive: requires confirm:true. `lineItemId` is any line of the order; it only identifies the cart.",
      "",
      "Added designs are priced like at creation: `price_overrides` { design_id: price } in MAJOR units of the CART's currency (override_currency defaults to the cart's), else the design's estimate. A design with no estimate is refused — pass a price. 🔑 Design-order prices are GST-exclusive: an all-in X goes in as X/1.05.",
      "",
      "Refuses (409) a converted or cancelled order, one whose deposit cannot follow a new total (paid, from a quote, or a fixed amount), or one whose checkout already holds a payment. An UNPAID percentage deposit is re-split on the new total and returned as `deposit`. Refuses (400) a design already on the order, a line not on it, or removing every line (cancel_design_order instead).",
      "",
      "🔴 The PayU link in the buyer's original email has the OLD amount fixed in it; a buyer who pays it after lines were added pays and gets no order. A fresh PayU link and checkout link are returned every time — pass `notify: true` to email them to the buyer. Without notify nothing is sent.",
    ].join("\n"),
    method: "POST",
    path: "/admin/designs/orders/:lineItemId/items",
    pathParams: ["lineItemId"],
    write: true,
    sensitive: true,
    bodyParams: [
      "add_design_ids",
      "add_product_lines",
      "remove_line_item_ids",
      "price_overrides",
      "quantities",
      "override_currency",
      "notify",
    ],
    inputSchema: obj(
      {
        lineItemId: STR("Any cart line item id (`cali_...`) of the design order."),
        add_design_ids: {
          type: "array",
          items: { type: "string" },
          description: "Designs to add, one line each.",
        },
        add_product_lines: {
          type: "array",
          description:
            "#2595 — shop products to add, same shape as create_design_order's product_lines: { variant_id, price (unit, MAJOR units, override_currency else the cart's), quantity?, fulfil: 'stock' | 'make', partner_id? (make only), design_id? }. Shows the shop name and size. Refused when that variant is already on the order (give one line with a quantity), or when the product has no design behind it.",
          items: {
            type: "object",
            properties: {
              variant_id: { type: "string" },
              price: { type: "number" },
              quantity: { type: "integer" },
              fulfil: { type: "string", enum: ["stock", "make"] },
              partner_id: { type: "string" },
              design_id: { type: "string" },
            },
            required: ["variant_id", "price", "fulfil"],
          },
        },
        remove_line_item_ids: {
          type: "array",
          items: { type: "string" },
          description: "Cart line item ids (`cali_...`) to take off the order.",
        },
        price_overrides: {
          type: "object",
          description:
            "Per added design unit price, { design_id: price } in MAJOR units. Use when the agreed price is not the design's estimate.",
        },
        quantities: {
          type: "object",
          description:
            "Pieces per added design, { design_id: n } — whole numbers from 1 to 10,000. The price (override or estimate) stays PER PIECE: 6 pieces at 1,000 each is quantities {id: 6} with price_overrides {id: 1000}. A design not named is one piece. To change the quantity of a line ALREADY on the order use reprice_design_order.",
          additionalProperties: { type: "integer", minimum: 1, maximum: 10000 },
        },
        override_currency: STR(
          "Currency the price_overrides are in. Defaults to the cart's own currency."
        ),
        notify: {
          type: "boolean",
          description:
            "true emails the buyer the amended order with the fresh checkout link and PayU link.",
        },
      },
      ["lineItemId"]
    ),
    sideEffects:
      "Adds (with their quantities) and/or soft-deletes design lines on the cart, recomputes tax, clears an unpaid checkout payment request, mints a fresh PayU link, and emails the buyer when notify is true.",
    nextSteps: ["get_design_order", "set_design_order_deposit"],
  },
  {
    name: "set_design_order_deposit",
    description: [
      "Put a deposit on a design order: the buyer's EXISTING checkout link then collects `deposit_pct` of the total — or a fixed `deposit_amount` — now, and the rest is raised later as the balance with request_order_balance. Sensitive: requires confirm:true.",
      "",
      "Give `deposit_pct` OR `deposit_amount`, never both. A percentage follows the live total (tax included); a fixed amount does not. `replace: true` replaces an UNPAID manual deposit already on the order.",
      "",
      "🔑 A PERCENTAGE deposit follows later reprice/amend while unpaid (re-split on the new total). A fixed-amount deposit freezes the order: reprice_design_order and amend_design_order refuse until it is replaced.",
      "",
      "`balance_trigger` decides when the balance is asked for: 'manual' (default — only when an admin calls request_order_balance) or 'dispatch' (raised automatically when the order ships).",
      "",
      "If the buyer already opened checkout, their unpaid payment request for the full total is cleared so checkout makes the deposit one. Refuses with 409 when a payment was already taken, when a deposit is already set (unless `replace: true` on an unpaid manual one), or when the order is converted or cancelled.",
      "",
      "📧 `notify_buyer` (default TRUE): after the deposit is saved, a FRESH PayU link for the deposit is minted (INR only; the old full-total link is switched off) and the design-order email is RE-SENT with the deposit due now, the balance and when it is due. The result reports `payment_link`, `replaced_payment_link_invoice` and `email` (sent / reason). `notify_buyer: false` sends nothing and mints nothing, but still switches the old PayU link off (`closed_payment_link_invoice`) — the checkout link keeps working for the deposit. ⚠️ A UPI QR from the old email cannot be switched off; a payment on it is flagged to the admin feed.",
    ].join("\n"),
    method: "POST",
    path: "/admin/designs/orders/:lineItemId/deposit",
    pathParams: ["lineItemId"],
    write: true,
    sensitive: true,
    bodyParams: ["deposit_pct", "deposit_amount", "balance_trigger", "replace", "notify_buyer"],
    inputSchema: obj(
      {
        lineItemId: STR("The design order's cart line item id (`cali_...`)."),
        deposit_pct: {
          type: "number",
          description:
            "Percentage of the total collected now, greater than 0 and less than 100 (e.g. 10).",
        },
        deposit_amount: {
          type: "number",
          description:
            "A fixed deposit in the order's currency, above 0 and below the total (e.g. 800). Instead of deposit_pct.",
        },
        balance_trigger: STR(
          "'manual' (default) or 'dispatch' — when the balance is asked for."
        ),
        replace: {
          type: "boolean",
          description:
            "Replace the order's existing deposit. Only an UNPAID manual deposit can be replaced.",
        },
        notify_buyer: {
          type: "boolean",
          description:
            "Default true: mint a fresh PayU link for the deposit (INR) and re-send the design-order email stating deposit, balance and when it is due. false sends nothing (the old PayU link is still switched off).",
        },
      },
      ["lineItemId"]
    ),
    sideEffects:
      "Creates a payment schedule on the design order's cart, so its checkout charges the deposit instead of the total; may clear an unpaid payment collection. By default also switches off the old PayU link, mints a new one for the deposit and emails the buyer (notify_buyer: false sends nothing).",
    nextSteps: ["get_design_order", "get_order_balance", "request_order_balance"],
  },
  {
    name: "convert_design_order",
    description: [
      "Turn a design order (a cart) into a REAL order, admin-side, without routing the customer through checkout. Sensitive: requires confirm:true.",
      "",
      "`payment_mode: \"prepaid\"` (the default) marks the FULL total paid via the system provider — use it when all the money has arrived. `\"cod\"` leaves it unpaid, to be reconciled on remittance. `\"deposit\"` — only the deposit arrived (bank transfer, cash, UPI to our account): captures the order's deposit (or `amount_received`), leaves the balance owed for request_order_balance, marks the deposit paid and emails the buyer 'deposit received, balance due after delivery'.",
      "",
      "🔴 On an order with a deposit set, do NOT use 'prepaid' for a part payment — it records the whole total as paid.",
      "",
      "🔑 Converting does NOT start production. Every item is stamped `no_auto_produce`, so placement creates no runs — producing a converted design order is an explicit step (`produce_order_designs`). That is deliberate: a customer's design order must not spawn work-orders as a side effect of being converted.",
    ].join("\n"),
    method: "POST",
    path: "/admin/designs/orders/:lineItemId/convert",
    pathParams: ["lineItemId"],
    write: true,
    sensitive: true,
    bodyParams: ["payment_mode", "amount_received"],
    inputSchema: obj(
      {
        lineItemId: STR("The design order's cart line item id (`cali_...`)."),
        payment_mode: {
          type: "string",
          enum: ["prepaid", "cod", "deposit"],
          description:
            "'prepaid' (default) marks the full total paid; 'cod' leaves it unpaid; 'deposit' records only the deposit as paid and emails the buyer.",
        },
        amount_received: {
          type: "number",
          description:
            "Deposit mode only: the amount that actually arrived, in the order's currency. Defaults to the order's deposit (its % of the taxed total). Must be below the total.",
        },
      },
      ["lineItemId"]
    ),
    sideEffects:
      "Creates a real order from the cart and marks it paid when prepaid (deposit mode: only the deposit, and emails the buyer). Does NOT create production runs.",
    nextSteps: ["list_order_designs", "produce_order_designs"],
  },
  {
    name: "cancel_design_order",
    description: [
      "Cancel a design order that should never be paid. Sensitive: requires confirm:true and a `reason` in your own words, which is stored on the order.",
      "",
      "🔑 SOFT: it stamps the order's cart as cancelled and deletes nothing. The buyer's checkout link stops working (it redirects to the shop and checkout refuses), and reprice, convert, attaching a buyer and setting a deposit all refuse afterwards. The price, buyer and links stay as the record of what was offered.",
      "",
      "Refuses with 409 a CONVERTED design order (cancel the order itself with cancel_order) and one already cancelled (the original reason and date are kept). The buyer IS emailed that it was cancelled unless notify_buyer: false (use false when re-issuing). The result's buyer_notification says whether it went. To replace it, cancel this one and create a new design order.",
    ].join("\n"),
    method: "POST",
    path: "/admin/designs/orders/:lineItemId/cancel",
    pathParams: ["lineItemId"],
    previewPath: "/admin/designs/orders/:lineItemId",
    write: true,
    sensitive: true,
    bodyParams: ["reason", "notify_buyer", "buyer_message"],
    inputSchema: obj(
      {
        lineItemId: STR("The design order's cart line item id (`cali_...`)."),
        reason: STR(
          "Why it is cancelled, in the admin's words (e.g. 'wrong currency, re-issued as cart_...'). Internal — never shown to the buyer. Required — never invent one."
        ),
        notify_buyer: {
          type: "boolean",
          description:
            "Email the buyer that the order was cancelled (default true). Pass false when re-issuing a corrected design order, so they get only the new link.",
        },
        buyer_message: STR(
          "Optional short note to the buyer, shown in the cancellation email. The only text of yours they see."
        ),
      },
      ["lineItemId", "reason"]
    ),
    sideEffects:
      "Stamps cancelled_at / cancelled_reason / cancelled_by on the design order's cart. The checkout link stops working. Emails the buyer (unless notify_buyer: false). No money moves: an unconverted design order has taken none.",
    nextSteps: ["get_design_order", "create_design_order"],
  },

  // ===== Designs (#1166): the design -> production pipeline ==============
  // The designs domain is large; this wraps the operationally meaningful
  // slice — core CRUD (which is also the ONLY way to set size_sets/colors),
  // the collated work-order read, the produce/recreate/cancel triangle, and
  // task state. AI-generation, segmentation, outline/vectorize, moodboard and
  // pattern-block routes are deliberately NOT wrapped: they are file-upload
  // shaped, cost money per call, or return payloads (SVG documents, Excalidraw
  // scenes) that would blow the chat context.
  {
    name: "list_design_work_orders",
    description:
      "List collated design work-orders — each with its per-design production runs, the designs themselves and the assigned partners. One work-order collates the N runs of a commissioning order, so this is where 'this order has several runs' is visible. The single best read for 'what is in production right now'. Pass source_order_id to go from a CUSTOMER order to the work-order it produced, or id to fetch just one.",
    method: "GET",
    path: "/admin/design-work-orders",
    queryParams: [
      "limit",
      "offset",
      "id",
      "source_order_id",
      "partner_id",
      "run_status",
    ],
    inputSchema: obj({
      limit: { type: "integer", description: "Max results (default 20)." },
      offset: { type: "integer", description: "Pagination offset." },
      id: STR("Fetch a single work-order by its order id."),
      source_order_id: STR(
        "The COMMISSIONING order the work-order was collated from — the bridge from a customer order to its work-order. (Going the other way, from a work-order to its runs, is list_production_runs with work_order_id.)"
      ),
      partner_id: STR("Only work-orders with at least one run assigned to this partner."),
      run_status: STR(
        "Only work-orders with at least one run in this status, e.g. 'sent_to_partner'. A work-order's runs can be in different statuses, so this is 'contains', not 'is'."
      ),
    }),
  },
  {
    name: "list_design_revisions",
    description:
      "Get a design's full revision lineage (ancestors, current, descendants). Use to explain why a design is 'Superseded' or to find the live revision.",
    method: "GET",
    path: "/admin/designs/:id/revisions",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Design id, e.g. 'design_...'.") }, ["id"]),
  },
  {
    name: "list_design_inventory",
    description:
      "List the inventory items linked to a design (its bill of materials) with planned quantities.",
    method: "GET",
    path: "/admin/designs/:id/inventory",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Design id, e.g. 'design_...'.") }, ["id"]),
  },
  {
    name: "list_design_tasks",
    description: "List the tasks attached to a design.",
    method: "GET",
    path: "/admin/designs/:id/tasks",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Design id, e.g. 'design_...'.") }, ["id"]),
  },
  {
    name: "get_design_task",
    description: "Get a single task on a design by task id.",
    method: "GET",
    path: "/admin/designs/:id/tasks/:taskId",
    pathParams: ["id", "taskId"],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        taskId: STR("Task id, e.g. 'task_...'."),
      },
      ["id", "taskId"]
    ),
  },

  // ---- Design writes ------------------------------------------------------
  {
    name: "create_design",
    description:
      "Create a new design. Sensitive: requires confirm:true. A name is enough; everything else can be filled in later with update_design.",
    method: "POST",
    path: "/admin/designs",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "name",
      "description",
      "design_type",
      "product_type",
      "status",
      "priority",
      "target_completion_date",
      "tags",
      "designer_notes",
      "estimated_cost",
      "cost_currency",
      "colors",
      "color_mode",
      "size_sets",
      "inspiration_sources",
      "thumbnail_url",
      "metadata",
      "owner_partner_id",
    ],
    inputSchema: obj(
      {
        owner_partner_id: STR(
          "Make this a PARTNER-OWNED design (as if the partner created it in their app): the partner owns it and is linked to it, so it shows as theirs. Partner id. Omit for one of ours."
        ),
        name: STR("Design name (required)."),
        // Was required here as a workaround: omitting it used to 500 on the
        // model's NOT NULL column. #1172 defaults it at the route, so a
        // name-only draft is legal again — still worth sending when known.
        description: STR("Design description. Optional; defaults to empty."),
        design_type: STR("'Original' | 'Derivative' | 'Custom' | 'Collaboration'."),
        product_type: STR(
          "What the design IS — the garment category ('trousers', 'saree', 'kurta'). Distinct from design_type, which is how ORIGINAL the design is. Normalised server-side; setting it marks the type as human-set so AI inference will not overwrite it. Send null to clear it and let inference suggest one."
        ),
        status: STR(
          "'Conceptual' | 'In_Development' | 'Technical_Review' | 'Sample_Production' | 'Revision' | 'Approved' | 'Rejected' | 'On_Hold' | 'Commerce_Ready' | 'Superseded'."
        ),
        priority: STR("'Low' | 'Medium' | 'High' | 'Urgent'."),
        target_completion_date: STR("Target completion date (ISO string)."),
        tags: { type: "array", items: { type: "string" }, description: "Free-form tags." },
        designer_notes: STR("Notes for the designer."),
        inspiration_sources: {
          type: "array",
          items: { type: "string" },
          description:
            "Reference urls the design came from — a Pinterest pin, a lookbook, a supplier page. Record the link the operator gave you here rather than dropping it.",
        },
        thumbnail_url: STR(
          "Url of the reference/hero image for this design (e.g. an attached photo or a pin's image url)."
        ),
        estimated_cost: { type: "number", description: "Estimated cost." },
        cost_currency: STR("Currency code for estimated_cost."),
        color_mode: STR(
          "What the colours MEAN for production: 'variants' (default) — each colour is a separate colourway, so a run is completed per size × colour; 'parts' — the colours are parts of ONE piece (base fabric + contrast embroidery), so a run is planned and completed by size only. Copied into each NEW run; existing runs keep what they had."
        ),
        colors: {
          type: "array",
          description: "Colourway. Each: { name, hex_code, usage_notes?, order? }.",
          items: obj(
            { name: STR("Colour name."), hex_code: STR("Hex code, e.g. '#1A2B3C'.") },
            ["name", "hex_code"]
          ),
        },
        size_sets: {
          type: "array",
          description:
            "Size sets — the source of truth for sizing. Each: { size_label, measurements: { <point>: number } }.",
          items: obj(
            {
              size_label: STR("Size label, e.g. 'M'."),
              measurements: {
                type: "object",
                description: "Measurement point -> numeric value.",
              },
            },
            ["size_label", "measurements"]
          ),
        },
        metadata: { type: "object", description: "Optional key/value metadata." },
      },
      ["name"]
    ),
    nextSteps: ["get_design", "update_design", "link_design_partners"],
  },
  {
    name: "update_design",
    description:
      "Update a design — status, priority, target date, tags, notes, colours and SIZE SETS (this route is the only way to set size_sets). Sensitive: requires confirm:true. Use dry_run to see the current design first.",
    method: "PUT",
    path: "/admin/designs/:id",
    pathParams: ["id"],
    previewPath: "/admin/designs/:id",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "name",
      "description",
      "design_type",
      "product_type",
      "status",
      "priority",
      "target_completion_date",
      "tags",
      "designer_notes",
      "estimated_cost",
      "cost_currency",
      "colors",
      "color_mode",
      "size_sets",
      "inspiration_sources",
      "thumbnail_url",
      "metadata",
      "owner_partner_id",
    ],
    inputSchema: obj(
      {
        owner_partner_id: {
          type: ["string", "null"],
          description:
            "Hand the design to a partner as THEIR own design (sets the owner and links them), or null to hand it back to us (the partner stays linked as a maker).",
        },
        id: STR("Design id, e.g. 'design_...'."),
        name: STR("New name."),
        description: STR("New description."),
        design_type: STR("'Original' | 'Derivative' | 'Custom' | 'Collaboration'."),
        product_type: STR(
          "What the design IS — the garment category ('trousers', 'saree', 'kurta'). Distinct from design_type, which is how ORIGINAL the design is. Normalised server-side; setting it marks the type as human-set so AI inference will not overwrite it. Send null to clear it and let inference suggest one."
        ),
        status: STR(
          "'Conceptual' | 'In_Development' | 'Technical_Review' | 'Sample_Production' | 'Revision' | 'Approved' | 'Rejected' | 'On_Hold' | 'Commerce_Ready' | 'Superseded'."
        ),
        priority: STR("'Low' | 'Medium' | 'High' | 'Urgent'."),
        target_completion_date: STR("New target completion date (ISO string)."),
        tags: { type: "array", items: { type: "string" }, description: "Replacement tag list." },
        designer_notes: STR("New designer notes."),
        inspiration_sources: {
          type: "array",
          items: { type: "string" },
          description:
            "Reference urls the design came from — a Pinterest pin, a lookbook, a supplier page. Replaces the existing list.",
        },
        thumbnail_url: STR("Url of the reference/hero image for this design."),
        estimated_cost: { type: "number", description: "New estimated cost." },
        cost_currency: STR("Currency code for estimated_cost."),
        color_mode: STR(
          "What the colours MEAN for production: 'variants' (default) — each colour is a separate colourway, so a run is completed per size × colour; 'parts' — the colours are parts of ONE piece (base fabric + contrast embroidery), so a run is planned and completed by size only. Copied into each NEW run; existing runs keep what they had."
        ),
        colors: {
          type: "array",
          description: "Replacement colourway. Each: { name, hex_code, usage_notes?, order? }.",
          items: obj(
            { name: STR("Colour name."), hex_code: STR("Hex code.") },
            ["name", "hex_code"]
          ),
        },
        size_sets: {
          type: "array",
          description:
            "Replacement size sets. Each: { size_label, measurements: { <point>: number } }. This REPLACES the existing sets — send the full list.",
          items: obj(
            {
              size_label: STR("Size label, e.g. 'M'."),
              measurements: { type: "object", description: "Measurement point -> numeric value." },
            },
            ["size_label", "measurements"]
          ),
        },
        metadata: { type: "object", description: "Metadata to merge." },
      },
      ["id"]
    ),
    sideEffects: "Setting status to 'Approved' here does NOT create a product — that is a separate approval action in the UI.",
  },
  {
    name: "list_design_partners",
    description:
      "List a design's partner roster: each partner with its production stage (stage_role: supplier, weaving, dyeing, printing, embroidery, cutting, stitching, finishing, sampling, photoshoot; null = not chosen yet) and its relationship role (role: prospect / maker / designer / null).",
    method: "GET",
    path: "/admin/designs/:id/partner",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Design id, e.g. 'design_...'.") }, ["id"]),
  },
  {
    name: "link_design_partners",
    description:
      "Add partners to a design's roster, optionally with the production stage each one does. Sends the partner NOTHING — it does not commission work. For a partner already on the roster, a given stage_role replaces theirs, null clears it, and omitting it leaves it alone. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/designs/:id/partner",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["partnerIds", "partners"],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        partnerIds: {
          type: "array",
          items: { type: "string" },
          description: "Partner ids to link with no stage. Pass this or partners.",
        },
        partners: {
          type: "array",
          description: "Partners with a stage each. Pass this or partnerIds.",
          items: {
            type: "object",
            properties: {
              partner_id: STR("Partner id."),
              stage_role: {
                type: ["string", "null"],
                enum: [...DESIGN_PARTNER_STAGE_ROLES, null],
                description: "Production stage this partner does on the design; null clears it.",
              },
            },
            required: ["partner_id"],
          },
        },
      },
      ["id"]
    ),
    nextSteps: ["create_design_production_run"],
  },
  {
    name: "unlink_design_partner",
    description:
      "Unlink a partner from a design. Refused while that partner still has active production runs on the design — use cancel_design_partner_assignment for that. Sensitive: requires confirm:true.",
    method: "DELETE",
    path: "/admin/designs/:id/partner",
    pathParams: ["id"],
    write: true,
    bodyParams: ["partnerId"],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        partnerId: STR("Partner id to unlink (required)."),
      },
      ["id", "partnerId"]
    ),
  },
  {
    name: "create_design_production_run",
    description:
      "Create a production run for a design and, when assignments are supplied, approve it and auto-dispatch the named task templates in one shot. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/designs/:id/production-runs",
    pathParams: ["id"],
    previewPath: "/admin/designs/:id",
    write: true,
    sensitive: true,
    bodyParams: ["quantity", "run_type", "planned_output", "assignments"],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        quantity: {
          type: "number",
          description:
            "Total units. If both quantity and assignments are given, the assignment quantities MUST sum to this.",
        },
        run_type: STR("'production' (default) | 'sample'."),
        planned_output: RUN_PLANNED_OUTPUT_PARAM,
        assignments: {
          type: "array",
          description:
            "Partner assignments. Each: { partner_id (required), quantity (required), role?, order?, template_names? }. Omit entirely to create an unassigned run.",
          items: obj(
            {
              partner_id: STR("Partner to assign (required)."),
              quantity: { type: "number", description: "Units for this partner (required)." },
              role: STR("Role this partner plays."),
              order: {
                type: "integer",
                description:
                  "Dispatch sequence position — and the ONLY way to express a run-to-run dependency. Approval turns it into `depends_on_run_ids` (met at `completed`). For stages on the SAME pieces, attach the wait afterwards with update_production_run's depends_on_run_ids.",
              },
              template_names: {
                type: "array",
                items: { type: "string" },
                description: "Task templates to auto-dispatch for this partner.",
              },
              depends_on_inventory_order_ids: RUN_INVENTORY_DEPENDENCY_PARAM,
              planned_output: {
                ...RUN_PLANNED_OUTPUT_PARAM,
                description:
                  "This partner's own split. Omit to inherit the run's planned_output when this assignment covers the same total.",
              },
            },
            ["partner_id", "quantity"]
          ),
        },
      },
      ["id"]
    ),
    sideEffects: "With assignments, this also approves the run and fans out child runs — not just a draft.",
    nextSteps: ["list_production_runs", "get_production_run"],
  },
  {
    name: "produce_designs",
    description:
      "Send a batch of designs to one partner for production (no customer order involved): one run per design, each DISPATCHED with its own task templates, collated into a single work-order. Pass dry_run:true first to see which design gets which templates. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/designs/produce",
    write: true,
    sensitive: true,
    bodyParams: [
      "design_ids",
      "designs",
      "partner_id",
      "template_ids",
      "dry_run",
    ],
    inputSchema: obj(
      {
        designs: {
          type: "array",
          description:
            "Preferred. Per design: { design_id, template_ids?, quantity?, planned_output? }. Templates are per design — a batch rarely shares one process. Sizes (#2500): without planned_output the pieces are split evenly across the design's own sizes; a garment design with NO sizes is refused (not_dispatched, with missing_sizes) until sizes with measurements are added to it. dry_run shows each design's size_split.",
          items: obj(
            {
              design_id: STR("Design to produce."),
              template_ids: {
                type: "array",
                items: { type: "string" },
                description:
                  "Task template IDS (not names — an ambiguous name is refused at dispatch).",
              },
              quantity: { type: "number", description: "Defaults to 1." },
              planned_output: RUN_PLANNED_OUTPUT_PARAM,
            },
            ["design_id"]
          ),
        },
        design_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Design ids to produce. Use with template_ids when the whole batch shares one process; otherwise prefer `designs`.",
        },
        partner_id: STR("Partner to assign every created run to (required)."),
        template_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Fallback template ids for designs without their own selection. A design left with none is created but NOT dispatched, and is reported in not_dispatched.",
        },
        dry_run: {
          type: "boolean",
          description:
            "Preview the design → templates plan and create nothing.",
        },
      },
      ["partner_id"]
    ),
    sideEffects:
      "Dispatches each design to the partner (creates tasks and notifies). Designs with no template selection are created without tasks and listed under not_dispatched.",
    nextSteps: ["list_design_work_orders"],
  },
  {
    name: "recreate_design_production_run",
    description:
      "Redo / rework: create a fresh production run for a set of designs with one partner, on top of whatever already exists. Sensitive: requires confirm:true. Use this after a run went wrong, not to make the first run.",
    method: "POST",
    path: "/admin/designs/recreate-production-run",
    write: true,
    sensitive: true,
    bodyParams: ["designs", "partner_id", "run_type", "notes", "metadata"],
    inputSchema: obj(
      {
        designs: {
          type: "array",
          description: "Designs to remake. Each: { design_id, quantity, notes? }.",
          items: obj(
            {
              design_id: STR("Design id."),
              quantity: { type: "number", description: "Units to remake." },
            },
            ["design_id", "quantity"]
          ),
        },
        partner_id: STR("Partner to assign the rework to (required)."),
        run_type: STR("'production' (default) | 'sample'."),
        notes: STR("Why this rework is happening."),
        metadata: { type: "object", description: "Optional key/value metadata." },
      },
      ["designs", "partner_id"]
    ),
    sideEffects: "Adds NEW runs — it does not cancel or replace the original ones. Cancel those separately if they are dead.",
  },
  {
    name: "cancel_design_partner_assignment",
    description:
      "Back out a partner from a design: cancels that partner's production runs and open tasks on it, and optionally unlinks them. This is the safe reversal for create_design_production_run / produce_designs. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/designs/:id/cancel-partner-assignment",
    pathParams: ["id"],
    previewPath: "/admin/designs/:id",
    write: true,
    sensitive: true,
    bodyParams: ["partner_id", "unlink"],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        partner_id: STR("Partner whose assignment is being cancelled (required)."),
        unlink: {
          type: "boolean",
          description: "Also unlink the partner from the design (default false).",
        },
      },
      ["id", "partner_id"]
    ),
    sideEffects: "Cancels the partner's runs and open tasks on this design. Cancelled runs are terminal.",
  },
  {
    name: "update_design_task",
    description:
      "Update a task on a design (title, description, status, priority, dates). Sensitive: requires confirm:true. Use dry_run to see the current task first.",
    method: "POST",
    path: "/admin/designs/:id/tasks/:taskId",
    pathParams: ["id", "taskId"],
    previewPath: "/admin/designs/:id/tasks/:taskId",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "title",
      "description",
      "status",
      "priority",
      "start_date",
      "end_date",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        taskId: STR("Task id, e.g. 'task_...'."),
        title: STR("New title."),
        description: STR("New description."),
        status: STR(
          "New status — one of exactly: 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'accepted'."
        ),
        priority: STR("New priority — one of exactly: 'low' | 'medium' | 'high'."),
        start_date: STR("New start date (ISO string)."),
        end_date: STR("New due date (ISO string)."),
        metadata: { type: "object", description: "Metadata to merge." },
      },
      ["id", "taskId"]
    ),
  },
  {
    name: "assign_design_task",
    description:
      "Assign a design's task to a partner and notify them. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/designs/:id/tasks/:taskId/assign",
    pathParams: ["id", "taskId"],
    write: true,
    sensitive: true,
    bodyParams: ["taskId", "partnerId"],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        taskId: STR("Task id to assign, e.g. 'task_...'."),
        partnerId: STR("Partner id to assign the task to (required)."),
      },
      ["id", "taskId", "partnerId"]
    ),
    sideEffects: "Links the task to the partner and notifies them.",
  },

  // ===== Images, materials and the idea -> design pipeline ================
  // Everything here already existed as an admin route; what was missing was the
  // assistant's ability to reach it. Two operator journeys drive the selection:
  //   1. "here's a photo of what arrived" -> raw materials + inventory
  //   2. "here's an idea and a reference"  -> design + attributes + construction
  //      details + materials + partner + production run
  {
    name: "read_image",
    description:
      "Look at an image and answer a question about it (transcribe handwriting, describe a garment, read a label). Costs a real vision call and can take 30s — only use it when the operator asks, or when their request is impossible without seeing the image. Attaching an image is NOT a reason to read it.",
    method: "POST",
    path: "/admin/assistant/vision",
    bodyParams: ["image_url", "prompt", "model"],
    inputSchema: obj(
      {
        image_url: STR("Url of the image to read — take it from an [attachment] line."),
        prompt: STR(
          "The specific question to ask about the image. Be narrow: broad prompts on reasoning models can exhaust the token budget before they answer."
        ),
        model: STR(
          "Optional model override — a model id on the configured ai_image_extraction platform's provider (prod: OpenRouter, e.g. 'google/gemma-3-27b-it'). Omit to use that platform's default model."
        ),
      },
      ["image_url"]
    ),
    sideEffects:
      "Reads the image with a separately-configured vision model and returns text. Stores nothing and changes no records. Failures are configuration problems, not transient ones — relay the message rather than retrying.",
  },
  {
    name: "create_person_from_id_card",
    description:
      "Read a photo of an identity document (Aadhaar, PAN, passport, driving licence, voter ID) and turn it into a person on the weaver/artisan directory. Run it WITHOUT persist first and show the operator the draft and its warnings; only persist:true with confirm:true creates a record. The ID number is stored masked to its last four digits and nothing here verifies an identity. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/people/id-extraction",
    write: true,
    sensitive: true,
    bodyParams: [
      "image_url",
      "notes",
      "id_number_policy",
      "persist",
      "confirm",
      "partner_id",
      "person_type_ids",
    ],
    inputSchema: obj(
      {
        image_url: STR("URL or data URI of the identity document photo."),
        notes: STR(
          "Context from the operator, e.g. 'the card is laminated and glary on the left'."
        ),
        id_number_policy: {
          type: "string",
          enum: ["mask", "discard"],
          description:
            "What to keep of the document number. 'mask' (default) keeps only the last four digits; 'discard' keeps none. Storing the full number is deliberately not offered.",
        },
        persist: {
          type: "boolean",
          description:
            "Create the person. Default false — preview the draft first, always.",
        },
        confirm: {
          type: "boolean",
          description: "Required alongside persist. Creating a person from a photograph is not undoable by the caller.",
        },
        partner_id: STR(
          "Link the created person to this partner's roster."
        ),
        person_type_ids: {
          type: "array",
          items: { type: "string" },
          description: "Person-type ids to attach to the created person.",
        },
      },
      ["image_url"]
    ),
    sideEffects:
      "Without persist: reads the image with a vision model and returns a draft. Stores nothing. With persist+confirm: creates ONE person (and its address, best-effort) and optionally links it to a partner. The draft's warnings are the operator's only signal that a field was dropped or doubted — relay them rather than summarising them away.",
  },
  {
    name: "extract_inventory_from_image",
    description:
      "Read a photo of fabric/trims/a delivery note and turn it into raw materials + inventory items. Run it with persist:false first to show the operator what was found; only persist:true creates records. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/ai/image-extraction",
    write: true,
    sensitive: true,
    bodyParams: [
      "image_url",
      "entity_type",
      "notes",
      "hints",
      "verify",
      "persist",
      "defaults",
    ],
    inputSchema: obj(
      {
        image_url: STR("Url of the image to extract from."),
        entity_type: STR(
          "What to extract, e.g. 'raw_material' for fabric/trims or 'product'."
        ),
        notes: STR("Extra context for the extraction, in the operator's words."),
        hints: {
          type: "array",
          items: { type: "string" },
          description: "Hints that steer the extraction, e.g. 'metres not yards'.",
        },
        verify: {
          type: "boolean",
          description: "Ask the model to double-check its own extraction.",
        },
        persist: {
          type: "boolean",
          description:
            "Create the raw materials and inventory items. Default false — preview first, always.",
        },
        defaults: {
          type: "object",
          description:
            "Fallbacks for fields the image doesn't state: { notes, raw_materials: { width_inch, material_type }, inventory: { stock_location_id, default_stocked_quantity, default_incoming_quantity, incoming_from_extraction } }.",
        },
      },
      ["image_url", "entity_type"]
    ),
    sideEffects:
      "With persist:true, creates raw material records, inventory items and stock levels.",
    nextSteps: ["list_raw_materials", "link_design_inventory"],
  },
  {
    name: "list_raw_materials",
    description:
      "List raw materials (the inventory items that carry raw-material data: composition, unit of measure, unit cost).",
    method: "GET",
    path: "/admin/inventory-items/raw-materials",
    queryParams: ["limit", "offset", "q"],
    inputSchema: obj({ ...PAGINATION }),
  },
  {
    name: "add_inventory_raw_material",
    description:
      "Attach raw-material data (composition, unit of measure, cost, material type) to an existing inventory item. Sensitive: requires confirm:true. " +
      "🔑 Give it PHOTOS at the same time: `media` is `{ \"files\": [\"https://...jpg\"] }`. When the stock is a partner's product, reuse that product's own image URLs (get_product -> images[].url) rather than leaving it unphotographed — a material with no picture cannot be told apart from another grading of the same cloth. " +
      "⚠️ `{ \"files\": [] }` is what a material gets when the media form is saved empty; it satisfies any `media != null` check while showing nothing, so send real URLs or omit the key. " +
      "🔑 The free-form attribute store is `specifications` (the fabrics here use gi_status / technique / weave_type, often with comb, loom, pick, artist, weight). The `attributes` column is unused.",
    method: "POST",
    path: "/admin/inventory-items/:id/rawmaterials",
    pathParams: ["id"],
    previewPath: "/admin/inventory-items/:id",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["rawMaterialData"],
    inputSchema: obj(
      {
        id: STR("Inventory item id, e.g. 'iitem_...'."),
        rawMaterialData: {
          type: "object",
          description:
            "Required: name, composition. Optional: description, color, grade, width, weight, unit_of_measure (Meter|Yard|Kilogram|Gram|Piece|Roll|Other), unit_cost, cost_currency, minimum_order_quantity, lead_time_days, certification, usage_guidelines, storage_requirements, status (Active|Discontinued|Under_Review|Development), material_type (a category NAME, find-or-create) or material_type_id, group_id (the raw material group this colour belongs to; to group materials that already exist use link_raw_material_group_colors), metadata, specifications (the attribute store), media ({ files: [url] }).",
        },
      },
      ["id", "rawMaterialData"]
    ),
    nextSteps: ["get_raw_material", "update_inventory_raw_material"],
  },
  {
    name: "list_raw_material_groups",
    description:
      "List raw material groups — the colourway/spec families that designs pin their materials to.",
    method: "GET",
    path: "/admin/raw-material-groups",
    queryParams: ["limit", "offset", "q"],
    inputSchema: obj({ ...PAGINATION }),
  },
  {
    name: "create_raw_material_group",
    description:
      "Create a raw material group holding the specs its colours inherit (composition, unit of measure, material type, cost). Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/raw-material-groups",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "name",
      "description",
      "status",
      "composition",
      "specifications",
      "dimensions",
      "unit_of_measure",
      "material_type",
      "material_type_id",
      "unit_cost",
      "cost_currency",
      "lead_time_days",
      "minimum_order_quantity",
      "stock_location_id",
      "metadata",
    ],
    inputSchema: obj(
      {
        name: STR("Group name (required)."),
        description: STR("What this group covers."),
        status: STR("Group status."),
        composition: STR("e.g. '100% organic cotton'."),
        specifications: { type: "object", description: "Arbitrary spec key/values." },
        dimensions: {
          type: "array",
          items: { type: "object" },
          description: "[{ key, label, values? }] — the group's variant axes.",
        },
        unit_of_measure: STR("Meter, Kilogram, Gram, Yard, Roll, Piece, ..."),
        material_type: STR("Category NAME — resolved/created server-side."),
        material_type_id: STR("Existing material type id, if known."),
        unit_cost: { type: "number", description: "Cost per unit." },
        cost_currency: STR("e.g. 'inr'."),
        lead_time_days: { type: "integer", description: "Supplier lead time." },
        minimum_order_quantity: { type: "integer", description: "MOQ." },
        stock_location_id: STR("Default stock location."),
        metadata: { type: "object", description: "Free-form metadata." },
      },
      ["name"]
    ),
    nextSteps: ["link_design_material_group"],
  },
  {
    name: "link_design_inventory",
    description:
      "Link inventory items to a design as its bill of materials, with planned quantities. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/designs/:id/inventory",
    pathParams: ["id"],
    previewPath: "/admin/designs/:id/inventory",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["inventoryIds", "inventoryItems"],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        inventoryIds: {
          type: "array",
          items: { type: "string" },
          description: "Inventory item ids to link.",
        },
        inventoryItems: {
          type: "array",
          items: { type: "object" },
          description:
            "Detailed links instead of bare ids: [{ inventoryId, plannedQuantity?, locationId?, metadata? }].",
        },
      },
      ["id"]
    ),
    nextSteps: [
      "list_design_inventory",
      "update_design_inventory_link",
      "create_design_production_run",
    ],
  },
  {
    name: "update_design_inventory_link",
    description:
      "Change ONE material already on a design's bill of materials — its planned quantity (e.g. metres per piece, decimals allowed), stock location or metadata. Sensitive: requires confirm:true. " +
      "⚠️ link_design_inventory does NOT update an item that is already linked — re-linking is a silent no-op — so use this to change the metres. " +
      "`inventoryLinkId` is the INVENTORY ITEM id as list_design_inventory shows it. Runs already created keep their own allocation; this changes the design, not them.",
    method: "PATCH",
    path: "/admin/designs/:id/inventory/:inventoryLinkId",
    pathParams: ["id", "inventoryLinkId"],
    previewPath: "/admin/designs/:id/inventory",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["plannedQuantity", "locationId", "metadata"],
    inputSchema: obj(
      {
        id: STR("Design id."),
        inventoryLinkId: STR("Inventory item id of the linked material ('iitem_...'), from list_design_inventory."),
        plannedQuantity: NUM("Planned quantity per piece, e.g. 2.7 (metres). null clears it."),
        locationId: STR("Stock location the material is drawn from."),
        metadata: { type: "object", description: "Metadata for the link, e.g. { note }." },
      },
      ["id", "inventoryLinkId"]
    ),
    nextSteps: ["list_design_inventory"],
  },
  {
    name: "unlink_design_inventory",
    description:
      "Remove materials from a design's bill of materials. Sensitive: requires confirm:true. " +
      "Nothing is consumed or moved — the inventory item and its stock are untouched; the design just stops listing it. Runs already created keep their own allocation.",
    method: "POST",
    path: "/admin/designs/:id/inventory/delink",
    pathParams: ["id"],
    previewPath: "/admin/designs/:id/inventory",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["inventoryIds"],
    inputSchema: obj(
      {
        id: STR("Design id."),
        inventoryIds: {
          type: "array",
          items: { type: "string" },
          description: "Inventory item ids to remove from the design.",
        },
      },
      ["id", "inventoryIds"]
    ),
    nextSteps: ["list_design_inventory"],
  },
  {
    name: "list_design_material_groups",
    description: "List the raw material groups pinned to a design.",
    method: "GET",
    path: "/admin/designs/:id/material-groups",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Design id, e.g. 'design_...'.") }, ["id"]),
  },
  {
    name: "link_design_material_group",
    description:
      "Pin a raw material group to a design — the Materials frame of its tech pack. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/designs/:id/material-groups",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "raw_material_group_id",
      "resolved_raw_material_id",
      "note",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        raw_material_group_id: STR("Raw material group id to pin (required)."),
        resolved_raw_material_id: STR(
          "The specific colour/material chosen from the group, if decided."
        ),
        note: STR("Why this material, in the designer's words."),
        metadata: { type: "object", description: "Free-form metadata." },
      },
      ["id", "raw_material_group_id"]
    ),
  },
  {
    name: "list_construction_techniques",
    description:
      "List the canonical construction techniques a design can use — slug, label, family, garment areas, tunable params and ready-made presets. Call this BEFORE add_design_construction_detail: only these slugs are accepted.",
    method: "GET",
    path: "/admin/designs/:id/construction-techniques",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Design id, e.g. 'design_...'.") }, ["id"]),
    nextSteps: ["add_design_construction_detail"],
  },
  {
    name: "list_design_construction_details",
    description:
      "List a design's construction details (its Construction specifications — the tech-pack construction frame).",
    method: "GET",
    path: "/admin/designs/:id/construction-details",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Design id, e.g. 'design_...'.") }, ["id"]),
  },
  {
    name: "add_design_construction_detail",
    description:
      "Add a construction detail to a design (dart, pleat, gather, topstitch, yoke, embroidery...). `technique` MUST be a slug from list_construction_techniques — free text is rejected. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/designs/:id/construction-details",
    pathParams: ["id"],
    previewPath: "/admin/designs/:id/construction-details",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["technique", "label", "params", "fabricRules", "note"],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        technique: STR(
          "Technique slug from list_construction_techniques, e.g. 'dart', 'knife-pleat'."
        ),
        label: STR("Display label. Defaults to the technique's own label."),
        params: {
          type: "object",
          description:
            "Numeric params for the technique, e.g. { intake: 0.6 }. Omit to take the technique's defaults.",
        },
        fabricRules: {
          type: "array",
          items: { type: "string" },
          description: "Sewing/fabric rules, e.g. 'press toward centre front'.",
        },
        note: STR("Anything the maker needs to know."),
      },
      ["id", "technique"]
    ),
    sideEffects:
      "Creates a Construction specification on the design. Its params are the numbers the tech-pack renderer draws, so prefer a preset's values over invented ones.",
  },
  {
    name: "update_design_brief",
    description:
      "Set a design's brief — the attributes that describe the idea rather than the garment: concept theme, aesthetic keywords, target persona, competitors, price point, budget and milestones. Partial: only the keys you pass change. Sensitive: requires confirm:true.",
    method: "PUT",
    path: "/admin/designs/:id/brief",
    pathParams: ["id"],
    previewPath: "/admin/designs/:id/brief",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "concept_theme",
      "aesthetic_keywords",
      "persona",
      "competitors",
      "price_point",
      "design_budget",
      "cost_currency",
      "milestones",
    ],
    inputSchema: obj(
      {
        id: STR("Design id, e.g. 'design_...'."),
        concept_theme: STR("Short story/title for the concept, e.g. '90s Tokyo streetwear'."),
        aesthetic_keywords: {
          type: "array",
          items: { type: "string" },
          description: "3-5 keywords defining the look, e.g. ['utilitarian','nostalgic'].",
        },
        persona: {
          type: "object",
          description: "{ age_range, lifestyle, values[], pain_points[] }.",
        },
        competitors: {
          type: "array",
          items: { type: "object" },
          description: "[{ name, url?, differentiator }].",
        },
        price_point: STR("'luxury' | 'mid_market' | 'budget'."),
        design_budget: { type: "number", description: "Design-phase budget." },
        cost_currency: STR("e.g. 'inr'."),
        milestones: {
          type: "array",
          items: { type: "object" },
          description: "[{ label, date? }] in order.",
        },
      },
      ["id"]
    ),
  },
  {
    name: "search_pinterest",
    description:
      "Search Pinterest for reference images by keyword. Returns pins with image urls that can be read with read_image or recorded on a design as inspiration. Reads the access token from the connected Pinterest platform (Settings → External platforms); falls back to PINTEREST_ACCESS_TOKEN.",
    method: "GET",
    path: "/admin/pinterest",
    queryParams: ["q", "bookmark"],
    inputSchema: obj(
      {
        q: STR("Search query, e.g. 'indigo block print kurta'."),
        bookmark: STR("Cursor from a previous response, for the next page."),
      },
      ["q"]
    ),
    nextSteps: ["read_image", "create_design"],
  },

  // ===== Data Plumbing (audited operational corrections) ==================
  // These wrap the #457 maintenance-job surface. Every run is persisted to
  // `ops_maintenance_run` with the acting admin, so assistant-driven repairs
  // carry the same audit trail as hand-run ones.
  {
    name: "list_maintenance_jobs",
    description:
      "List the available Data Plumbing maintenance jobs — audited, guarded data corrections (repair a reversed inventory-order route, backfill a field, reconcile a mirror). Returns each job's id, label, description and parameter schema. Start here when an operator reports data that looks wrong rather than code that looks wrong.",
    method: "GET",
    path: "/admin/ops/maintenance-jobs",
    inputSchema: obj({}),
    nextSteps: ["run_maintenance_job", "list_maintenance_job_runs"],
  },
  {
    name: "list_maintenance_job_runs",
    description:
      "Read the maintenance-job audit log — who ran what, when, dry-run or applied, and the change set. Use it to check whether a repair has already been attempted before running another.",
    method: "GET",
    path: "/admin/ops/maintenance-jobs/runs",
    queryParams: ["limit", "offset", "job_id"],
    inputSchema: obj({
      ...PAGE_ONLY,
      job_id: STR("Only runs of this job id, e.g. 'repair-inventory-order-route'."),
    }),
  },
  {
    name: "run_maintenance_job",
    description:
      "Run a Data Plumbing maintenance job. SAFE BY DEFAULT: the job previews unless you say otherwise — always call with preview:true first and show the operator the exact change set before applying. Pass preview:false to apply, which requires confirm:true. Use `preview`, NOT `dry_run`: `dry_run` is this surface's own flag and is intercepted before the job runs, so it returns a planned request rather than the job's real change set. Per-job params are validated by the job itself; call list_maintenance_jobs first for the schema.",
    method: "POST",
    path: "/admin/ops/maintenance-jobs/:id/run",
    pathParams: ["id"],
    // NOT `dry_run` — that name is the dispatcher's own and never arrives at
    // the route, so the job's change set was unreachable from a tool. See the
    // note on `preview` in the ops maintenance-job validators.
    bodyParams: ["preview", "params"],
    write: true,
    sensitive: true,
    inputSchema: obj(
      {
        id: STR("Maintenance job id, e.g. 'repair-inventory-order-route'."),
        preview: {
          type: "boolean",
          description:
            "Preview only — returns the job's real change set without writing. Defaults to true; pass false to actually apply.",
        },
        params: {
          type: "object",
          description:
            "Job-specific parameters. See the job's `params` from list_maintenance_jobs.",
          additionalProperties: true,
        },
      },
      ["id"]
    ),
    sideEffects:
      "With preview:false, mutates production data as described by the job. Every run is written to the ops_maintenance_run audit log.",
    nextSteps: ["list_maintenance_job_runs"],
  },

  // ===== Tier 2: the first dangerous action ==============================
  // Platform-destructive: hidden + refused unless ADMIN_MCP_ENABLE_DANGEROUS is
  // on, and even then requires BOTH confirm:true AND a human-supplied reason.
  {
    name: "delete_product",
    description:
      "Permanently delete a product. PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, and is only available when ADMIN_MCP_ENABLE_DANGEROUS is enabled. Always dry_run first.",
    method: "DELETE",
    path: "/admin/products/:id",
    pathParams: ["id"],
    previewPath: "/admin/products/:id",
    write: true,
    dangerous: true,
    inputSchema: obj({ id: STR("Product id to delete, e.g. 'prod_...'.") }, ["id"]),
    sideEffects: "Irreversibly removes the product and its variants from the catalog.",
  },

  // ===== CRM (contacts, companies, deals, follow-ups) =======================
  // The CRM is NOT Postgres: these routes proxy to the Autobase node over a
  // Cloudflare tunnel (modules/crm/loaders/hyperbee-dal.ts). Behaviourally that
  // matters in one place — there is no query.graph and no cross-module join, so
  // a contact's company arrives as a `company_id` to look up, never as an
  // embedded object.
  {
    name: "list_crm_contacts",
    description:
      "List CRM contacts (people in the sales pipeline). Filter by email, last_name or company_id. NOTE: a CRM contact is a prospect — somebody who has not necessarily bought. For people who HAVE placed orders use list_customers; for the weaver directory use the persons tools.",
    method: "GET",
    path: "/admin/crm/people",
    queryParams: [
      "email",
      "last_name",
      "company_id",
      "engagement_state",
      "limit",
      "offset",
    ],
    inputSchema: obj({
      email: STR("Exact email match."),
      last_name: STR("Exact surname match."),
      company_id: STR("Only contacts at this company, e.g. 'crmco_...'."),
      engagement_state: STR(
        "Where the CONVERSATION is (not the deal): 'not_contacted' | 'awaiting_reply' | 'in_conversation' | 'follow_up_due' | 'stalled' | 'do_not_contact' | 'closed'. Use 'follow_up_due' and 'not_contacted' to answer 'who needs chasing'."
      ),
      ...PAGE_ONLY,
    }),
    sideEffects:
      "engagement_state is derived from the activity log — never set it by hand; log an activity instead.",
  },
  {
    name: "get_crm_contact",
    description:
      "Get one CRM contact by id, including the provenance metadata recording which ad campaign or capture produced them.",
    method: "GET",
    path: "/admin/crm/people/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Contact id, e.g. 'crmp_...'.") }, ["id"]),
  },
  {
    name: "list_crm_companies",
    description:
      "List CRM companies (the organizations contacts belong to — boutiques, stockists, wholesale buyers).",
    method: "GET",
    path: "/admin/crm/companies",
    queryParams: ["name", "industry", "region", "limit", "offset"],
    inputSchema: obj({
      name: STR("Exact company name match."),
      industry: STR("Exact industry match."),
      region: STR("Exact region match."),
      ...PAGE_ONLY,
    }),
  },
  {
    name: "list_crm_opportunities",
    description:
      "List CRM opportunities (open and closed deals). Filter by stage to read the pipeline: prospecting, sampling, quoted, negotiation, won, lost. 'sampling' means a swatch or sample has physically gone out.",
    method: "GET",
    path: "/admin/crm/opportunities",
    queryParams: ["stage", "company_id", "owner_person_id", "limit", "offset"],
    inputSchema: obj({
      stage: STR(
        "Pipeline stage: 'prospecting' | 'sampling' | 'quoted' | 'negotiation' | 'won' | 'lost'."
      ),
      company_id: STR("Only deals for this company."),
      owner_person_id: STR("Only deals whose contact is this person."),
      ...PAGE_ONLY,
    }),
  },
  {
    name: "list_crm_tasks",
    description:
      "List CRM follow-up tasks. Filter by status or assignee to answer 'what do I owe somebody this week'.",
    method: "GET",
    path: "/admin/crm/tasks",
    queryParams: [
      "status",
      "assignee_person_id",
      "related_type",
      "related_id",
      "limit",
      "offset",
    ],
    inputSchema: obj({
      status: STR("'pending' | 'in_progress' | 'completed' | 'cancelled'."),
      assignee_person_id: STR("Only tasks assigned to this contact."),
      related_type: STR("'person' | 'company' | 'opportunity'."),
      related_id: STR("Id of the related record."),
      ...PAGE_ONLY,
    }),
  },
  {
    name: "list_crm_notes",
    description:
      "List notes logged against a CRM record — the conversation history for a contact, company or deal. Pass related_type + related_id to scope it.",
    method: "GET",
    path: "/admin/crm/notes",
    queryParams: ["related_type", "related_id", "limit", "offset"],
    inputSchema: obj({
      related_type: STR("'person' | 'company' | 'opportunity' | 'task'."),
      related_id: STR("Id of the related record."),
      ...PAGE_ONLY,
    }),
  },
  {
    name: "list_ad_leads",
    description:
      "List raw ad-leads — the intake queue feeding the CRM (Meta/Instagram/Facebook lead-ad form fills and email enquiries). These are NOT yet CRM contacts. Use this to see what has come in and what is still unworked; status 'new' means nobody has touched it.",
    method: "GET",
    path: "/admin/meta-ads/leads",
    queryParams: [
      "status",
      "campaign_id",
      "form_id",
      "platform_id",
      "since",
      "until",
      "q",
      "limit",
      "offset",
    ],
    inputSchema: obj({
      status: STR(
        "'new' | 'contacted' | 'qualified' | 'unqualified' | 'converted' | 'lost' | 'archived'."
      ),
      campaign_id: STR("Only leads from this campaign."),
      form_id: STR("Only leads from this lead form."),
      platform_id: STR("Only leads from this social platform record."),
      since: STR("ISO date — leads created after this."),
      until: STR("ISO date — leads created before this."),
      ...PAGINATION,
    }),
    sideEffects:
      "Source platform is stored unnormalized: 'fb' and 'facebook' are the same channel, and 'ig' is Instagram.",
    nextSteps: ["create_crm_contact", "list_crm_contacts"],
  },
  {
    name: "create_crm_contact",
    description:
      "Create a CRM contact. Email must be unique across the CRM — creating a contact whose email already exists is rejected, so check with list_crm_contacts first. last_name is optional: many real contacts have a single-token name. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/crm/people",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "first_name",
      "last_name",
      "email",
      "phone",
      "title",
      "company_id",
      "metadata",
    ],
    inputSchema: obj(
      {
        first_name: STR("Given name. Required."),
        last_name: STR("Surname. Omit when the contact has none."),
        email: STR("Email — the uniqueness key for the whole CRM."),
        phone: STR("Phone number."),
        title: STR("Job title."),
        company_id: STR("Company id, e.g. 'crmco_...'."),
        metadata: {
          type: "object",
          description:
            "Provenance and free-form detail (source, campaign, captured_at, page URL).",
        },
      },
      ["first_name"]
    ),
  },
  {
    name: "update_crm_contact",
    description:
      "Update a CRM contact's details. Sensitive: requires confirm:true. Use dry_run to see the current record first.",
    method: "POST",
    path: "/admin/crm/people/:id",
    pathParams: ["id"],
    previewPath: "/admin/crm/people/:id",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "first_name",
      "last_name",
      "email",
      "phone",
      "title",
      "company_id",
      "next_follow_up_at",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Contact id, e.g. 'crmp_...'."),
        next_follow_up_at: STR(
          "ISO datetime to chase this contact. When it passes, the contact moves to 'follow_up_due' and a crm.follow_up_due event fires for any visual flow listening."
        ),
        first_name: STR("New given name."),
        last_name: STR("New surname."),
        email: STR("New email (must stay unique)."),
        phone: STR("New phone."),
        title: STR("New job title."),
        company_id: STR("Attach to this company."),
        metadata: { type: "object", description: "Metadata to merge." },
      },
      ["id"]
    ),
  },
  {
    name: "create_crm_company",
    description:
      "Create a CRM company. The name must be unique. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/crm/companies",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["name", "website", "industry", "size", "region", "metadata"],
    inputSchema: obj(
      {
        name: STR("Company name — unique across the CRM."),
        website: STR("Website URL."),
        industry: STR("Industry, e.g. 'boutique retail'."),
        size: STR("Rough size, e.g. '1-10'."),
        region: STR("Region or city."),
        metadata: { type: "object", description: "Free-form detail." },
      },
      ["name"]
    ),
  },
  {
    name: "create_crm_opportunity",
    description:
      "Open a deal in the pipeline. Create this when a lead is genuinely qualified, not on first contact — an opportunity per enquiry makes the pipeline meaningless. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/crm/opportunities",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "title",
      "stage",
      "amount",
      "currency",
      "expected_close_date",
      "company_id",
      "owner_person_id",
      "metadata",
    ],
    inputSchema: obj(
      {
        title: STR("What the deal is for, e.g. '40 pashmina stoles - Devdaru'."),
        stage: STR(
          "'prospecting' (default) | 'sampling' | 'quoted' | 'negotiation' | 'won' | 'lost'."
        ),
        amount: { type: "number", description: "Expected value, >= 0." },
        currency: STR("ISO currency, defaults to INR."),
        expected_close_date: STR("ISO datetime."),
        company_id: STR("Buying company, e.g. 'crmco_...'."),
        owner_person_id: STR("The contact this deal belongs to, 'crmp_...'."),
        metadata: { type: "object", description: "Free-form detail." },
      },
      ["title"]
    ),
  },
  {
    name: "update_crm_opportunity",
    description:
      "Update a deal — most often to move its stage along the pipeline. Sensitive: requires confirm:true. Use dry_run to see the deal's current stage before moving it.",
    method: "POST",
    path: "/admin/crm/opportunities/:id",
    pathParams: ["id"],
    previewPath: "/admin/crm/opportunities/:id",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "title",
      "stage",
      "amount",
      "currency",
      "expected_close_date",
      "company_id",
      "owner_person_id",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Opportunity id, e.g. 'crmo_...'."),
        title: STR("New title."),
        stage: STR(
          "'prospecting' | 'sampling' | 'quoted' | 'negotiation' | 'won' | 'lost'."
        ),
        amount: { type: "number", description: "Revised value." },
        currency: STR("ISO currency."),
        expected_close_date: STR("ISO datetime."),
        company_id: STR("Reassign to this company."),
        owner_person_id: STR("Reassign to this contact."),
        metadata: { type: "object", description: "Metadata to merge." },
      },
      ["id"]
    ),
    sideEffects:
      "Moving a deal to 'won' or 'lost' closes it and takes it off the working board.",
  },
  {
    name: "log_crm_note",
    description:
      "Log a note against a CRM contact, company or deal — what was said on the call, what the buyer asked for. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/crm/notes",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: ["body", "author", "related_type", "related_id", "metadata"],
    inputSchema: obj(
      {
        body: STR("The note text."),
        author: STR("Who wrote it."),
        related_type: STR("'person' | 'company' | 'opportunity' | 'task'."),
        related_id: STR("Id of the record the note is about."),
        metadata: { type: "object", description: "Free-form detail." },
      },
      ["body"]
    ),
  },
  {
    name: "create_crm_task",
    description:
      "Create a follow-up task against a contact, company or deal. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/crm/tasks",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "title",
      "description",
      "due_date",
      "status",
      "priority",
      "assignee_person_id",
      "related_type",
      "related_id",
      "metadata",
    ],
    inputSchema: obj(
      {
        title: STR("What needs doing, e.g. 'Send swatch pack'."),
        description: STR("Detail."),
        due_date: STR("ISO datetime."),
        status: STR("'pending' (default) | 'in_progress' | 'completed' | 'cancelled'."),
        priority: STR("'low' | 'medium' (default) | 'high'."),
        assignee_person_id: STR("CRM contact responsible, 'crmp_...'."),
        related_type: STR("'person' | 'company' | 'opportunity'."),
        related_id: STR("Id of the related record."),
        metadata: { type: "object", description: "Free-form detail." },
      },
      ["title"]
    ),
  },

  {
    name: "list_crm_activities",
    description:
      "Read the interaction timeline for a CRM contact, company or deal — every call, message and note, with its direction. Pass related_type + related_id to scope it. Answers 'what have we actually said to them' and 'when did they last reply'. Returned newest-first.",
    method: "GET",
    path: "/admin/crm/activities",
    queryParams: [
      "related_type",
      "related_id",
      "direction",
      "channel",
      "activity_type",
      "limit",
      "offset",
    ],
    inputSchema: obj({
      related_type: STR("'person' | 'company' | 'opportunity'."),
      related_id: STR("Id of the record, e.g. 'crmp_...'."),
      direction: STR(
        "'inbound' (they contacted us) | 'outbound' (we contacted them) | 'internal' (logged on our side, nobody was reached)."
      ),
      channel: STR("'whatsapp' | 'email' | 'phone' | 'instagram' | 'facebook' | 'in_person' | 'other'."),
      activity_type: STR("'message' | 'call' | 'meeting' | 'note' | 'lifecycle' | 'system'."),
      ...PAGE_ONLY,
    }),
    nextSteps: ["log_crm_activity", "get_crm_contact"],
  },
  {
    name: "log_crm_activity",
    description:
      "Record an interaction with a CRM contact — an inbound reply, an outbound message, a call, a meeting. This is how the conversation state moves: logging an inbound activity marks the contact as replying, an outbound one as awaiting reply. Use direction 'internal' for something that did not actually reach them. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/crm/activities",
    write: true,
    sensitive: true,
    tier: "write",
    bodyParams: [
      "related_type",
      "related_id",
      "activity_type",
      "kind",
      "direction",
      "channel",
      "subject",
      "body",
      "summary",
      "actor_type",
      "actor_id",
      "message_id",
      "template_name",
      "recipient",
      "outcome",
      "occurred_at",
      "payload",
    ],
    inputSchema: obj(
      {
        related_type: STR("'person' | 'company' | 'opportunity'. Required."),
        related_id: STR("Id of the record this happened with. Required."),
        activity_type: STR(
          "'message' | 'call' | 'meeting' | 'note' | 'lifecycle' | 'system'. Required."
        ),
        kind: STR(
          "Finer type within the bucket, e.g. 'reply', 'quote_sent', 'no_answer'. Use 'opt_out' to mark somebody as do-not-contact."
        ),
        direction: STR(
          "'inbound' | 'outbound' | 'internal' (default). Getting this right is what makes the engagement state correct."
        ),
        channel: STR("'whatsapp' | 'email' | 'phone' | 'instagram' | 'facebook' | 'in_person' | 'other'."),
        subject: STR("Short subject line."),
        body: STR("What was said."),
        summary: STR("One-line timeline text. Computed automatically if omitted."),
        actor_type: STR("'system' | 'admin' | 'contact' | 'flow'."),
        actor_id: STR("Who did it."),
        message_id: STR("Correlating messaging_message id, when this was a real send."),
        template_name: STR("WhatsApp/email template used."),
        recipient: STR("Address or number it went to."),
        outcome: STR("'pending' | 'delivered' | 'replied' | 'no_answer' | 'bounced' | 'failed'."),
        occurred_at: STR(
          "ISO datetime the interaction happened. Defaults to now — pass it explicitly when recording something after the fact, which is normal for inbound messages."
        ),
        payload: { type: "object", description: "Type-specific structured extras." },
      },
      ["related_type", "related_id", "activity_type"]
    ),
    sideEffects:
      "Also recomputes the contact's engagement_state, which is what visual flows select on. Logging an activity with kind 'opt_out' makes the contact permanently do_not_contact.",
  },
  // ===== B2B quotes (#1389 S5, #1439) =======================================
  //
  // 🔑 `partner_id` is the whole difference from the partner surface. An admin
  // has no partner of their own, so the one being quoted FOR must be named —
  // and it is exactly what the catalogue and price checks validate against. It
  // is declared here and deliberately absent from the shared vocabulary,
  // because on the partner surface a caller naming another partner's id is the
  // one field that would let them freeze prices onto someone else's customers.
  {
    name: "list_quotes",
    description:
      "List B2B quotes across the platform (status, partner, buyer, totals, expiry, whether the buyer has viewed or accepted). Read.",
    method: "GET",
    path: "/admin/quotes",
    queryParams: ["limit", "offset", "q", "status", "partner_id"],
    inputSchema: obj({
      ...PAGINATION,
      status: STR(
        "Filter by status: 'active' | 'accepted' | 'revoked' | 'superseded' | 'expired'."
      ),
      partner_id: STR("Only quotes minted for this partner."),
    }),
  },
  {
    name: "get_quote",
    description:
      "Get one B2B quote in full: its lines and frozen prices, freight, tax, any DDP undertaking, and the buyer's view/acceptance state. Read.",
    method: "GET",
    path: "/admin/quotes/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Quote id.") }, ["id"]),
  },
  {
    name: "check_quote_readiness",
    description:
      "Dry-run a quote for a partner: price the basket, rate the freight, resolve the tax, and report EVERY blocking problem at once — without minting anything, emailing anyone or freezing a price. Always call this before `mint_quote`.",
    method: "POST",
    path: "/admin/quotes/readiness",
    /**
     * 🔑 A POST that is not a write, declared the same way `resolve_admin_query`
     * is: no `write` flag. The verb is a POST only because a basket does not fit
     * in a query string — the route freezes nothing and sends nothing.
     *
     * On this surface every write is `sensitive` by invariant, so flagging it
     * would put the rehearsal behind the confirm rail — which is how an
     * assistant ends up skipping the preflight and minting blind.
     */
    bodyParams: [...QUOTE_MINT_READINESS_BODY_PARAMS, "partner_id", "delivery_included"],
    inputSchema: obj(
      {
        ...quoteReadinessSchemaProps(),
        partner_id: STR("The partner being quoted for. Required on this surface."),
        delivery_included: BOOL("true = the price covers delivery, so no freight is charged. Not together with freight_override_amount."),
      },
      ["partner_id", "lines", "destination_country_code", "currency_code"]
    ),
    sideEffects:
      "Writes nothing and sends nothing. Prices the basket live and rates freight with the carrier, so it can be slow and it does consume a carrier rate call.",
    nextSteps: ["mint_quote"],
  },
  {
    name: "mint_quote",
    description:
      "Mint a B2B quote on a partner's behalf: freeze prices into a price list scoped to this buyer, and email them a link they can accept and pay a deposit against. " +
      QUOTE_MINT_WRITE_GUIDANCE,
    method: "POST",
    path: "/admin/quotes",
    write: true,
    sensitive: true,
    bodyParams: [...QUOTE_MINT_BODY_PARAMS, "partner_id", "enquiry_id", "delivery_included", "courier_cost_estimate"],
    inputSchema: obj(
      {
        ...quoteMintSchemaProps(),
        delivery_included: BOOL("true = the price covers delivery: the buyer is charged no freight and the quote says so. Not together with freight_override_amount."),
        courier_cost_estimate: NUM("What we expect the courier to cost us, in the quote currency. Staff only: neither the buyer nor the partner ever sees it. Only with delivery_included."),
        enquiry_id: STR(
          "Set it when this answers a buyer's request from that partner's shop (list_quote_enquiries, from_shop: true): the buyer's deposit then waits for this quote and comes off it. The buyer's address is taken from the request."
        ),
        partner_id: STR(
          "The partner this quote is minted FOR. Their catalogue, their store, their carrier, their prices — required on this surface."
        ),
      },
      [
        "partner_id",
        "buyer_email",
        "lines",
        "destination_country_code",
        "currency_code",
      ]
    ),
    sideEffects:
      "Creates a customer-group-scoped price list with a real expiry, sends the buyer an email containing the only copy of the quote link, and makes the quote acceptable into a cart. Re-minting for the same buyer SUPERSEDES their previous quote itself (#1435) — you do NOT need to revoke it first, and revoking first only costs the buyer a live link in the gap. Revoke a quote when it should not stand at all, not as a step before re-quoting.",
    nextSteps: ["get_quote", "revoke_quote"],
  },
  {
    name: "revoke_quote",
    description:
      "Revoke a quote: delete its frozen price list and make the buyer's link 404. Use it to WITHDRAW a quote that should not stand — a wrong price, a wrong buyer, a wrong lane. It is no longer needed before re-quoting the same buyer: the mint supersedes their previous quote itself, which is what #1435 fixed. Re-minting to kill a quote emails the buyer a second number they never asked for; revoking does not. The buyer IS emailed that it was withdrawn unless you pass notify_buyer: false; the result's buyer_notification says whether it went.",
    method: "POST",
    path: "/admin/quotes/:id/revoke",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    /**
     * The route reads exactly these two body fields (the buyer notice) and
     * nothing else. Still no `reason`: nothing stores one, and advertising it
     * would be the #1348 defect — accepted, `ok: true`, dropped.
     */
    bodyParams: ["notify_buyer", "buyer_message"],
    inputSchema: obj(
      {
        id: STR("Quote to revoke."),
        notify_buyer: {
          type: "boolean",
          description:
            "Email the buyer that the quote was withdrawn (default true). Send false only when you are telling them another way.",
        },
        buyer_message: STR(
          "Optional short note to the buyer, shown in the withdrawal email (e.g. 'a corrected quote follows'). The only text of yours they see."
        ),
      },
      ["id"]
    ),
    sideEffects:
      "The buyer's link stops working immediately and the buyer is emailed that the quote was withdrawn (unless notify_buyer: false). An already-accepted quote keeps its cart.",
  },

  // ===== Quote briefs (#2608) ==============================================
  // A brief is the buyer's "pick a style, pick a workshop" page. Every write
  // here sends the buyer NOTHING except open_quote_brief with email_buyer.
  {
    name: "list_quote_briefs",
    description:
      "List quote briefs (the buyer pages where she picks a style and the workshops), newest first: title, status, lead partner, buyer, views, the quote it became. Read.",
    method: "GET",
    path: "/admin/quote-briefs",
    queryParams: ["limit", "offset", "status", "partner_id"],
    inputSchema: obj({
      limit: INT("Max briefs (default 20, max 100)."),
      offset: INT("Pagination offset."),
      status: STR("'draft' | 'open' | 'submitted' | 'sampling' | 'quoted' | 'closed'."),
      partner_id: STR("Only briefs led by this partner."),
    }),
  },
  {
    name: "get_quote_brief",
    description:
      "Get one quote brief in full: its options (styles), each option's steps, each step's partner choices (choice id, partner, rate_id, samples), the estimate, the buyer's answers and picks. Read. Step ids feed add_quote_brief_partner; choice ids feed update_quote_brief_choice.",
    method: "GET",
    path: "/admin/quote-briefs/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Brief id.") }, ["id"]),
    nextSteps: ["add_quote_brief_partner", "add_quote_brief_step", "add_quote_brief_question", "update_quote_brief_question", "update_quote_brief_step", "update_quote_brief_choice", "update_quote_brief"],
  },
  {
    name: "create_quote_brief",
    description:
      "Create a quote brief as a DRAFT with NO buyer link: styles (options) made of steps (fabric, print, stitching), each step offering zero or more partners by name with an optional rate. A step with no partners shows as 'we're still finding a workshop'. Nothing is sent and the buyer cannot see it until open_quote_brief. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs",
    write: true,
    sensitive: true,
    bodyParams: [
      "partner_id", "title", "intro", "destination_country_code", "currency_code",
      "sample_quantity", "sample_days", "customer_id", "buyer_email",
      "recipient_name", "recipient_company", "options", "questions",
    ],
    inputSchema: obj(
      {
        partner_id: STR("The LEAD partner: the brief lives on their storefront domain (the buyer link is built from it)."),
        title: STR("What is being made, e.g. 'Round crossbody bags, made by hand'."),
        intro: STR("Short note at the top of the page, in the founder's voice."),
        destination_country_code: STR("ISO-2 country the goods ship to; decides the currency and the link's country path."),
        currency_code: STR("ISO-3; defaults from the destination."),
        sample_quantity: INT("Pieces in the sample run."),
        sample_days: INT("Days to make the samples."),
        customer_id: STR("Existing customer, if any."),
        buyer_email: STR("Buyer's email. Only used if open_quote_brief is later called with email_buyer."),
        recipient_name: STR("Shown as 'prepared for <name>'."),
        recipient_company: STR("Buyer's company."),
        options: {
          type: "array",
          description: "The styles the buyer picks from (at least one).",
          items: obj(
            {
              title: STR("Style name, e.g. 'Hand-painted, non-leather'."),
              description: STR("One line under the title."),
              story: STR("What the buyer can tell HER customers. True statements only (max 1000 chars)."),
              steps: {
                type: "array",
                description: "At least one step.",
                items: obj(
                  {
                    label: STR("e.g. 'Fabric', 'Hand painting', 'Bag stitching'."),
                    kind: { type: "string", enum: ["fabric", "process"], description: "fabric = bought by length; process = work done to it (default)." },
                    technique: STR("A technique slug from list_capability_techniques, when there is one."),
                    qty_per_piece: NUM("How much of the rate's unit one piece uses (0.8 m of fabric per bag). Omit = 1."),
                    note: STR("Note on the step."),
                    lead_days: INT("Days for this step when the rate has none."),
                    optional: BOOL("An extra the buyer may add (her own colour, a certificate). Counted in the estimate only when she turns it on. Default false."),
                    per_order: BOOL("Charged ONCE for the whole order, not per piece (₹500 per colour = one dye lot for all pieces; qty_per_piece then = number of colours). Default false."),
                    fibre_material_id: STR("A raw material (e.g. pashmina yarn, priced per kg) inside this step's price. Shown to the buyer as 'what's in the price'; never added to the estimate."),
                    fibre_grams: NUM("Grams of that fibre in one piece."),
                    choices: {
                      type: "array",
                      description: "Partners who could do this step. Empty = 'we're still finding a workshop'.",
                      items: obj(
                        {
                          partner_id: STR("Partner shown BY NAME to the buyer."),
                          rate_id: STR("A partner_capability_rate of THAT partner (list_partner_capability_rates). Omit for 'we'll confirm'."),
                          sample_ids: { type: "array", items: { type: "string" }, description: "That partner's capability sample ids to show as photos." },
                          note: STR("Note on the choice."),
                        },
                        ["partner_id"]
                      ),
                    },
                  },
                  ["label"]
                ),
              },
            },
            ["title", "steps"]
          ),
        },
        questions: {
          type: "array",
          description: "Omit to use the default made-to-order questions.",
          items: obj(
            {
              key: STR("lower_snake_case."),
              label: STR("Question text."),
              help: STR("Help text."),
              kind: { type: "string", enum: ["text", "long_text", "number", "choice", "multi_choice", "colours", "date", "boolean", "link", "file"], description: "colours = she adds one or more colours, each with a picker, a typed name or reference, and a number of pieces." },
              options: { type: "array", items: { type: "string" }, description: "choice / multi_choice: the choices. colours: optional presets, each 'Deep maroon #6b1f2a', '#6b1f2a' or 'Undyed'." },
              allow_custom: BOOL("choice / multi_choice: she may add a note to each pick, and an 'Other' of her own. Default false."),
              required: BOOL("Must be answered to send the brief."),
            },
            ["key", "label", "kind"]
          ),
        },
      },
      ["partner_id", "title", "destination_country_code", "options"]
    ),
    sideEffects: "Creates a draft brief. No link exists and nobody is told until open_quote_brief.",
    nextSteps: ["get_quote_brief", "open_quote_brief"],
  },
  {
    name: "update_quote_brief",
    description:
      "Change a brief's title, intro, sample size/days, whether delivery is included in the price, status or the quote it became. Partial. Keeps the same buyer link. Partners are changed with add_quote_brief_partner / update_quote_brief_choice instead. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["title", "intro", "sample_quantity", "sample_days", "delivery_included", "gst_rate", "deposit_pct", "balance_trigger", "buyer_email", "destination_postal_code", "destination_city", "auto_quote", "auto_quote_with_notes", "auto_quote_max_total", "status", "quote_id"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        title: STR("New title."),
        intro: STR("New intro."),
        sample_quantity: INT("Pieces in the sample run."),
        sample_days: INT("Days to make the samples."),
        delivery_included: BOOL("true = the prices already include delivery: the buyer's page says delivery is included and tax is added, instead of 'Freight and taxes not included'. Default false. Set it only when the rates really cover delivery."),
        gst_rate: NUM("GST in percent, shown as its own line on a style with parts. null = the page says tax is added and names no number. Never guess it."),
        deposit_pct: INT("Deposit in percent for this buyer, put on the quote made from the brief. null = 30%."),
        balance_trigger: { type: "string", enum: ["dispatch", "sample_approved", "manual"], description: "What makes the rest due. Default: before dispatch." },
        buyer_email: STR("Where the quote goes. null clears."),
        destination_postal_code: STR("Delivery postcode for the quote. null clears."),
        destination_city: STR("Delivery city for the quote. null clears."),
        auto_quote: BOOL("true = send the quote by itself as soon as the buyer submits, with nobody checking it. It waits for staff, and says why, unless every step has a confirmed price before GST marked as what we sell at, the maker is picked where prices differ, delivery is included, and the email, postcode, GST rate, weights and highest total are filled in. Only on a clear yes from staff."),
        auto_quote_with_notes: BOOL("true = send it also when the buyer wrote words of their own. Default false."),
        auto_quote_max_total: NUM("The most an automatic quote may come to, with GST, in the brief's currency. Without it none goes."),
        status: { type: "string", enum: ["draft", "open", "submitted", "sampling", "quoted", "closed"], description: "Moving past draft needs a link (open_quote_brief) first. 'quoted'/'closed' freeze the partners and rates." },
        quote_id: STR("The quote this brief became."),
      },
      ["id"]
    ),
    sideEffects: "The buyer sees the change on her next view. Sends nothing.",
  },
  {
    name: "make_quote_from_brief",
    description:
      "Fill a DRAFT quote from a brief the buyer has sent: one line per kind of piece with the colours and answers, one per cost charged once, plus the GST rate, deposit and buyer. Answers with draft_id and to_check (prices that are missing, unconfirmed or depend on the maker). One draft per brief: a second call returns the same one. Staff then check it, fill in the weights and mint it in the admin (/quotes/drafts/<draft_id>). Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/quote",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["refill"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        refill: BOOL("true = take the buyer's latest answers into the draft that is already open. Prices typed on the draft are replaced."),
      },
      ["id"]
    ),
    sideEffects: "Creates a draft only staff can see. Sends nothing and freezes no price.",
    nextSteps: ["get_quote_brief"],
  },

  // ===== Producer enquiries (#2856) ========================================
  // A producer partner asks for goods ("5 Pashminas"); the suppliers we invite
  // each answer with their own partner quote. A newly invited supplier is emailed
  // and gets a bell + phone push (`notifySuppliersOfEnquiry`).
  {
    name: "get_partner_b2b_requests",
    description:
      "Whether each shop of a partner may take buying requests from its product pages (allowed, set by JYT) and whether it is on now (receives_b2b_requests).",
    method: "GET",
    path: "/admin/partners/:id/b2b-request-settings",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
    nextSteps: ["set_partner_b2b_requests"],
  },
  {
    name: "set_partner_b2b_requests",
    description:
      "Let ONE shop of a partner take buying requests, and switch them on or off. allowed:true with receives_b2b_requests:true opens the shop now: its product pages show 'Enquire for B2B' and buyers pay a refundable deposit through JYT. allowed:false closes it and hides the switch from the partner. Every shop starts not allowed. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/b2b-request-settings",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["store_id", "allowed", "receives_b2b_requests"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        store_id: STR("The shop, from get_partner_b2b_requests."),
        allowed: BOOL("JYT lets this shop take buying requests. The partner sees the switch only then."),
        receives_b2b_requests: BOOL("The shop's own switch."),
      },
      ["id", "store_id"]
    ),
    sideEffects: "Buyers see or lose the button on their next page load. Sends nothing.",
    nextSteps: ["get_partner_b2b_requests"],
  },
  {
    name: "list_quote_enquiries",
    description:
      "List buying requests, newest first: title, quantity, the producer (buyer partner), each invited supplier and their status (invited/quoted/declined), and the quotes received so far. `from_shop: true` = a buyer sent it from that partner's own shop: there is no producer, `lines` are the pieces, `files` the photos and `deposit` the refundable deposit they paid (5% of the listed price, within limits; `refund_due_at` is when it goes back by itself). A buyer's own price is NOT here: see list_price_asks. Read.",
    method: "GET",
    path: "/admin/quote-enquiries",
    queryParams: ["buyer_partner_id", "status", "limit", "offset"],
    inputSchema: obj({
      buyer_partner_id: STR("Only enquiries for this producer partner."),
      status: STR("'open' | 'closed' | 'cancelled' | 'awaiting_deposit' (sent from a shop, deposit not paid; hidden unless asked for)."),
      limit: INT("Max enquiries (default 20, max 100)."),
      offset: INT("Pagination offset."),
    }),
    nextSteps: ["update_quote_enquiry"],
  },
  {
    name: "create_quote_enquiry",
    description:
      "Post an enquiry FOR a producer partner (the buyer) and invite supplier partners to quote on it. The producer sees it in their partner app; each invited supplier sees it (but never the other suppliers) and answers with a normal quote from their own store. MESSAGES the suppliers: each one is emailed and gets an app notification straight away. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-enquiries",
    write: true,
    sensitive: true,
    bodyParams: [
      "buyer_partner_id", "title", "details", "quantity",
      "destination_country_code", "for_customer_name", "for_customer_email",
      "for_customer_phone", "ship_to_address_1", "ship_to_city",
      "ship_to_postal_code", "supplier_partner_ids",
    ],
    inputSchema: obj(
      {
        buyer_partner_id: STR("The producer partner asking for the goods."),
        title: STR("What is wanted, e.g. '5 Pashminas'."),
        details: STR("Longer description: colours, sizes, deadline."),
        quantity: INT("How many pieces."),
        destination_country_code: STR("ISO-2 country the goods go to."),
        for_customer_name: STR("When the producer is buying for its own customer: that customer's name (e.g. 'Meera')."),
        for_customer_email: STR("The end customer's email. SET IT and every supplier's quote is addressed to this customer: she gets the quote link, accepts and pays the supplier directly (the producer earns via the supplier's payout fee) and the producer cannot accept it. LEAVE IT OUT and quotes go to the producer, who pays the supplier."),
        for_customer_phone: STR("The end customer's phone, for the courier."),
        ship_to_address_1: STR("Street address the goods ship to."),
        ship_to_city: STR("City the goods ship to (the end customer's), so suppliers can price the courier."),
        ship_to_postal_code: STR("Postcode the goods ship to."),
        supplier_partner_ids: {
          type: "array",
          items: { type: "string" },
          description: "Partners invited to quote (at least one). Never the producer itself.",
        },
      },
      ["buyer_partner_id", "title", "supplier_partner_ids"]
    ),
    sideEffects: "Creates the enquiry and one 'invited' row per supplier. The producer and suppliers see it in their apps. Every invited supplier is emailed and notified in the app.",
    nextSteps: ["list_quote_enquiries"],
  },
  {
    name: "update_quote_enquiry",
    description:
      "Change an enquiry's title, details, quantity, destination or status (open/closed/cancelled), or REPLACE its supplier list. When replacing suppliers: new ids are invited; a dropped supplier is removed only if still 'invited' with no quote — quoted or declined suppliers stay. Partial. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-enquiries/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: [
      "title", "details", "quantity", "destination_country_code",
      "for_customer_name", "for_customer_email", "for_customer_phone",
      "ship_to_address_1", "ship_to_city", "ship_to_postal_code",
      "status", "supplier_partner_ids",
    ],
    inputSchema: obj(
      {
        id: STR("Enquiry id (qenq_...)."),
        title: STR("New title."),
        details: STR("New details."),
        quantity: INT("New quantity."),
        destination_country_code: STR("ISO-2 country."),
        for_customer_name: STR("The producer's own customer the goods are for."),
        for_customer_email: STR("The end customer's email. Set = quotes minted FROM NOW ON go to this customer (she accepts and pays the supplier directly); send \"\" to clear it so quotes go to the producer again. Quotes already sent keep their addressee."),
        for_customer_phone: STR("The end customer's phone."),
        ship_to_address_1: STR("Street address the goods ship to."),
        ship_to_city: STR("City the goods ship to."),
        ship_to_postal_code: STR("Postcode the goods ship to."),
        status: { type: "string", enum: ["open", "closed", "cancelled"], description: "closed/cancelled stops new quotes and producer edits." },
        supplier_partner_ids: {
          type: "array",
          items: { type: "string" },
          description: "The FULL supplier list (replaces the current one). Never the producer itself.",
        },
      },
      ["id"]
    ),
    sideEffects: "Producer and suppliers see the change on their next view. Suppliers this edit newly invites are emailed and notified in the app; nobody else is. Closing or cancelling a shop buyer's request (from_shop) with no quote sent REFUNDS their deposit.",
  },

  // ===== A buyer's own price (#2984) =======================================
  // 🔴 For JYT staff only. The shop must never learn the amount, the note, or
  // that the buyer asked. Nothing like these may exist in the partner registry.
  {
    name: "list_price_asks",
    description:
      "The prices buyers asked JYT for on a quote, or had in mind when they sent a request, newest first: the amount (`basis` piece or total), their note, what they were quoted and the gap. Several can be open at once: `unproven: true` means an earlier ask exists and this one came from another browser, so anyone with the quote link may have sent it; check with the buyer before answering. CONFIDENTIAL to JYT: never put the amount, the note, or the fact that a buyer asked into anything a partner reads (a message, a task, a quote note, a WhatsApp). Read.",
    method: "GET",
    path: "/admin/price-asks",
    queryParams: ["quote_id", "enquiry_id", "status", "limit", "offset"],
    inputSchema: obj({
      quote_id: STR("Only about this quote, and the request it answers."),
      enquiry_id: STR("Only about this buying request."),
      status: STR("'open' | 'replaced' (the same browser sent a newer one) | 'revised' | 'declined'."),
      limit: INT("Max rows (default 20, max 100)."),
      offset: INT("Pagination offset."),
    }),
    nextSteps: ["revise_price_ask", "ask_shop_better_price", "answer_price_ask"],
  },
  {
    name: "revise_price_ask",
    description:
      "Answer a buyer's own price with a NEW QUOTE like the one they have, at the prices you give. Send `preview: true` first: it returns the goods total before and after and sends nothing. The shop sees the new quote's prices, as with any quote JYT makes. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/price-asks/:id/revise",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["lines", "ttl_days", "note", "preview"],
    inputSchema: obj(
      {
        id: STR("Price ask id (qpask_...) from list_price_asks."),
        lines: {
          type: "array",
          items: obj(
            { variant_id: STR("A piece on the quote."), unit_amount: { type: "number", description: "New price of ONE piece, in the quote's currency." } },
            ["variant_id", "unit_amount"]
          ),
          description: "The pieces whose price changes. The others keep theirs.",
        },
        ttl_days: INT("How many days the new quote is open (default 14)."),
        note: STR("A note the buyer sees beside their ask."),
        preview: { type: "boolean", description: "true = only work out the totals; nothing is made or sent." },
      },
      ["id", "lines"]
    ),
    sideEffects:
      "Makes a new quote, replaces the old one, and emails the buyer the new link. Freight, extras and deposit terms stay. The buyer's shop deposit then waits for the new quote.",
    nextSteps: ["get_quote"],
  },
  {
    name: "ask_shop_better_price",
    description:
      "Ask the shop for a better price on its quote, with JYT'S OWN figure or none. NEVER use the buyer's figure: the shop would learn it (refused unless same_as_buyer_ok). Send `preview: true` first: it returns the exact words the shop gets, and `same_as_buyer`. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/price-asks/:id/ask-shop",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["amount", "basis", "same_as_buyer_ok", "preview"],
    inputSchema: obj(
      {
        id: STR("Price ask id (qpask_...)."),
        amount: { type: "number", description: "JYT's own figure, in the quote's currency. Leave out to name none." },
        basis: { type: "string", enum: ["piece", "total"], description: "What the figure is for (default piece)." },
        same_as_buyer_ok: { type: "boolean", description: "Only when a person said the shop may get the buyer's own figure." },
        preview: { type: "boolean", description: "true = return the words and send nothing." },
      },
      ["id"]
    ),
    sideEffects: "The shop gets a bell, a phone push and an email. The words do not say that a buyer asked.",
    nextSteps: ["list_price_asks"],
  },
  {
    name: "answer_price_ask",
    description:
      "Close a buyer's own price with an answer: 'declined', or 'revised' after you changed the freight or the date of the same quote yourself. The buyer is emailed; the shop hears nothing. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/price-asks/:id/answer",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["outcome", "note"],
    inputSchema: obj(
      {
        id: STR("Price ask id (qpask_...)."),
        outcome: { type: "string", enum: ["declined", "revised"], description: "What we answered." },
        note: STR("A note to the buyer, in the email and on their page."),
      },
      ["id", "outcome"]
    ),
    sideEffects: "Emails the buyer. Their quote, and the day their deposit goes back, do not change.",
    nextSteps: ["list_price_asks"],
  },
  {
    name: "add_quote_brief_partner",
    description:
      "Add a partner (workshop) to one STEP of an existing brief, with an optional rate, sample photos and note: e.g. a digital-print workshop found after the buyer already has the link. Same link; her answers and picks stay. Refused if the partner is already on that step, or the brief is quoted/closed. Get step ids from get_quote_brief. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/steps/:stepId/choices",
    pathParams: ["id", "stepId"],
    write: true,
    sensitive: true,
    bodyParams: ["partner_id", "rate_id", "sample_ids", "note"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        stepId: STR("Step id (qbstep_...) from get_quote_brief."),
        partner_id: STR("The partner to add. Shown BY NAME to the buyer."),
        rate_id: STR("A partner_capability_rate of THAT partner. Omit for 'we'll confirm'."),
        sample_ids: { type: "array", items: { type: "string" }, description: "That partner's capability sample ids to show." },
        note: STR("Note on the choice."),
      },
      ["id", "stepId", "partner_id"]
    ),
    sideEffects: "The buyer sees the new workshop on her next view; the estimate includes its rate. Sends nothing.",
    nextSteps: ["get_quote_brief"],
  },
  {
    name: "update_quote_brief_option",
    description:
      "Change ONE style (option) of an existing brief: its title, its description, or whether the buyer sees it (hidden:true = off their page entirely, with its steps, prices and the questions only it asks; hidden:false = back again, nothing is deleted). Same link; every answer stays; sends nothing. Hiding is REFUSED for the last style shown, and for the one the buyer picked unless exactly one other is left, which then becomes the pick. Refused once the brief is quoted/closed. Style ids (qbopt_...) from get_quote_brief. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/options/:optionId",
    pathParams: ["id", "optionId"],
    write: true,
    sensitive: true,
    bodyParams: ["title", "description", "hidden"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        optionId: STR("Style id (qbopt_...) from get_quote_brief."),
        title: STR("New style title."),
        description: STR("The text under the title; null clears."),
        hidden: BOOL("true = take the style off the buyer's page; false = show it again."),
      },
      ["id", "optionId"]
    ),
    sideEffects: "The buyer sees the change on their next view. Sends nothing.",
    nextSteps: ["get_quote_brief"],
  },
  {
    name: "add_quote_brief_part",
    description:
      "Add a PART to one style of an existing brief, for an order with more than one kind of piece: e.g. '20 plain stoles' and '3 extra in a custom size'. Each part gets its own card on the buyer's page with its quantity, its questions, its prices and its total. Then put steps and questions in it with part_id (update_quote_brief_step, update_quote_brief_question, or the add tools). While a style has a part, its general 'quantity' question is not asked and a per-piece step in no part counts for ALL pieces. Same link; every answer stays; sends nothing. Refused once the brief is quoted/closed. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/options/:optionId/parts",
    pathParams: ["id", "optionId"],
    write: true,
    sensitive: true,
    bodyParams: ["title", "quantity", "min_quantity", "size", "position", "unit_weight_grams", "hs_code", "handmade_shawl"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        optionId: STR("Style id (qbopt_...) from get_quote_brief."),
        title: STR("What this kind of piece is, without the number, e.g. 'Plain stoles'."),
        quantity: INT("Pieces in this part."),
        min_quantity: INT("Let the buyer change the number of pieces, but never below this. Omit = the number is fixed."),
        size: STR("In words, e.g. '70 x 200 cm'."),
        position: INT("Place among the parts, 0 first. Omit = last."),
        unit_weight_grams: INT("Weight of one piece, for the quote. Staff only."),
        hs_code: STR("HSN of the piece, 4 to 8 digits, for the quote. Staff only."),
        handmade_shawl: BOOL("true = staff confirmed it is a handmade shawl: 5% GST at any price. Needs HSN 6214 or 6117."),
      },
      ["id", "optionId", "title", "quantity"]
    ),
    sideEffects: "The buyer sees the part on their next view. Sends nothing.",
    nextSteps: ["update_quote_brief_step", "add_quote_brief_question", "get_quote_brief"],
  },
  {
    name: "update_quote_brief_part",
    description:
      "Change ONE part of an existing brief: title, quantity, the least the buyer may choose, size, place, or whether the buyer sees it (hidden:true = off the page with its steps, questions and money; nothing is deleted). The buyer's answers stay: if the colours no longer add up to a new quantity, the page says so and the buyer must correct them before sending again. A number the buyer chose stays too. Same link; sends nothing. Refused once the brief is quoted/closed. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/parts/:partId",
    pathParams: ["id", "partId"],
    write: true,
    sensitive: true,
    bodyParams: ["title", "quantity", "min_quantity", "size", "position", "unit_weight_grams", "hs_code", "handmade_shawl", "hidden"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        partId: STR("Part id (qbpart_...) from get_quote_brief."),
        title: STR("New title."),
        quantity: INT("New number of pieces."),
        min_quantity: INT("Let the buyer change the number of pieces, but never below this. null = the number is fixed at quantity."),
        size: STR("New size in words; null clears."),
        position: INT("Place among the parts, 0 first."),
        unit_weight_grams: INT("Weight of one piece, for the quote. Staff only."),
        hs_code: STR("HSN of the piece, 4 to 8 digits, for the quote. Staff only."),
        handmade_shawl: BOOL("true = staff confirmed it is a handmade shawl: 5% GST at any price. Needs HSN 6214 or 6117."),
        hidden: BOOL("true = take the part off the buyer's page; false = show it again."),
      },
      ["id", "partId"]
    ),
    sideEffects: "The buyer sees the change on their next view. Sends nothing.",
    nextSteps: ["get_quote_brief"],
  },
  {
    name: "update_quote_brief_step",
    description:
      "Change ONE step of an existing brief, or hide it (hidden:true = off her page, out of the estimate; reversible): its label, the note the buyer reads, its days, qty_per_piece, or the fibre inside its price (fibre_material_id = a raw material priced per kg, e.g. pashmina yarn; fibre_grams = grams per piece) for the 'what's in the price' breakdown. Omitted fields stay; null clears. Same link; her answers and picks stay; sends nothing. Refused once the brief is quoted/closed. Step ids from get_quote_brief. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/steps/:stepId",
    pathParams: ["id", "stepId"],
    write: true,
    sensitive: true,
    bodyParams: ["label", "note", "lead_days", "qty_per_piece", "per_order", "part_id", "hidden", "fibre_material_id", "fibre_grams", "work_label", "work_days", "work_day_rate"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        stepId: STR("Step id (qbstep_...) from get_quote_brief."),
        part_id: STR("Put the step in this part (qbpart_...), so it counts that part's pieces; null = back to the whole order (all pieces). A step that was charged once for N pieces becomes per piece with per_order:false AND qty_per_piece:1 in the same call."),
        hidden: BOOL("true = take the step off her page and out of every figure (steps are never deleted); false = show it again."),
        label: STR("New step label."),
        note: STR("Note shown to the buyer; null clears."),
        lead_days: INT("Days for this step when the rate has none; null clears."),
        qty_per_piece: NUM("How much of the rate's unit one piece uses; null = 1."),
        per_order: BOOL("Charged ONCE for the whole order, not per piece (₹500 per colour = one dye lot)."),
        fibre_material_id: STR("Raw material id inside this step's price (priced per kg); null clears."),
        fibre_grams: NUM("Grams of that fibre in one piece; null clears."),
        work_label: STR("What the hand work inside this step's price is, e.g. 'Hand embroidery (sozni)'; null = the step's technique."),
        work_days: NUM("Days of hand work for ONE piece; null clears. With work_day_rate, shown as 'what's in the price'; never added to the estimate."),
        work_day_rate: NUM("The maker's rate for one day of that work, in the brief's currency; null clears."),
      },
      ["id", "stepId"]
    ),
    nextSteps: ["get_quote_brief"],
  },
  {
    name: "update_quote_brief_question",
    description:
      "Change ONE question of an existing brief: its label, the help line under it, its kind, its choices or preset colours, allow_custom (a note per pick and an 'Other'), whether it must be answered, or which styles ask it (option_ids; a ready made style can ask only quantity). The key never changes; her answer stays, and a change her answer would not fit is REFUSED (add a new question with add_quote_brief_question instead). A new kind drops the old kind's options unless you send new ones. Same link; sends nothing. Refused once the brief is quoted/closed. Question ids (qbq_...) from get_quote_brief. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/questions/:questionId",
    pathParams: ["id", "questionId"],
    write: true,
    sensitive: true,
    bodyParams: ["label", "help", "kind", "options", "allow_custom", "required", "option_ids", "part_id", "only_listed", "must_add_up"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        questionId: STR("Question id (qbq_...) from get_quote_brief."),
        label: STR("New question text."),
        help: STR("Help line under the question; null clears."),
        kind: { type: "string", enum: ["text", "long_text", "number", "choice", "multi_choice", "colours", "date", "boolean", "link", "file"], description: "colours = she adds one or more colours, each with a picker, a typed name or reference, and a number of pieces." },
        options: { type: "array", items: { type: "string" }, description: "The FULL new list. choice / multi_choice: the choices. colours: optional presets, each 'Deep maroon #6b1f2a', '#6b1f2a' or 'Undyed'." },
        allow_custom: BOOL("choice / multi_choice only: she may add a note to each pick, and an 'Other' of her own."),
        required: BOOL("Must be answered before she can send the brief."),
        option_ids: { type: ["array", "null"], items: { type: "string" }, description: "Only these styles (qbopt_... ids) show the question; null = every style. A hidden question is never required." },
        part_id: STR("Ask it inside this part's card (qbpart_...), on that part's style; clears option_ids. null = out of the part."),
        only_listed: BOOL("colours only: the buyer may pick only the preset colours in options."),
        must_add_up: BOOL("colours in a part only: the pieces must add up to the part's quantity before the brief can be sent."),
      },
      ["id", "questionId"]
    ),
    nextSteps: ["get_quote_brief"],
  },
  {
    name: "add_quote_brief_question",
    description:
      "Add a QUESTION to an existing brief, e.g. a colours question or one about sizes the buyer has not been asked yet. Same link; her other answers and picks stay; sends nothing. Refused once the brief is quoted/closed, or when the key is already used on this brief. To change an existing question use update_quote_brief_question. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/questions",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["key", "label", "help", "kind", "options", "allow_custom", "required", "option_ids", "part_id", "only_listed", "must_add_up", "position"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        key: STR("lower_snake_case, unique within the brief, e.g. 'size_split'. Cannot be changed later."),
        label: STR("Question text."),
        help: STR("Help line under the question."),
        kind: { type: "string", enum: ["text", "long_text", "number", "choice", "multi_choice", "colours", "date", "boolean", "link", "file"], description: "colours = she adds one or more colours, each with a picker, a typed name or reference, and a number of pieces." },
        options: { type: "array", items: { type: "string" }, description: "choice / multi_choice: the choices (required). colours: optional presets, each 'Deep maroon #6b1f2a', '#6b1f2a' or 'Undyed'." },
        allow_custom: BOOL("choice / multi_choice only: she may add a note to each pick, and an 'Other' of her own. Default false."),
        required: BOOL("Must be answered before she can send the brief. Default false."),
        option_ids: { type: ["array", "null"], items: { type: "string" }, description: "Only these styles (qbopt_... ids) show the question; omit = every style." },
        part_id: STR("Ask it inside this part's card (qbpart_...). Not with option_ids."),
        only_listed: BOOL("colours only: the buyer may pick only the preset colours in options."),
        must_add_up: BOOL("colours in a part only: the pieces must add up to the part's quantity before the brief can be sent."),
        position: INT("0-based slot among the questions. Omit = last."),
      },
      ["id", "key", "label", "kind"]
    ),
    sideEffects: "The buyer sees the new question on her next view. Sends nothing.",
    nextSteps: ["get_quote_brief"],
  },
  {
    name: "add_quote_brief_step",
    description:
      "Add a STEP (with its partners) to one OPTION of an existing brief: e.g. an optional 'Your colour' or 'GI certificate' extra, or a process that was missing. optional:true makes it an extra the buyer switches on; it counts in the estimate only then. Same link; her answers and picks stay. Refused once the brief is quoted/closed. Get option ids from get_quote_brief. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/options/:optionId/steps",
    pathParams: ["id", "optionId"],
    write: true,
    sensitive: true,
    bodyParams: ["label", "kind", "technique", "qty_per_piece", "note", "lead_days", "optional", "per_order", "part_id", "fibre_material_id", "fibre_grams", "position", "choices"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        optionId: STR("Option id (qbopt_...) from get_quote_brief."),
        label: STR("e.g. 'Your colour', 'GI tag and certificate'."),
        kind: { type: "string", enum: ["fabric", "process"], description: "fabric = bought by length; process = work done to it (default)." },
        technique: STR("A technique slug from list_capability_techniques, when there is one."),
        qty_per_piece: NUM("How much of the rate's unit one piece uses. Omit = 1."),
        note: STR("Note on the step, shown to the buyer."),
        lead_days: INT("Days for this step when the rate has none."),
        optional: BOOL("An extra the buyer may add; counted only when she turns it on. Default false."),
        per_order: BOOL("Charged ONCE for the whole order, not per piece (₹500 per colour = one dye lot). Default false."),
        part_id: STR("The part this step is for (qbpart_...). Omit = the whole order: a per-piece step then counts for ALL pieces."),
        fibre_material_id: STR("A raw material (e.g. pashmina yarn, priced per kg) inside this step's price, for 'what's in the price'."),
        fibre_grams: NUM("Grams of that fibre in one piece."),
        position: INT("0-based slot among the option's steps (the order the work happens in). Omit = last."),
        choices: {
          type: "array",
          description: "Partners who could do this step. Empty = 'we're still finding a workshop'.",
          items: obj(
            {
              partner_id: STR("Partner shown BY NAME to the buyer."),
              rate_id: STR("A partner_capability_rate of THAT partner. Omit for 'we'll confirm'."),
              sample_ids: { type: "array", items: { type: "string" }, description: "That partner's capability sample ids to show as photos." },
              note: STR("Note on the choice."),
            },
            ["partner_id"]
          ),
        },
      },
      ["id", "optionId", "label"]
    ),
    sideEffects: "The buyer sees the new step on her next view; a required step changes her estimate at once, an optional one only when she turns it on. Sends nothing.",
    nextSteps: ["get_quote_brief"],
  },
  {
    name: "update_quote_brief_choice",
    description:
      "Attach, swap or clear a partner's rate (null = back to 'we'll confirm'), samples or note on one existing choice of a brief. The partner itself does not change; the rate and samples must be that partner's. Refused once the brief is quoted/closed. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/choices/:choiceId",
    pathParams: ["id", "choiceId"],
    write: true,
    sensitive: true,
    bodyParams: ["rate_id", "cost_rate_id", "sample_ids", "note"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        choiceId: STR("Choice id (qbch_...) from get_quote_brief."),
        rate_id: { type: ["string", "null"], description: "The partner's rate id, or null to clear." },
        cost_rate_id: { type: ["string", "null"], description: "The rate that says what this partner charges US, for the margin in get_quote_brief. The buyer never sees it. null clears." },
        sample_ids: { type: "array", items: { type: "string" }, description: "Replaces the samples shown; [] clears." },
        note: { type: ["string", "null"], description: "Note, or null to clear." },
      },
      ["id", "choiceId"]
    ),
    sideEffects: "The buyer's estimate changes on her next view. Sends nothing.",
  },
  {
    name: "open_quote_brief",
    description:
      "Mint the buyer's link for a brief and return it (shown ONCE). 🔴 Opening a brief that already has a link REPLACES it: the old link stops working for the buyer. To change a live brief use update_quote_brief / add_quote_brief_partner instead, which keep her link. Sends no email unless email_buyer is true. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/open",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["ttl_days", "email_buyer"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        ttl_days: INT("Days the link lives (default 60)."),
        email_buyer: BOOL("Email the link to the brief's buyer_email. Off unless set."),
      },
      ["id"]
    ),
    sideEffects: "A draft becomes open. Any previous link dies. Emails the buyer only with email_buyer: true.",
  },
  {
    name: "post_quote_brief_update",
    description:
      "Post an update the buyer sees on her brief link: sample progress, photos of the sample pieces, a confirmed price. Sends nothing by itself. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/quote-briefs/:id/updates",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["kind", "message", "media_urls"],
    inputSchema: obj(
      {
        id: STR("Brief id."),
        kind: { type: "string", enum: ["note", "sample", "price"], description: "Default note." },
        message: STR("What she reads."),
        media_urls: { type: "array", items: { type: "string" }, description: "Photo URLs." },
      },
      ["id", "message"]
    ),
    sideEffects: "Visible to the buyer on her next view. Sends nothing.",
  },

  // ===== Stats dashboards + panels =========================================
  {
    name: "create_stats_dashboard",
    description:
      "Create an empty stats dashboard (a container that holds stats panels). Returns the dashboard id, which create_stats_panel needs. Pass a name and optionally a description/icon/color. Use this when the user wants a new stats view for a metric they care about.",
    method: "POST",
    path: "/admin/stats/dashboards",
    write: true,
    sensitive: true,
    bodyParams: ["name", "description", "icon", "color", "metadata"],
    inputSchema: obj(
      {
        name: STR("Dashboard name (required)."),
        description: STR("What this dashboard shows."),
        icon: STR("Icon key, e.g. 'chart-no-axes-combined'."),
        color: STR("Hex accent color, e.g. '#10b981'."),
        metadata: {
          type: "object",
          description:
            "Free-form metadata. Set { investor: true } to expose the dashboard on the investor surface.",
        },
      },
      ["name"]
    ),
    sideEffects:
      "Creates an empty dashboard only — no panels, no data. Panels are added afterwards with create_stats_panel.",
    nextSteps: ["create_stats_panel"],
  },
  {
    name: "create_stats_panel",
    description:
      "Create a stats panel on a dashboard, driven by operation_type + operation_options JSON. The panel's data resolves LIVE from the configured operation — nothing is stored as a number. For the dynamic metric_sections operation, pass operation_options = { currency, window_days, sections: { <name>: { entity, filters, aggregates: { <key>: { fn, field?, range?, normalize_interval? } }, currency_key?, echo? } | { derived: { ref, aggregate, multiply?, add? }, echo? } } }. The `entity` MUST be a real query.graph name — call list_graph_entities first (plural snake_case, e.g. 'order_transactions' for paid orders, 'partner_fees' for commission, 'partner_subscriptions' for subscriptions); never invent names like 'orders'/'subscriptions'/'payments'. `echo` is an OBJECT of booleans like { window_days: true } or { currency: true } — it declares which context keys the section output carries; it is NOT text, and the section's label is the section NAME. A trailing-window aggregate uses `range: { date_field }` (no last_days) so it follows the panel's window_days. Set metadata.public true only if the panel is safe to expose publicly (GET /web/stats/panels/:id/data).",
    method: "POST",
    path: "/admin/stats/dashboards/:id/panels",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: [
      "name",
      "type",
      "operation_type",
      "operation_options",
      "display",
      "cache_ttl_seconds",
      "metadata",
    ],
    inputSchema: obj(
      {
        id: STR("Dashboard id from create_stats_dashboard."),
        name: STR("Panel name (required)."),
        type: STR("'metric' (default) | 'list' | 'table' | 'bar' | 'line' | 'area' | 'label'."),
        operation_type: STR(
          "Operation that computes this panel's data: 'metric_sections' (dynamic multi-metric), 'aggregate_data', 'time_series', and other registered operations."
        ),
        operation_options: {
          type: "object",
          description:
            "Operation JSON. For metric_sections: { currency, window_days, sections: { name: { entity, filters, aggregates: { key: { fn, field?, range?, normalize_interval? } }, currency_key?, echo? } | { derived: { ref, aggregate, multiply?, add? }, echo? } } }. `echo` is an OBJECT of booleans ({ window_days: true }, { currency: true }) — not text; the section name is the label.",
        },
        display: {
          type: "object",
          description: "Renderer config (e.g. { exclude_columns: [...] }).",
        },
        cache_ttl_seconds: {
          type: "integer",
          description: "In-memory cache seconds for this panel's resolved data (null disables).",
        },
        metadata: {
          type: "object",
          description:
            "Free-form metadata. Set { public: true } to expose via the unauthenticated GET /web/stats/panels/:id/data read.",
        },
      },
      ["id", "name", "operation_type"]
    ),
    sideEffects:
      "Creates a panel whose data resolves live from the configured operation on every read. Setting metadata.public true exposes the panel without auth — do that only for safe aggregates.",
    nextSteps: ["get_admin_stats"],
  },

  // ===== Coverage follow-on: singular reads the money/inventory flows demand ===
  //
  // These close the reads a batch of write tools already required and never
  // provided: `list_inventory_orders` had no `get_inventory_order` to open one
  // row; `create_payment_submission` had no way to check whether a run was
  // already billed; the partner-scoped write tools had no partner-scoped reads
  // to answer "what does this partner have on the hook". A tool that demands an
  // identifier must be reachable from a tool that produces it — this is the
  // same id-producer rule the stock-location and region tools were written for.
  {
    name: "get_inventory_order",
    description:
      "Get one inventory order by id — the raw-material purchase / stock movement — with its lines, status and (best-effort) unified work-status and shipments. Read. The singular of the list_inventory_orders family: list_inventory_orders shows rows, this opens one. Call it before update_inventory_order_lines or mark_inventory_order_ready_for_delivery to see the order you are about to change.",
    method: "GET",
    path: "/admin/inventory-orders/:id",
    pathParams: ["id"],
    inputSchema: obj(
      { id: STR("Inventory order id, e.g. 'inv_order_...'.") },
      ["id"]
    ),
    nextSteps: [
      "list_inventory_orders",
      "get_inventory_order_charges",
      "list_inventory_order_activities",
    ],
  },
  {
    name: "list_inventory_orders_awaiting_count",
    description:
      "Inventory orders a supplier DISPATCHED that nobody has COUNTED yet — oldest first, with per-line dispatched / received / awaiting, the destination, the supplier, days since dispatch and whether the carrier says delivered. Read. 🔴 Since #2289 a supplier's Complete posts NO stock: these goods are not on the books until someone counts them with receive_inventory_order (our warehouse) or the receiving partner confirms. Pass destination_location_id to narrow to one warehouse.",
    method: "GET",
    path: "/admin/inventory-orders/awaiting-count",
    queryParams: ["destination_location_id"],
    inputSchema: obj(
      { destination_location_id: STR("Optional: only orders delivering to this stock location.") },
      []
    ),
    nextSteps: ["get_inventory_order", "receive_inventory_order"],
  },
  {
    name: "resolve_inventory_order_shortfall",
    description:
      "Close a SHORT delivery on an inventory order (the receiver counted less than the supplier dispatched, #2289) with what was done about it: re-sent, credited, written off. Write. Moves no stock and no money; the note is the record. Shortfall ids are on get_inventory_order (`shortfalls`). Goods that arrive later resolve their shortfall by themselves when counted with receive_inventory_order.",
    method: "POST",
    path: "/admin/inventory-orders/:id/shortfalls/:shortfallId/resolve",
    pathParams: ["id", "shortfallId"],
    write: true,
    sensitive: true,
    bodyParams: ["note"],
    inputSchema: obj(
      {
        id: STR("Inventory order id."),
        shortfallId: STR("Shortfall id, e.g. 'inv_short_...'."),
        note: STR("What was done: re-sent / credited / written off, and any reference."),
      },
      ["id", "shortfallId", "note"]
    ),
    previewPath: "/admin/inventory-orders/:id",
    nextSteps: ["get_inventory_order"],
  },
  {
    name: "get_inventory_order_charges",
    description:
      "Read the non-goods amounts on an inventory order — tax, shipping, a discount or a write-off — plus the folded totals and the payable ceiling a claim may reach. Read. A charge changes what the partner is owed (#1737): this is where 'why is the payable different from total_price?' is answered.",
    method: "GET",
    path: "/admin/inventory-orders/:id/charges",
    pathParams: ["id"],
    inputSchema: obj(
      { id: STR("Inventory order id, e.g. 'inv_order_...'.") },
      ["id"]
    ),
    nextSteps: [
      "get_inventory_order",
      "list_payable_inventory_orders",
      "add_inventory_order_charge",
      "update_inventory_order_charge",
    ],
  },
  {
    name: "add_inventory_order_charge",
    description:
      "Add ONE non-goods amount to an inventory order: tax, shipping, a discount or an adjustment (#1737). E.g. the supplier's invoice has ₹155 of shipping on top of the goods: add type 'shipping', amount 155. Sensitive: requires confirm:true. ALWAYS dry_run first. " +
      "🔑 `amount` is always POSITIVE; the type sets the direction (tax/shipping RAISE what the partner is owed, discount/adjustment LOWER it). " +
      "⚠️ It does NOT change `total_price` (the goods); it moves the payable ceiling. Check get_inventory_order_charges first so you do not add a charge that is already there. To change an existing charge use update_inventory_order_charge instead of adding an offsetting one. " +
      "🔴 Refused on a cancelled order. A discount/adjustment must carry a note, and is refused if it would drop the payable ceiling below what live payouts already claim.",
    method: "POST",
    path: "/admin/inventory-orders/:id/charges",
    pathParams: ["id"],
    previewPath: "/admin/inventory-orders/:id/charges",
    write: true,
    sensitive: true,
    bodyParams: ["type", "amount", "note"],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        type: {
          type: "string",
          enum: ["tax", "shipping", "discount", "adjustment"],
          description:
            "tax/shipping raise what the partner is owed; discount/adjustment lower it.",
        },
        amount: NUM("Amount, always positive. The type carries the direction."),
        note: STR("Why, e.g. 'Shipping on invoice JH28392'. Required for a discount/adjustment."),
      },
      ["id", "type", "amount"]
    ),
    nextSteps: ["get_inventory_order_charges", "update_inventory_order_charge"],
  },
  {
    name: "update_inventory_order_charge",
    description:
      "Correct ONE charge on an inventory order — its `amount` and/or `note` (#2315). E.g. an order's goods were cut and its 5% tax must follow: read get_inventory_order_charges for the charge id, then send the new amount. Sensitive: requires confirm:true. ALWAYS dry_run first. " +
      "⚠️ The type cannot be changed (a tax turned into a discount is a different fact). " +
      "🔴 Refused if the new payable ceiling would fall below what live payouts already claim on the order — reject or reduce the payout first. A discount/adjustment must keep a note.",
    method: "POST",
    path: "/admin/inventory-orders/:id/charges/:chargeId",
    pathParams: ["id", "chargeId"],
    previewPath: "/admin/inventory-orders/:id/charges",
    write: true,
    sensitive: true,
    bodyParams: ["amount", "note"],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        chargeId: STR("Charge id, e.g. 'invchg_...', from get_inventory_order_charges."),
        amount: NUM("New amount, always positive — the charge's type carries the direction."),
        note: STR("Why. Required to stay non-empty on a discount/adjustment."),
      },
      ["id", "chargeId"]
    ),
    nextSteps: ["get_inventory_order_charges"],
  },
  {
    name: "list_inventory_order_activities",
    description:
      "Read an inventory order's activity/timeline log, newest first — status changes, notes and events. Read. Use to answer 'what happened to this order, and when'. Supports limit (default 50, max 100) and offset.",
    method: "GET",
    path: "/admin/inventory-orders/:id/activities",
    pathParams: ["id"],
    queryParams: ["limit", "offset"],
    inputSchema: obj(
      {
        id: STR("Inventory order id, e.g. 'inv_order_...'."),
        limit: INT("Max results (default 50, max 100)."),
        offset: INT("Pagination offset."),
      },
      ["id"]
    ),
    nextSteps: ["get_inventory_order"],
  },
  {
    name: "get_order_balance",
    description:
      "Read what a customer order still owes — the payment schedule, total due, deposit and balance, whether a balance can be raised, and the buyer's link if one was minted. Read. Answers 'is this order fully paid?' and 'can we collect the balance?'. A GET never charges anybody; raising the balance is a separate, confirm-gated write.",
    method: "GET",
    path: "/admin/orders/:id/balance",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
    nextSteps: ["get_order"],
  },
  {
    name: "request_order_balance",
    description:
      "Raise the outstanding balance on a deposit order and mint the buyer's pay link: a PayU link for an INR deal, otherwise the Stripe balance page. Sensitive: requires confirm:true. " +
      "Read get_order_balance first: the amount must agree with the order's outstanding total, and the deposit must be paid. Idempotent: a balance already raised returns the SAME link rather than a second one. " +
      "On a deal whose balance is released by the sample (balance_trigger sample_approved), use approve_order_sample instead, so the approval is on the record.",
    method: "POST",
    path: "/admin/orders/:id/balance",
    pathParams: ["id"],
    previewPath: "/admin/orders/:id/balance",
    write: true,
    sensitive: true,
    // The route itself refuses without confirm:true, so the rail's confirm is
    // forwarded rather than consumed.
    bodyParams: ["confirm"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        confirm: {
          type: "boolean",
          description: "Must be true: this asks a real buyer for money. Forwarded to the route, which refuses without it.",
        },
      },
      ["id"]
    ),
    sideEffects:
      "Creates a payment collection for the balance on the order, marks the schedule's balance due and mints a live pay link the buyer can pay.",
    nextSteps: ["get_order_balance"],
  },
  {
    name: "cancel_order_remaining",
    description:
      "The buyer keeps what was already made and the REST of a deposit order is cancelled: stop the remaining balance so nothing asks them for it again (the payment schedule's balance becomes 'waived'). Sensitive: requires confirm:true. " +
      "🔑 Run with preview:true FIRST: it shows the balance that would be stopped, what stays paid, and warnings, and writes nothing. " +
      "Usually follows a buyer pressing 'Cancel the rest' on their approval page (list_order_approvals shows status cancel_requested). " +
      "Does NOT change the order's total: if the order still shows money outstanding, edit the order to remove the cancelled pieces (create_order_edit). " +
      "Refuses when the balance is paid (that is a refund), already raised with a live pay link, already stopped, or the deposit is unpaid (cancel the order instead).",
    method: "POST",
    path: "/admin/orders/:id/cancel-remaining",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    // The route refuses a real run without confirm:true, so the rail's confirm
    // is forwarded rather than consumed.
    bodyParams: ["reason", "preview", "confirm"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        reason: STR("Why the rest is cancelled — ideally the buyer's own words. Required."),
        preview: {
          type: "boolean",
          description: "Show what would be stopped without writing. Do this first.",
        },
        confirm: {
          type: "boolean",
          description: "Must be true to stop the balance: it gives up money the order was priced at. Forwarded to the route.",
        },
      },
      ["id", "reason"]
    ),
    sideEffects:
      "Marks the order's payment schedule balance 'waived' and records who, when and why on it. Sends nothing.",
    nextSteps: ["get_order_balance", "create_order_edit"],
  },
  {
    name: "send_order_invoice",
    description:
      "Email the buyer an itemised invoice for an order: every line at the price on the order (a zero-priced replacement shows as 'No charge'), shipping, total, what is paid, and the balance with its pay link. Sensitive: requires confirm:true. " +
      "🔑 Run with preview:true FIRST: it returns the invoice and any payment-schedule change and writes nothing. " +
      "When an order edit moved the total after the deposit, the deposit schedule's balance is moved to the order's pending difference before the link is raised, so the link charges the edited amount; an already-raised balance keeps the SAME link. Refuses (and sends nothing) when what the order shows as paid is not the deposit. " +
      "The order's GST tax invoice PDF (issue_order_tax_invoice) is attached when one is issued and still matches the order; the result's tax_invoice says whether it was, or why not.",
    method: "POST",
    path: "/admin/orders/:id/invoice",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    // The route refuses a send without confirm:true, so the rail's confirm is
    // forwarded rather than consumed.
    bodyParams: ["preview", "confirm"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        preview: {
          type: "boolean",
          description: "Return the invoice and the schedule change without writing or sending. Do this first.",
        },
        confirm: {
          type: "boolean",
          description: "Must be true to send: it emails the buyer and can rebill the balance. Forwarded to the route.",
        },
      },
      ["id"]
    ),
    sideEffects:
      "May move the payment schedule's total and balance to the edited order, raises or updates the balance payment collection, and emails the buyer the invoice with a live pay link.",
    nextSteps: ["get_order_balance", "get_order"],
  },
  {
    name: "send_order_payment_link",
    description:
      "Email the buyer the link to pay what an order still owes, through the 'order-payment-link' template. For a STAFF-BUILT order with nothing (or not enough) paid: a converted draft order, an in-person sale. Sensitive: requires confirm:true. " +
      "🔑 Run with preview:true FIRST: it returns the recipient, the amount due and the link (if one exists) and writes nothing. " +
      "Reuses an open payment collection for exactly the outstanding amount (the same one the admin's 'Copy payment link' uses), else creates one, so a resend keeps the SAME link. On a pickup order the email says it is handed over in person. Refuses an order with a deposit schedule (use send_order_invoice) or with nothing owed.",
    method: "POST",
    path: "/admin/orders/:id/payment-link",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    // The route refuses a send without confirm:true, so the rail's confirm is
    // forwarded rather than consumed.
    bodyParams: ["preview", "confirm"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        preview: {
          type: "boolean",
          description: "Return recipient, amount and link without creating anything or sending. Do this first.",
        },
        confirm: {
          type: "boolean",
          description: "Must be true to send: it emails the buyer a live pay link. Forwarded to the route.",
        },
      },
      ["id"]
    ),
    sideEffects:
      "May create a payment collection for the outstanding amount, and emails the buyer a live pay link.",
    nextSteps: ["get_order"],
  },
  {
    name: "send_order_refund_email",
    description:
      "Email the buyer that they were refunded, through the 'order-refunded' template: the refund amount, an optional note from you explaining why, what they have paid so far, and any balance still owed with when it will be asked for (from the payment schedule). Sensitive: requires confirm:true. " +
      "🔑 Run with preview:true FIRST: it returns the recipient and the rendered subject and HTML, and sends nothing. " +
      "amount defaults to the order's latest refund. Refunds made with the admin Refund button already email the buyer automatically (generic, no note) once per refund; use this to send the note, or for a refund made before that existed. A cancel's refunds are covered by the cancellation email.",
    method: "POST",
    path: "/admin/orders/:id/refund-email",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    // The route refuses a send without confirm:true, so the rail's confirm is
    // forwarded rather than consumed. `dry_run` is the dispatcher's own flag
    // and never reaches the route; `preview` is the passthrough twin.
    bodyParams: ["amount", "note", "preview", "confirm"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        amount: {
          type: "number",
          description: "Refunded amount in major units (e.g. 90 for A$90). Omit to use the order's latest refund.",
        },
        note: STR(
          "Your explanation, shown to the buyer, e.g. 'Your order had a 50% deposit, but you were charged in full. We've refunded the difference.'"
        ),
        preview: {
          type: "boolean",
          description: "Return the recipient and the rendered email without sending. Do this first.",
        },
        confirm: {
          type: "boolean",
          description: "Must be true to send: the email cannot be recalled. Forwarded to the route.",
        },
      },
      ["id"]
    ),
    sideEffects:
      "Emails the buyer. Stamps the refund id on order.metadata.refund_emails_sent so the automatic email does not send it again. Moves no money.",
    nextSteps: ["get_order_balance", "get_order"],
  },
  {
    name: "apply_order_credit",
    description:
      "Take money the buyer paid OUTSIDE the system (bank transfer, cash) off what they still owe on an order: books a credit line on the order, lowers the payment schedule's unpaid balance by the same amount so a later balance request asks for the right figure, and emails the buyer ('order-credit-applied' template) unless notify_customer:false. Sensitive: requires confirm:true. " +
      "🔑 Run with preview:true FIRST: it changes nothing and returns what is owed now, the credit, what will be owed after, the schedule change, the recipient and the rendered email. " +
      "Refused when the credit is more than the order still owes (never makes an order overpaid), more than the schedule's unpaid balance, or when the balance link is already out (handle that link first). Not a refund: no money moves.",
    method: "POST",
    path: "/admin/orders/:id/apply-credit",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    // The route refuses an apply without confirm:true, so confirm is forwarded.
    // `preview` is the passthrough twin of the dispatcher's own dry_run.
    bodyParams: ["amount", "reason", "notify_customer", "note", "preview", "confirm"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        amount: {
          type: "number",
          description: "The credit in major units of the order's currency (30 for A$30). Must be more than 0 and no more than what is still owed.",
        },
        reason: STR(
          "Short reason, shown to the buyer, e.g. 'Paid A$30 directly by bank transfer'."
        ),
        notify_customer: {
          type: "boolean",
          description: "Email the buyer about the credit. Defaults to true.",
        },
        note: STR("Optional longer note shown to the buyer in the email."),
        preview: {
          type: "boolean",
          description: "Change nothing; return amounts before/after, the schedule change and the rendered email. Do this first.",
        },
        confirm: {
          type: "boolean",
          description: "Must be true to apply: it changes what the buyer owes and emails them. Forwarded to the route.",
        },
      },
      ["id", "amount", "reason"]
    ),
    sideEffects:
      "Adds a credit line that lowers the order total and what the buyer owes; lowers the payment schedule's balance_amount and total_due by the credit; emails the buyer (unless notify_customer:false) and stamps order.metadata.credit_emails_sent; records the reason on order.metadata.credits_applied. Moves no money.",
    nextSteps: ["get_order_balance", "get_order"],
  },
  {
    name: "give_store_credit",
    description:
      "Give a customer store credit by email address, to spend at checkout. Two kinds: scope 'network' = JYT pays for it; it works on JYT's own stores and on every partner store that has not switched JYT credit off; the partner is still paid in full and JYT's fee is on the full order. scope 'partner' + partner_id = that partner pays for it (it comes off what they earn on the order); it works ONLY in that partner's store. Credit is in INR and works only on an INR order. The customer spends it by signing in with a code sent to that email address (a password sign-in does not show it); a partner's own credit is capped per order at what that partner earns on it. Not usable on deposit orders. Emails the customer ('store-credit-given' template) unless notify_customer:false. Sensitive: requires confirm:true. " +
      "🔑 Run with preview:true FIRST: it writes nothing and returns who gets it, where it works, who pays, and the exact email. A customer record is created when the address has none; no login is created. Not a refund and not money owed to a partner (that is apply_partner_credit).",
    method: "POST",
    path: "/admin/store-credits",
    write: true,
    sensitive: true,
    // The route refuses a give without confirm:true, so confirm is forwarded.
    // `preview` is the passthrough twin of the dispatcher's own dry_run.
    bodyParams: [
      "email",
      "amount",
      "scope",
      "partner_id",
      "currency_code",
      "note",
      "expires_at",
      "notify_customer",
      "preview",
      "confirm",
      "idempotency_key",
    ],
    inputSchema: obj(
      {
        email: STR("The customer's email address."),
        amount: { type: "number", description: "The credit in major units (500 for ₹500). Must be more than 0." },
        scope: {
          type: "string",
          enum: ["network", "partner"],
          description: "'network' = JYT pays, works across JYT and accepting partner stores. 'partner' = that partner pays, their store only.",
        },
        partner_id: STR("The partner whose store the credit is for. REQUIRED for scope 'partner', refused for 'network'."),
        currency_code: STR("Only 'inr' for now (the default)."),
        note: STR("Optional note shown to the customer in the email."),
        expires_at: STR("Optional ISO date-time after which the credit stops working. Omit for no expiry."),
        notify_customer: BOOL("Email the customer. Defaults to true."),
        preview: BOOL("Write nothing; return what would be given and the rendered email. Do this first."),
        confirm: BOOL("Must be true to give the credit. Forwarded to the route."),
        idempotency_key: STR("Optional retry key (any unique string of 8+ characters). Giving again with the same key returns the first credit (replayed:true) instead of giving twice. Use it when a give may be retried."),
      },
      ["email", "amount", "scope"]
    ),
    sideEffects:
      "Creates the customer record if the address has none (no login). Opens a store credit the customer can spend at checkout and emails them (unless notify_customer:false). Moves no money now: a network credit costs JYT when spent, a partner credit lowers that partner's payout when spent.",
    nextSteps: ["list_store_credits", "void_store_credit"],
  },
  {
    name: "list_store_credits",
    description:
      "Store credit given to customers, newest first. Each row: who it is for, `amount` given, `remaining` (read from the ledger), `status` (active | spent | expired | voided), `scope` (network | partner), `partner_id` for a partner credit, `funded_by` (jyt | partner), expiry and whether the customer was emailed. Filter by customer_email, customer_id, partner_id or scope.",
    method: "GET",
    path: "/admin/store-credits",
    queryParams: ["customer_email", "customer_id", "partner_id", "scope", "limit", "offset"],
    inputSchema: obj({
      customer_email: STR("Only this customer's credit (exact address)."),
      customer_id: STR("Only this customer's credit, by customer id."),
      partner_id: STR("Only credit for this partner's store."),
      scope: { type: "string", enum: ["network", "partner"], description: "Only this kind of credit." },
      limit: { type: "integer", description: "Max results (default 50, max 200)." },
      offset: { type: "integer", description: "Pagination offset." },
    }),
    nextSteps: ["give_store_credit", "void_store_credit"],
  },
  {
    name: "void_store_credit",
    description:
      "Cancel what is LEFT of a store credit. What the customer already spent stays spent. The customer is not emailed. Sensitive: requires confirm:true. 🔑 Run with preview:true first: it changes nothing and returns `cancelled_amount`, what would be taken away. A credit already voided is returned unchanged.",
    method: "POST",
    path: "/admin/store-credits/:id/void",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["reason", "preview", "confirm"],
    inputSchema: obj(
      {
        id: STR("The store credit id (scgrant_...), from list_store_credits."),
        reason: STR("Why it is being cancelled. Kept on the credit."),
        preview: BOOL("Change nothing; return what would be cancelled."),
        confirm: BOOL("Must be true to cancel. Forwarded to the route."),
      },
      ["id"]
    ),
    sideEffects:
      "Debits the credit's remaining balance to zero and stamps it voided. Cannot be undone; give a new credit instead. Credit sitting on an open cart is refused when that cart is placed.",
    nextSteps: ["list_store_credits"],
  },
  {
    name: "get_order_jyt_seller",
    description:
      "For an order placed on a PARTNER's store: did staff mark JYT as its seller, and what still stops a JYT tax invoice (`blockers`: the partner has a GST number, JYT did not collect all the money, not fully paid). The partner is the seller unless staff said otherwise. There is no tool to set the mark: a person does it on the order page in the admin. Read.",
    method: "GET",
    path: "/admin/orders/:id/jyt-seller",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
    nextSteps: ["issue_order_tax_invoice"],
  },
  {
    name: "issue_order_tax_invoice",
    description:
      "Issue the GST tax invoice for an order: a numbered (JYT/2026-27/0001), frozen PDF bill with HSN, CGST+SGST or IGST and paid/balance. Orders on our own store; an order on a partner's store only when staff marked JYT as its seller (get_order_jyt_seller). Asking again for an unchanged order returns the SAME invoice; a changed order needs reissue:true, which cancels the old one. Sends nothing to the customer. Sensitive: requires confirm:true. " +
      "🔑 Run with preview:true FIRST: it returns the invoice as it would print and spends no number.",
    method: "POST",
    path: "/admin/orders/:id/tax-invoices",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["preview", "reissue", "buyer_gstin"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        preview: {
          type: "boolean",
          description: "Return the invoice as it would print, without issuing or spending a number.",
        },
        reissue: {
          type: "boolean",
          description: "The order changed since its invoice: cancel that invoice and issue a new number.",
        },
        buyer_gstin: STR("The buyer's 15-character GSTIN, for a business purchase. Printed on the invoice."),
      },
      ["id"]
    ),
    sideEffects:
      "Assigns the next invoice number of the financial year and stores the frozen invoice. With reissue, marks the previous invoice cancelled (kept, never deleted). No email.",
    nextSteps: ["list_order_tax_invoices", "send_order_invoice"],
  },
  {
    name: "send_tax_invoice",
    description:
      "Email the buyer one issued GST tax invoice through the 'order-tax-invoice' email template, with its PDF attached. Refuses a cancelled invoice or one that no longer matches the order (reissue first). Sensitive: requires confirm:true. " +
      "🔑 Run with preview:true FIRST: it returns the recipient, the template values and the attachment name, and sends nothing.",
    method: "POST",
    path: "/admin/tax-invoices/:id/send",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["preview", "confirm"],
    inputSchema: obj(
      {
        id: STR("Tax invoice id, e.g. 'tinv_...'. Get it from list_order_tax_invoices."),
        preview: {
          type: "boolean",
          description: "Return the recipient, values and attachment without sending. Do this first.",
        },
        confirm: {
          type: "boolean",
          description: "Must be true to send: the email cannot be recalled. Forwarded to the route.",
        },
      },
      ["id"]
    ),
    sideEffects: "Emails the buyer the tax invoice with the PDF attached.",
    nextSteps: ["list_order_tax_invoices"],
  },
  {
    name: "list_order_tax_invoices",
    description:
      "List an order's GST tax invoices, newest first, cancelled ones included. The PDF of each is at GET /admin/tax-invoices/:id/pdf.",
    method: "GET",
    path: "/admin/orders/:id/tax-invoices",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
  },
  {
    name: "approve_order_sample",
    description:
      "Record the buyer's verdict on the first SAMPLE of a made-to-order deal. On a deal minted with balance_trigger 'sample_approved', decision 'approved' raises the balance and returns the buyer's pay link; 'rejected' is recorded and asks for nothing. Sensitive: requires confirm:true. " +
      "`production_run_id` must be a run_type 'sample' run created with this order's id (create_production_run with run_type 'sample' and order_id). Refused on a deal released on dispatch or by hand. " +
      "Pass `notes` with what the buyer said, especially on a rejection.",
    method: "POST",
    path: "/admin/orders/:id/sample-approval",
    pathParams: ["id"],
    previewPath: "/admin/orders/:id/balance",
    write: true,
    sensitive: true,
    bodyParams: ["production_run_id", "decision", "notes", "confirm"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        production_run_id: STR("The SAMPLE production run the buyer judged."),
        decision: {
          type: "string",
          enum: ["approved", "rejected"],
          description: "The buyer's verdict on the sample.",
        },
        notes: STR("What the buyer said about the sample."),
        confirm: {
          type: "boolean",
          description: "Must be true: this asks a real buyer for money. Forwarded to the route, which refuses without it.",
        },
      },
      ["id", "production_run_id", "decision"]
    ),
    sideEffects:
      "Appends the decision to the order's payment schedule. An approval raises the balance and mints a live pay link for the buyer.",
    nextSteps: ["get_order_balance", "send_production_run_to_production"],
  },
  {
    name: "request_order_approval",
    description: [
      "Ask the customer to approve or reject the FINISHED GOODS of their order (#2463). Emails them a no-login link (valid 14 days) showing the photos, with Approve / Reject; a reason is required to reject. Sensitive: requires confirm:true.",
      "",
      "🔑 ONE PIECE vs WHOLE ORDER: pass `production_run_id` (or `order_line_item_id`) to ask about ONE piece — its photos, its line only. Prefer this when other pieces of the order are not finished. Without either, the request is for the whole order.",
      "",
      "🛑 Refused (409) when what you ask about is not finished: a piece whose line has a run still open (e.g. 1 of 3 shirts done) or no finished run; a whole order with any made-to-order line unfinished. `allow_unfinished: true` overrides — only on the admin's word.",
      "",
      "Photos default to the image media attached to the runs (the piece's runs, or all the order's runs); for a piece with none, the design's photos. Pass `photo_urls` to choose others. Refused when there are no photos at all.",
      "",
      "A new request SUPERSEDES any still-open one for the same piece (a whole-order request: every open one) — its link stops working. On the customer's answer we get an admin feed alert (and an email to b2borders@jaalyantra.com). A rejection sends nothing to the partner. 💰 An approval on an order with a PAID deposit raises the balance and emails the customer the pay link — for a piece, only once EVERY line of the order is approved.",
      "",
      "Returns `approval_url` too, so it can be shared by hand if the email did not send (`emailed: false`).",
    ].join("\n"),
    method: "POST",
    path: "/admin/orders/:id/approval-requests",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["production_run_id", "order_line_item_id", "allow_unfinished", "photo_urls", "note"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        production_run_id: STR(
          "Ask about ONE piece: this run's order line. The run must be for this order. Omit (and omit order_line_item_id) for the whole order."
        ),
        order_line_item_id: STR(
          "Ask about ONE piece: this order line ('ordli_...'). Ignored when production_run_id is given."
        ),
        allow_unfinished: {
          type: "boolean",
          description:
            "Send although work is not finished. REFUSED by default (409) when the piece's line has a run still open or none finished, or — for a whole-order request — when any made-to-order line is unfinished. Only set it when the admin says so: an approval of unfinished work can raise the balance for pieces nobody has seen.",
        },
        photo_urls: {
          type: "array",
          items: { type: "string" },
          description: "Photo URLs to show. Omit to use the photos attached to the runs (then, for a piece, its design).",
        },
        note: STR("Optional note shown to the customer above the photos."),
      },
      ["id"]
    ),
    sideEffects:
      "Creates an approval request, supersedes any open one for the same piece (or the order), and EMAILS the customer the approval link.",
    nextSteps: ["list_order_approvals"],
  },
  {
    name: "list_order_approvals",
    description:
      "List an order's finished-goods approval requests (#2463), newest first: status (pending / approved / rejected / superseded), the photos sent, who it went to, the customer's reason, and the balance link an approval raised. A row with `order_line_item_id` / `item_title` is for ONE piece; `metadata.decided_via: \"fulfillment\"` means it was recorded approved when that piece shipped (the customer was not asked). Read.",
    method: "GET",
    path: "/admin/orders/:id/approval-requests",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
    nextSteps: ["request_order_approval", "get_order_balance"],
  },
  {
    name: "list_delivery_claims",
    description:
      "List a buyer's problem reports on an order (#2732): damage in transit or a piece not matching the approved photos, filed with photos within 7 days of delivery. Returns each claim (kind, description, photos, status open / accepted / declined, our note), whether the 7-day window is still open, and the buyer's 'made to order, no change of mind' tick if they gave one. Read.",
    method: "GET",
    path: "/admin/orders/:id/delivery-claims",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
    nextSteps: ["resolve_delivery_claim"],
  },
  {
    name: "resolve_delivery_claim",
    description: [
      "Accept or decline a buyer's problem report (#2732). Declining needs a note saying why. A claim is answered once.",
      "",
      "🔑 This RECORDS the decision only — it moves NO money and sends nothing. A replacement, credit or refund is a separate, manual step (refunds stay manual, founder 2026-12-04). Requires confirm:true.",
    ].join("\n"),
    method: "POST",
    path: "/admin/delivery-claims/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["status", "note"],
    inputSchema: obj(
      {
        id: STR("Claim id, e.g. 'dclaim_...' (from list_delivery_claims)."),
        status: STR("'accepted' | 'declined'."),
        note: STR("Our note. Required when declining."),
      },
      ["id", "status"]
    ),
    sideEffects: "Sets the claim's status, note, time and who resolved it. No money, no email.",
    nextSteps: ["list_delivery_claims"],
  },
  {
    name: "get_order_source",
    description:
      "Where an order came from (#2732): our store or a partner's store (partner_id), and how the buyer arrived — a staff-recorded reference, a referral link (ref), a campaign (utm / ad click), a referring site, or direct — plus the landing page. `jyt_brought` is true for every retail order (founder 2026-12-08: anything bought through JYT). `recorded:false` = an order placed before this was recorded; the answer is what it would be. Read.",
    method: "GET",
    path: "/admin/orders/:id/source",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Order id, e.g. 'order_...'.") }, ["id"]),
    nextSteps: ["set_order_reference"],
  },
  {
    name: "set_order_reference",
    description:
      "Record who referred the buyer of an order — a person or business we know (#2732). Sets order source `via: reference`. Replaces an earlier reference. Records only: changes no fee and sends nothing. Requires confirm:true.",
    method: "POST",
    path: "/admin/orders/:id/source",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["name", "note"],
    inputSchema: obj(
      {
        id: STR("Order id, e.g. 'order_...'."),
        name: STR("Who referred the buyer, e.g. 'Lars (Melbourne)'."),
        note: STR("Optional context."),
      },
      ["id", "name"]
    ),
    sideEffects: "Writes order.metadata.acquisition.reference.",
    nextSteps: ["get_order_source"],
  },
  {
    name: "create_design_preview_link",
    description: [
      "Mint a READ-ONLY, no-login link to the moodboards of a bundle (pass `order_id`, a collated design work order) or of one design (`design_id`) — #2500. For sending a production unit the boards to look at.",
      "",
      "Sends NOTHING: returns `url` for the admin to check and forward. Requires confirm:true. Not a designer invite — the page has no accept/sign-up, creates no partner, and keeps working for any number of viewers until it expires (`expires_in_days`, omit for none) or is revoked.",
      "",
      "Each design shows its CORE board (ours), read at view time, so later edits show. The raw token is returned once; a lost link is replaced by minting another.",
    ].join("\n"),
    method: "POST",
    path: "/admin/design-preview-links",
    write: true,
    sensitive: true,
    bodyParams: ["order_id", "design_id", "expires_in_days", "partner_id", "label", "metadata"],
    inputSchema: obj({
      order_id: STR("A bundle: every design on this design work order, e.g. 'order_...'. Pass this OR design_id."),
      design_id: STR("One design. Pass this OR order_id."),
      expires_in_days: { type: "integer", description: "Days until the link stops working (1-365). Omit for a link that lasts until revoked." },
      partner_id: STR("Who it is for (recorded only). Defaults to the work order's partner."),
      label: STR("Page heading. Defaults to 'Bundle #<n>'."),
      metadata: { type: "object", description: "Free-form notes." },
    }),
    sideEffects: "Creates a preview link row. Sends no message.",
    nextSteps: ["list_design_preview_links", "revoke_design_preview_link"],
  },
  {
    name: "list_design_preview_links",
    description:
      "List the read-only moodboard preview links minted for a bundle (`order_id`) or a design (`design_id`), newest first — scope, label, who it was for, expiry, whether revoked, and `usable`. The URL itself is not stored and cannot be listed. Read.",
    method: "GET",
    path: "/admin/design-preview-links",
    queryParams: ["order_id", "design_id"],
    inputSchema: obj({
      order_id: STR("Work order id."),
      design_id: STR("Design id."),
    }),
    nextSteps: ["create_design_preview_link", "revoke_design_preview_link"],
  },
  {
    name: "revoke_design_preview_link",
    description:
      "Revoke a moodboard preview link: its page stops showing the designs at once. Cannot be undone — mint a new link instead. Requires confirm:true.",
    method: "DELETE",
    path: "/admin/design-preview-links/:id",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Preview link id (from list_design_preview_links).") }, ["id"]),
    sideEffects: "Sets revoked_at; anyone holding the link loses access.",
    nextSteps: ["create_design_preview_link"],
  },
  {
    name: "list_media_folders",
    description:
      "Find media folders (the albums photos are kept in): id, name, slug, path, and with `with_counts: true` how many files each holds (`file_count`). `q` matches the folder name. Use it to get the folder ids that move_media_to_folder, create_album_review_link and list_album_review_links need. Read.",
    method: "GET",
    path: "/admin/medias/folders",
    queryParams: ["q", "limit", "offset", "with_counts"],
    inputSchema: obj({
      q: STR("Text in the folder name, e.g. 'handloom'."),
      limit: { type: "integer", description: "Folders per page (1-1000). Pass 100 or fewer when with_counts is on." },
      offset: { type: "integer", description: "Folders to skip." },
      with_counts: BOOL("Add file_count per folder. Only done for pages of 100 folders or fewer."),
    }),
    nextSteps: ["move_media_to_folder", "create_album_review_link", "list_album_review_links"],
  },
  {
    name: "move_media_to_folder",
    description: [
      "Move media files (photos) from the folder they are in INTO another folder. Requires confirm:true. Only which folder they sit in changes: the stored file and its URL stay the same, and photo analyses stay attached.",
      "",
      "🔴 It changes which album the photos show in, INCLUDING any live partner review link on either folder: review links read their folder live, so the photos disappear from a link on the old folder and appear on a link on the new one at once. Answers a partner already saved for a moved photo stay stored but stop showing on the old link (`review_answers_on_moved` counts them; check it in the preview).",
      "",
      "All or nothing: an id that does not exist, a file already in the target folder, or (with `from_folder_id`) a file that is not in that folder refuses the whole move. Pass `from_folder_id` whenever you know where the photos are, so the wrong photos cannot move. `preview: true` returns what WOULD move and writes nothing; preview first.",
      "",
      "Returns { preview, moved, folder: { id, name, files }, from: [{ folder_id, name, count }], review_answers_on_moved }. Sends nothing to anyone. To undo, move the same ids back.",
    ].join("\n"),
    method: "POST",
    path: "/admin/medias/folders/:folderId/move-in",
    pathParams: ["folderId"],
    write: true,
    sensitive: true,
    bodyParams: ["media_ids", "from_folder_id", "preview"],
    inputSchema: obj(
      {
        folderId: STR("The folder to move the files INTO (from list_media_folders)."),
        media_ids: { type: "array", items: { type: "string" }, description: "Media file ids to move (1-500)." },
        from_folder_id: STR("The folder the files are in now. When given, an id that is not in it refuses the whole move."),
        preview: BOOL("True: return what would move and write nothing. Default false."),
      },
      ["folderId", "media_ids"]
    ),
    sideEffects:
      "Changes the folder of the named media files. Photos leave any review link on the old folder and show on any review link on the new one. Sends nothing.",
    nextSteps: ["list_media_folders", "create_album_review_link"],
  },
  {
    name: "create_album_review_link",
    description: [
      "Ask a partner about the photos in a media folder (#2909): makes a one-tap, no-login link (`url`) where the partner swipes through the photos, puts photos of the same thing together, and fills in the details himself. Requires confirm:true.",
      "",
      "`kind` picks the questions. `piece` (default): mill-spun or hand-spun, and wholesale and retail ₹ ranges PER PIECE (shawls, garments). `fabric`: what it is made of, width (cm or inch), how many metres he has, his ₹ price for ONE METRE, the smallest length he sells, and a note (fabric lengths).",
      "",
      "By default it SENDS NOTHING: it returns `url` for the admin to check and pass on. The link is shown once and never stored; a lost link is replaced by making another.",
      "🔴 `send_whatsapp: true` sends the partner ONE WhatsApp message with the link. 🔴 `notify_app: true` puts ONE notification in the partner's app (bell) and pushes it to their phone. Neither can be recalled, so set them only when the admin asked for the partner to be told. Both are best-effort and the link is made either way: read `whatsapp` ({sent, reason}) and `app_notified` in the result and say what actually went out. `app_notified: true` means the notification was written, not that a phone showed it (a partner with no registered device sees only the bell).",
      "",
      "Fabric albums and the phone apps: the apps on phones today only have the piece form, so a fabric album is answered on the web page (the link, or the bell entry in the partner web app). For fabric, prefer `send_whatsapp`.",
      "",
      "The folder must hold at least one photo. Photos added to the folder later show up on the same link.",
    ].join("\n"),
    method: "POST",
    path: "/admin/medias/folders/:folderId/review-links",
    pathParams: ["folderId"],
    write: true,
    sensitive: true,
    bodyParams: ["partner_id", "kind", "label", "expires_in_days", "send_whatsapp", "notify_app"],
    inputSchema: obj(
      {
        folderId: STR("Media folder id holding the photos."),
        partner_id: STR("The partner who answers (from list_partners)."),
        kind: {
          type: "string",
          enum: ["piece", "fabric"],
          description: "What the photos show. 'piece' (default): spinning + per-piece ₹ ranges. 'fabric': fibre, width, metres available, ₹ per metre.",
        },
        label: STR("Heading on the partner's page. Defaults to the folder name."),
        expires_in_days: { type: "integer", description: "Days the link works (1-365). Default 30." },
        send_whatsapp: BOOL("Default false. True sends the partner ONE WhatsApp message with the link. It cannot be recalled."),
        notify_app: BOOL("Default false. True puts ONE notification in the partner's app (bell + phone push). It cannot be recalled."),
      },
      ["folderId", "partner_id"]
    ),
    sideEffects:
      "Creates a review link row. With send_whatsapp:true sends one WhatsApp message to the partner; with notify_app:true creates one in-app notification and a phone push. Neither can be recalled.",
    nextSteps: ["list_album_review_links", "draft_products_from_album_review"],
  },
  {
    name: "list_album_review_links",
    description: [
      "Read what a partner said about a media folder's photos (#2909): every review link sent for that folder with the partner, its `kind`, whether it is still open, how many pieces were answered, and per piece (`cards[]`) the photos and the answer. Read.",
      "",
      "A `piece` link's answers: spinning (hand_spun / mill_spun / not_sure) and the partner's wholesale and retail ₹ ranges per piece plus their note. A `fabric` link's answers: `fibre`, `width` + `width_unit` (cm / inch), `metres_available`, `price_per_metre` (₹ for one metre), `min_length_m` (smallest length sold) and the note. A field the partner left empty is null, never 0.",
      "",
      "A card with `prefilled: true` was filled in by STAFF (club_album_review_photos) and the partner has not saved it: its `answer` is our guess, not his word, `answered` is false and it is counted in `prefilled_cards`, never in `answered_cards`.",
      "",
      "The link URL itself is never stored and cannot be listed. Use it to summarise answers or before draft_products_from_album_review.",
    ].join("\n"),
    method: "GET",
    path: "/admin/medias/folders/:folderId/review-links",
    pathParams: ["folderId"],
    inputSchema: obj({ folderId: STR("Media folder id, e.g. '01FAKE9006…'.") }, ["folderId"]),
    nextSteps: ["draft_products_from_album_review", "club_album_review_photos", "create_album_review_link"],
  },
  {
    name: "draft_products_from_album_review",
    description: [
      "Turn a partner's album answers into DRAFT products (#2909): one per answered piece, its photos as the images, the spinning and the partner's ₹ ranges and note in the description and `metadata.album_review`. Drafts sit on NO sales channel, so no buyer sees them until an admin edits and publishes.",
      "",
      "`preview` defaults to TRUE and writes nothing: it returns the plan (titles, photo counts, price). Call with preview:false and confirm:true to create. A piece already drafted is skipped, so a second run makes no duplicates. Unanswered pieces are skipped, and so is a piece staff prefilled that the partner has not saved yet.",
      "",
      "Photo analysis: when the folder's photos were run through the textile analysis (admin folder → Extract Features of All Media; resumable), each piece's best analysis gives the title and opening description, and the partner's facts follow. The preview's `with_analysis` says how many. Without it titles are '<album> · Piece N'.",
      "",
      "Price: none by default. `price_from` copies one of the partner's figures as an INR price (retail_min, retail_max, wholesale_min, wholesale_max on a piece link; price_per_metre on a fabric link). It is the partner's number, not our selling price; say which you used. A figure the link never asked for (e.g. retail_max on a fabric link) is refused.",
      "",
      "Fabric links: one draft per fabric, titled '<album> · Fabric N', with what it is made of, width, metres available, the partner's ₹ price per metre and smallest length in the description and, typed, in `metadata.album_review.fabric`. Its one variant is 'Per metre', so a `price_per_metre` price is the price of ONE METRE. Stock is not set: metres available is recorded, not posted as inventory.",
      "",
      "`to_partner_store: true` puts the drafts in the link partner's OWN store sales channel and records them as that partner's products, so they show in his store's product list as drafts (still invisible to buyers until published). Default false = no sales channel, as before. The partner is NOT told: no message, no notification. Refused when the partner has no store with a sales channel, is inactive, or has several stores on different channels. The preview's `store` shows where they would go.",
    ].join("\n"),
    method: "POST",
    path: "/admin/medias/folders/:folderId/review-links/:linkId/draft-products",
    pathParams: ["folderId", "linkId"],
    write: true,
    sensitive: true,
    bodyParams: ["preview", "price_from", "title_prefix", "card_keys", "use_analysis", "to_partner_store"],
    inputSchema: obj(
      {
        folderId: STR("Media folder id."),
        linkId: STR("Review link id 'arev_…' (from list_album_review_links)."),
        preview: BOOL("Default true: return the plan and create nothing."),
        price_from: {
          type: "string",
          enum: ["none", "retail_min", "retail_max", "wholesale_min", "wholesale_max", "price_per_metre"],
          description: "Which partner figure becomes the INR price. Default none. price_per_metre is for fabric links only; the other four for piece links only.",
        },
        to_partner_store: BOOL("Default false: drafts on no sales channel. True: drafts go into the link partner's own store sales channel and are recorded as theirs. Sends the partner nothing."),
        title_prefix: STR("Title start; each draft is '<prefix> · Piece N'. Defaults to the link's heading."),
        card_keys: { type: "array", items: { type: "string" }, description: "Only these pieces (card `key`s). Default: every answered piece." },
        use_analysis: BOOL("Default true: a piece's textile photo analysis (folder 'Extract features') gives the title and opening description. Pieces without one get '<prefix> · Piece N'."),
      },
      ["folderId", "linkId"]
    ),
    sideEffects: "Creates draft products (no sales channel, or the partner's own store channel with to_partner_store) and marks the pieces' answers with the product id. Sends nothing.",
    nextSteps: ["list_album_review_links", "update_product"],
  },
  {
    name: "club_album_review_photos",
    description: [
      "Put photos of the same fabric / piece together on a partner's album review link BEFORE he answers (#2909), so he sees ONE card for them and answers once instead of once per photo. It can also PREFILL the answer (e.g. from a price written on the photo) for him to check. Use it when an album has many photos of the same thing.",
      "",
      "`groups` is a list of `{ media_ids, answer? }`. `media_ids`: 2 to 50 media file ids from that album (photo ids are in list_album_review_links → `cards[].photos[].id`); ONE id is allowed when the group carries an `answer` (prefill without clubbing). The photos of a group need not be next to each other in the album; the card sits where its first photo is. A photo may be in one group only.",
      "",
      "`answer` (optional) is what the partner would type, for the link's `kind`. Fabric link: `fibre`, `width` + `width_unit` (cm / inch), `metres_available`, `price_per_metre` (₹ for ONE metre), `min_length_m`, `note`. Piece link: `spinning` (hand_spun / mill_spun / not_sure), `wholesale_min`, `wholesale_max`, `retail_min`, `retail_max` (₹ per piece), `note`. Same limits as the partner's own form; a field of the other kind is refused. Leave out what you do not know: empty stays empty, never 0.",
      "",
      "A PREFILLED card is NOT answered. The partner sees the values with 'We filled this in from your photos. Check it and save.' and it stays to do until he saves it; only then does it count in `answered_cards` and can draft_products_from_album_review use it. Never report a prefill as the partner's answer.",
      "",
      "ONLY PHOTOS THE PARTNER HAS NOT ANSWERED. A photo he answered (or saved after a prefill), or one in a group he answered, is never touched: the whole request is refused, the ids are named and nothing is written. Leave those out and send the rest. Staff clubs and prefills can be redone: a photo already in an unanswered group moves to the new one, and a group sent WITHOUT `answer` is written blank, so re-grouping prefilled photos drops the prefill unless you send the answer again.",
      "",
      "It changes what the partner sees on a LIVE link immediately (the next time his page loads). It sends nothing: no WhatsApp, no notification. He can still take a photo out of a group on his page ('Not the same: separate this photo').",
      "",
      "`preview: true` writes nothing and returns the counts (`cards_before` → `cards_after`, `cards_prefilled`). `clear_unanswered: true` first undoes EVERY club and prefill he has not answered (including groups he made himself without typing an answer); alone it puts each such photo back as its own empty card, with `groups` it replaces them with the ones given. His answered cards are never changed by either.",
    ].join("\n"),
    method: "POST",
    path: "/admin/medias/folders/:folderId/review-links/:linkId/groups",
    pathParams: ["folderId", "linkId"],
    write: true,
    sensitive: true,
    bodyParams: ["groups", "clear_unanswered", "preview"],
    inputSchema: obj(
      {
        folderId: STR("Media folder id."),
        linkId: STR("Review link id 'arev_…' (from list_album_review_links)."),
        groups: {
          type: "array",
          maxItems: 200,
          description: "Up to 200 groups; each becomes one card. Required unless clear_unanswered is true.",
          items: {
            type: "object",
            required: ["media_ids"],
            additionalProperties: false,
            properties: {
              media_ids: {
                type: "array",
                minItems: 1,
                maxItems: 50,
                items: { type: "string" },
                description: "Media file ids of this album. 2 to 50; one is allowed only with an `answer`.",
              },
              answer: {
                type: "object",
                additionalProperties: false,
                description: "Optional prefill for the partner to check. Only the fields of the link's kind.",
                properties: {
                  fibre: { type: "string", description: "Fabric link: what it is made of (80 letters at most)." },
                  width: { type: "number", description: "Fabric link: width; needs width_unit." },
                  width_unit: { type: "string", enum: ["cm", "inch"] },
                  metres_available: { type: "number", description: "Fabric link: metres the partner has." },
                  price_per_metre: { type: "number", description: "Fabric link: ₹ for ONE metre." },
                  min_length_m: { type: "number", description: "Fabric link: smallest length sold, in metres." },
                  spinning: { type: "string", enum: ["mill_spun", "hand_spun", "not_sure"], description: "Piece link." },
                  wholesale_min: { type: "number", description: "Piece link: ₹ per piece." },
                  wholesale_max: { type: "number", description: "Piece link: ₹ per piece." },
                  retail_min: { type: "number", description: "Piece link: ₹ per piece." },
                  retail_max: { type: "number", description: "Piece link: ₹ per piece." },
                  note: { type: "string", description: "Either kind. The partner sees it in his note box." },
                },
              },
            },
          },
        },
        clear_unanswered: BOOL("Default false. True: first undo every club and prefill the partner has not answered. Never touches his answered cards."),
        preview: BOOL("Default false. True: write nothing, return cards_before / cards_after / cards_prefilled."),
      },
      ["folderId", "linkId"]
    ),
    sideEffects: "Rewrites the cards the partner has not answered on a review link (groups and prefilled values): his live page shows them at once. Never changes a photo he answered. Sends nothing.",
    nextSteps: ["list_album_review_links", "draft_products_from_album_review"],
  },
  {
    name: "get_production_run_payments",
    description:
      "Read whether a production run has already been billed and by which payout — the run's billing status, the live claim, what remains billable, and every line naming this run. Read. 🔴 The run does not know it has been billed; this is the one place to learn that before creating a payout for it. Call it BEFORE create_payment_submission so a completed run already paid for is not claimed twice.",
    method: "GET",
    path: "/admin/production-runs/:id/payments",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Production run id.") }, ["id"]),
    nextSteps: ["list_payable_runs", "create_payment_submission"],
  },
  {
    name: "get_payment",
    description:
      "Get one payment record by id (status, amount, currency, provider, order/cart). Read. list_payments shows rows; this opens one — e.g. the payment whose id link_payment_to_payout would settle.",
    method: "GET",
    path: "/admin/payments/:id",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Payment id, e.g. 'pay_...'.") }, ["id"]),
    nextSteps: ["list_payments", "get_partner_ledger"],
  },

  // ---- Partner inspection mirrors (#843 follow-on): the reads behind
  // 'what does this partner have on the hook'. Each is the admin side of an
  // existing partner route — same workflow, partner resolved from `:id` instead
  // of a partner bearer — so the mirror cannot show a partner anything their
  // own portal would not. All read-only.
  {
    name: "list_partner_orders",
    description:
      "List a partner's orders as the partner sees them in their own portal — the inspection mirror of the partner orders route. Filters by kind (retail | design | inventory | all) and the same status/q/date/region/sales-channel filters. Read. Use to answer 'what has this partner sold, and what work-orders do they have on the hook'.",
    method: "GET",
    path: "/admin/partners/:id/orders",
    pathParams: ["id"],
    queryParams: [
      "kind",
      "status",
      "q",
      "created_at",
      "updated_at",
      "region_id",
      "sales_channel_id",
      "order",
      "include_cancelled",
      "limit",
      "offset",
    ],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        include_cancelled: STR("'true' to include cancelled work orders (design/inventory kinds). Hidden by default; a status filter naming them also shows them."),
        kind: STR(
          "'retail' (default) | 'design' | 'inventory' | 'all' — the order family to list."
        ),
        status: STR("Order status filter."),
        q: STR("Free-text search."),
        created_at: STR("Filter by created_at."),
        updated_at: STR("Filter by updated_at."),
        region_id: STR("Filter by region (retail kind only)."),
        sales_channel_id: STR("Filter by sales channel (retail kind only)."),
        order: STR("Sort field; a leading '-' means descending, e.g. '-created_at'."),
        limit: INT("Max results (default 20)."),
        offset: INT("Pagination offset."),
      },
      ["id"]
    ),
    nextSteps: ["get_partner", "get_order"],
  },
  {
    name: "list_partner_inventory_orders",
    description:
      "List a partner's inventory orders as the partner sees them — the inspection mirror of the partner inventory-orders route. Filters: status, q, limit, offset. Read. Use to answer 'what raw materials has this partner been commissioned for'.",
    method: "GET",
    path: "/admin/partners/:id/inventory-orders",
    pathParams: ["id"],
    queryParams: ["status", "q", "limit", "offset"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        ...PAGINATION,
        status: STR("Optional status filter."),
      },
      ["id"]
    ),
    nextSteps: ["get_partner", "get_inventory_order", "list_payable_inventory_orders"],
  },
  {
    name: "list_partner_inventory_items",
    description:
      "List a partner's inventory as the partner sees it — the inspection mirror of the partner inventory-items route, scoped to the partner's default stock location. Filters: q, limit, offset. Read. A partner with no store or location returns an empty list, which is a state worth seeing. Use to answer 'what does this partner hold'.",
    method: "GET",
    path: "/admin/partners/:id/inventory-items",
    pathParams: ["id"],
    queryParams: ["q", "limit", "offset"],
    inputSchema: obj(
      { id: STR("Partner id, e.g. 'partner_...'."), ...PAGINATION },
      ["id"]
    ),
    nextSteps: ["get_partner", "get_inventory_item"],
  },
  {
    name: "list_partner_production_runs",
    description:
      "List a partner's production runs as the partner sees them — the inspection mirror of the partner production-runs route, scoped to the run's own partner_id. Filters: status, role, run_type, design_id, limit, offset. Read. Use to answer 'what is this partner on the hook for right now'.",
    method: "GET",
    path: "/admin/partners/:id/production-runs",
    pathParams: ["id"],
    queryParams: ["status", "role", "run_type", "design_id", "include_cancelled", "limit", "offset"],
    inputSchema: obj(
      {
        id: STR("Partner id, e.g. 'partner_...'."),
        status: STR("Run status filter."),
        include_cancelled: STR("'true' to include cancelled items. Hidden by default; a status filter naming them also shows them."),
        role: STR("Role filter."),
        run_type: STR("'production' | 'sample'."),
        design_id: STR("Only runs for this design."),
        limit: INT("Max results (default 20)."),
        offset: INT("Pagination offset."),
      },
      ["id"]
    ),
    nextSteps: ["get_partner", "get_production_run", "get_production_run_payments"],
  },
  {
    name: "get_partner_storefront",
    description:
      "Read a partner's storefront hosting status — whether it is provisioned, the provider project state, configured domains and any stale-project flag. Read. Use to answer 'is this partner's store live?' and 'why is their storefront down?'. Reports state and writes nothing.",
    method: "GET",
    path: "/admin/partners/:id/storefront",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id, e.g. 'partner_...'.") }, ["id"]),
    nextSteps: ["get_partner", "list_partner_products", "list_stores", "verify_partner_storefront_domain"],
  },
  {
    name: "get_partner_storefront_website",
    description:
      "Read a partner storefront's website record and THEME — the one place its logo, store name, tagline, hero, colours and home sections live. Read. Use before update_partner_storefront_theme to see what is there; `preview_url` opens the storefront with the cache bypassed.",
    method: "GET",
    path: "/admin/partners/:id/storefront/website",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
    nextSteps: ["update_partner_storefront_theme"],
  },
  {
    name: "update_partner_storefront_theme",
    description:
      "Set a partner storefront's logo, store name, hero and home-page sections — what the partner's own theme editor writes. 🔑 The storefront nav reads branding.logo_url here, NOT the partner's `logo` (update_partner). What you send is deep-merged into the stored theme: `hero: {title}` keeps the other hero fields; an array (links, sections_order, items, features) replaces the stored one wholesale; a key sent as null is REMOVED (`home_sections: {banner: null}` drops the banner). Flushes the storefront cache; `revalidation.ok` says whether the change is visible yet. Sensitive: requires confirm:true.",
    method: "PUT",
    path: "/admin/partners/:id/storefront/website/theme",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id/storefront/website",
    write: true,
    sensitive: true,
    bodyParams: [
      "branding",
      "colors",
      "typography",
      "buttons",
      "animations",
      "hero",
      "navigation",
      "footer",
      "home_sections",
      "product_page",
      "cart",
      "layout",
    ],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        branding: {
          type: "object",
          description: "{ logo_url, store_name, favicon_url, tagline }. logo_url is what the storefront header shows.",
        },
        colors: { type: "object", description: "Theme colours, each '#RRGGBB'." },
        typography: { type: "object", description: "Font settings." },
        buttons: { type: "object", description: "Button styling." },
        animations: { type: "object", description: "Section animations." },
        hero: {
          type: "object",
          description:
            "{ title, subtitle, description, badge_text, background_image_url, overlay_opacity, cta_text, cta_link, secondary_cta_text, secondary_cta_link, layout, min_height, features: [{ title, description, icon }] }.",
        },
        navigation: { type: "object", description: "Header links: { links: [{ label, href, children?: [{ label, href }] }] } — children show as a dropdown under the link." },
        footer: { type: "object", description: "Footer text, links and social_links ([{ platform, url }])." },
        home_sections: {
          type: "object",
          description:
            "{ sections_order: [...], trust_banner: { items: [{ text, icon }] }, text_with_image: { title, description, image_url, cta_text, cta_link, layout }, testimonials: { items: [{ quote, author, role }] }, banner, newsletter }. process_steps: { heading, subheading, items: [{ title, description, image_url }] } (max 6), makers: { heading, subheading, items: [{ name, place, craft, bio, image_url, link }] } (max 12), faq: { heading, items: [{ question, answer }] } (max 20), lookbook: { heading, subheading, items: [{ image_url, caption, link }] } (max 12). sections_order values: hero | trust_banner | collections | text_with_image | categories | testimonials | banner | newsletter | process_steps | makers | faq | lookbook; the default is [hero, collections, categories]. The /about page falls back to text_with_image.",
        },
        product_page: { type: "object", description: "Product page display options." },
        cart: { type: "object", description: "Cart display options." },
        layout: {
          type: "object",
          description: "{ header: 'classic' | 'inline' | 'stacked' | 'minimal' } — the storefront header arrangement.",
        },
      },
      ["id"]
    ),
    sideEffects:
      "Writes the partner website's theme column (merged into what is stored) and asks the storefront to flush its cache.",
    nextSteps: ["get_partner_storefront_website"],
  },
  // ---- Partner website pages, staff side (#3033) --------------------------
  // Pages made in the partner's Pages section (About, Contact, Terms). They are
  // not in the shell, so the shell tools below can neither see nor change them,
  // and refuse their address (slug_taken). Correcting one is all staff can do
  // here: making and deleting a partner's pages stays with the partner.
  {
    name: "list_partner_storefront_pages",
    description:
      "List the pages in a partner's Pages section (About, Contact, Terms, ...): id, title, slug, status. NOT the shell's own custom pages: those are in get_partner_storefront_shell. Read. `website_id: null` means the partner has no storefront yet.",
    method: "GET",
    path: "/admin/partners/:id/storefront/pages",
    pathParams: ["id"],
    queryParams: ["q", "status", "page_type", "limit", "offset"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        q: STR("Only pages whose title contains this."),
        status: STR("'Draft' | 'Published' | 'Archived'."),
        page_type: STR("Page type filter, e.g. 'About', 'Contact'."),
        limit: INT("Max results (default 20)."),
        offset: INT("Pagination offset."),
      },
      ["id"]
    ),
    nextSteps: ["list_partner_storefront_page_blocks"],
  },
  {
    name: "list_partner_storefront_page_blocks",
    description:
      "Read one page of a partner's website: its blocks (id, type, content, order, status), in the order shoppers see them. The blocks ARE the page. Read. ALWAYS call before update_partner_storefront_page_block, and copy the words to change exactly from here.",
    method: "GET",
    path: "/admin/partners/:id/storefront/pages/:page_id/blocks",
    pathParams: ["id", "page_id"],
    inputSchema: obj({ id: STR("Partner id."), page_id: STR("Page id from list_partner_storefront_pages.") }, ["id", "page_id"]),
    nextSteps: ["update_partner_storefront_page_block"],
  },
  {
    name: "update_partner_storefront_page_block",
    description:
      "Correct one block of a page on a partner's website. To change words use `replace_text`: each `find` must be in the block exactly once, and everything else in it (videos, pictures, other paragraphs) stays. Use `content` only to replace whole fields: a new `body` drops whatever the old one held. 🔴 There is no draft: on a Published page the change is LIVE at once, so show the human the old and the new words first. `revalidation.ok` says whether shoppers see it yet. Sensitive: requires confirm:true.",
    method: "PUT",
    path: "/admin/partners/:id/storefront/pages/:page_id/blocks/:block_id",
    pathParams: ["id", "page_id", "block_id"],
    previewPath: "/admin/partners/:id/storefront/pages/:page_id/blocks/:block_id",
    write: true,
    sensitive: true,
    bodyParams: ["replace_text", "content", "order", "status"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        page_id: STR("Page id from list_partner_storefront_pages."),
        block_id: STR("Block id from list_partner_storefront_page_blocks."),
        replace_text: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          description: "Words to change, all or none. Not together with `content`.",
          items: {
            type: "object",
            properties: {
              find: STR("The words there now, copied exactly, from one paragraph."),
              replace: STR("The words to put there. Plain text. Empty removes them."),
            },
            required: ["find", "replace"],
          },
        },
        content: {
          type: "object",
          additionalProperties: true,
          description: "Whole fields to replace, e.g. { title }. Fields not sent stay.",
        },
        order: INT("Place on the page, from 0."),
        status: { type: "string", enum: ["Active", "Inactive", "Draft"], description: "Only 'Active' blocks are shown." },
      },
      ["id", "page_id", "block_id"]
    ),
    sideEffects:
      "Rewrites the block in place, live at once on a Published page, and asks the storefront to flush its cache. No version history: keep the old words to put them back.",
    nextSteps: ["list_partner_storefront_page_blocks"],
  },
  // ---- Partner store shell, staff side (#3033) ---------------------------
  // The same loop as the partner's own tools (read → checked ops as a DRAFT →
  // publish on a human's word), acting on the partner named by `id`. Versions
  // saved here are recorded as made by `admin`.
  {
    name: "get_partner_storefront_shell",
    description:
      "Read a partner's store as a shell: brand settings, the header / footer / home / product / cart regions and custom pages, every block with its id and settings. Returns `published` (the live shop), `draft` (saved changes not live yet, or null), `latest_version` (the `based_on` for the next change) and `drawing`. 🔑 Styles (set_style) are DRAWN only when `drawing` is `shell`; on `classic` they are saved but shoppers do not see them. `not_drawn_yet` lists visible blocks the storefront cannot draw. Read. ALWAYS call before changing anything.",
    method: "GET",
    path: "/admin/partners/:id/storefront/shell",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
    nextSteps: ["describe_partner_storefront_shell", "apply_partner_storefront_shell_ops"],
  },
  {
    name: "describe_partner_storefront_shell",
    description:
      "The catalogue every store is built from: block types (variants, limits, setting names), brand settings, the grid and every operation with its arguments. Call ONCE before writing operations; pass `elements` (up to 8, comma-separated, e.g. 'hero,site_header') for the exact allowed values of those block types. Do not guess a block type, setting or operation: anything not here is refused. Read.",
    method: "GET",
    path: "/admin/partners/:id/storefront/shell/catalogue",
    pathParams: ["id"],
    queryParams: ["elements"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        elements: STR("Up to 8 block types, comma-separated, whose exact settings to include. Omit for the overview."),
      },
      ["id"]
    ),
  },
  {
    name: "describe_partner_storefront_styles",
    description:
      "Every STYLE set_style accepts: store-wide tokens (palette, type sizes, spacing, corners, shadows, buttons, links, pictures) and per-component overrides (header, logo, menu, footer, cart, product page parts, collection/category/search pages, account, checkout frame, pages, forms, badges, empty and loading states). Styles are drawn ONLY on a store whose drawing is `shell` (the set_drawing operation; switching it changes the whole live look once published, so only on a human's clear word). Settings listed as not drawn yet are never shown. Never say a style is live unless it is. Read.",
    method: "GET",
    path: "/admin/partners/:id/storefront/shell/styles",
    pathParams: ["id"],
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
  },
  {
    name: "list_partner_storefront_media",
    description:
      "Every image a partner's store may use: its store media (logo, banners, story pictures), its capability photos and its products' own images. An image setting in apply_partner_storefront_shell_ops must be a `url` copied exactly from this list; any other address is refused (unknown_media). If the picture is not here, add it with add_partner_storefront_media first.",
    method: "GET",
    path: "/admin/partners/:id/storefront/shell/media",
    pathParams: ["id"],
    queryParams: ["q", "limit", "offset", "source"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        q: STR("Only images whose name or address contains this."),
        limit: INT("Max results (default 100, max 500)."),
        offset: INT("Pagination offset."),
        source: {
          type: "string",
          enum: ["library", "product"],
          description: "Only store media ('library') or only product images ('product'). Omit for both.",
        },
      },
      ["id"]
    ),
    nextSteps: ["add_partner_storefront_media", "apply_partner_storefront_shell_ops"],
  },
  {
    name: "add_partner_storefront_media",
    description:
      "Copy ONE picture from a public https address into a partner's store media, so it can be used in their store (banner, logo, story picture). Returns `media[0].url`: use exactly that address in apply_partner_storefront_shell_ops, never the address you gave. JPEG, PNG, WebP or GIF, 10 MB at most. Only a picture the human gave you or approved, and that the partner has the right to use: it becomes part of their public shop. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/storefront/shell/media/import",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id/storefront/shell/media",
    write: true,
    sensitive: true,
    bodyParams: ["url", "name"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        url: STR("Public https address of the picture itself (it must open as an image, not a web page)."),
        name: STR("A short file name to list it under, e.g. 'home-banner'. Optional."),
      },
      ["id", "url"]
    ),
    sideEffects:
      "Stores one new file in the partner's store media folder. Changes nothing in the shop until a block uses it and the change is published. There is no delete tool: an unused picture simply stays in the list.",
    nextSteps: ["apply_partner_storefront_shell_ops"],
  },
  {
    name: "upload_partner_storefront_media",
    description:
      "Put ONE picture file into a partner's store media by sending the file itself, as base64. For a file you hold that has no public address; when it has one, use add_partner_storefront_media, which costs far less. JPEG, PNG, WebP or GIF, 5 MB at most: shrink it first. Never write or guess base64: it must come from reading a real file. Returns `media[0].url`: use exactly that address in apply_partner_storefront_shell_ops. Only a picture the human gave you or approved, and that the partner has the right to use: it becomes part of their public shop. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/storefront/shell/media/bytes",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    bodyParams: ["name", "content_base64"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        name: STR("A short file name to list it under, e.g. 'logo-white'."),
        content_base64: STR("The whole file, base64-encoded once. A data: address is accepted."),
      },
      ["id", "name", "content_base64"]
    ),
    sideEffects:
      "Stores one new file in the partner's store media folder. Changes nothing in the shop until a block uses it and the change is published. There is no delete tool: an unused picture simply stays in the list.",
    nextSteps: ["apply_partner_storefront_shell_ops"],
  },
  {
    name: "apply_partner_storefront_shell_ops",
    description:
      "Change a partner's store with a list of operations (add / update / move / hide / remove a block, set brand values, set_style, set_drawing, add or edit a page), exactly as describe_partner_storefront_shell lists them. Applied as ONE step: all valid → one new DRAFT version (author admin), or nothing saved and the exact `op_index`, `path`, expected and sent. Correct only what the errors name and resend the whole list. Send `preview: true` first: it returns the resulting document and saves nothing. The live shop does NOT change: only publish_partner_storefront_shell does that. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/storefront/shell/ops",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id/storefront/shell",
    write: true,
    sensitive: true,
    bodyParams: ["based_on", "ops", "note", "preview"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        based_on: INT("`latest_version` from get_partner_storefront_shell (or your last successful change). Refused as stale if the store changed since."),
        ops: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          description: "The operations, in order. Each is an object with `op` plus that operation's arguments.",
          items: { type: "object", additionalProperties: true },
        },
        note: STR("One short plain line saying what this change does. Shown in the version history."),
        preview: BOOL("true = check the change and return the resulting document, save nothing. Use this (not dry_run, which only echoes the request) to rehearse."),
      },
      ["id", "based_on", "ops"]
    ),
    sideEffects:
      "Without preview: saves one new DRAFT version recorded as admin's. Never changes the live shop. With preview: writes nothing.",
    nextSteps: ["get_partner_storefront_shell", "publish_partner_storefront_shell"],
  },
  {
    name: "publish_partner_storefront_shell",
    description:
      "Make the newest version of a partner's store the LIVE shop, for every visitor. Only when the human has seen the change and said to publish it: never on your own judgment. `version` must be `latest_version`. Report `not_drawn_yet` and whether `revalidation.ok` is true (false = saved, shop not redrawn yet). PLATFORM-DESTRUCTIVE: requires confirm:true AND a human reason, logged with the version.",
    method: "POST",
    path: "/admin/partners/:id/storefront/shell/publish",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id/storefront/shell",
    write: true,
    dangerous: true,
    // The dangerous rail's `reason` is the route's required reason.
    bodyParams: ["version", "reason"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        version: INT("The version to publish: `latest_version`. Refused if it is not the newest."),
      },
      ["id", "version"]
    ),
    sideEffects:
      "Rewrites the store's live theme from this version and asks the storefront to redraw. Visible to shoppers at once. Undo = restore_partner_storefront_shell_version, then publish again.",
    nextSteps: ["list_partner_storefront_shell_versions"],
  },
  {
    name: "list_partner_storefront_shell_versions",
    description:
      "A partner store's history, newest first: version, who made it (partner / assistant / admin), how, the note, when, and which is live. No documents: use get_partner_storefront_shell_version for one. Read.",
    method: "GET",
    path: "/admin/partners/:id/storefront/shell/versions",
    pathParams: ["id"],
    queryParams: ["limit", "offset"],
    inputSchema: obj(
      { id: STR("Partner id."), limit: INT("Max results (default 20, max 100)."), offset: INT("Pagination offset.") },
      ["id"]
    ),
  },
  {
    name: "get_partner_storefront_shell_version",
    description: "One version of a partner's store with its full document, to compare or before restoring. Read.",
    method: "GET",
    path: "/admin/partners/:id/storefront/shell/versions/:version",
    pathParams: ["id", "version"],
    inputSchema: obj({ id: STR("Partner id."), version: INT("Version number.") }, ["id", "version"]),
  },
  {
    name: "restore_partner_storefront_shell_version",
    description:
      "Undo: copy an older version of a partner's store into a NEW draft (author admin). History is never rewritten and the live shop does not change until publish_partner_storefront_shell. Sensitive: requires confirm:true.",
    method: "POST",
    path: "/admin/partners/:id/storefront/shell/versions/:version/restore",
    pathParams: ["id", "version"],
    previewPath: "/admin/partners/:id/storefront/shell/versions/:version",
    write: true,
    sensitive: true,
    bodyParams: ["based_on"],
    inputSchema: obj(
      {
        id: STR("Partner id."),
        version: INT("The older version to bring back."),
        based_on: INT("`latest_version` from get_partner_storefront_shell. Refused as stale if the store changed since."),
      },
      ["id", "version", "based_on"]
    ),
    sideEffects: "Saves one new DRAFT version. The live shop is unchanged until it is published.",
    nextSteps: ["get_partner_storefront_shell", "publish_partner_storefront_shell"],
  },
  {
    name: "verify_partner_storefront_domain",
    description:
      "Bring a partner's provisioned storefront subdomain (e.g. suryaloom.cicilabel.com) to VERIFIED on Vercel, so it gets a certificate and serves. Publishes Vercel's `_vercel` TXT challenge in our Cloudflare zone — ADDED beside the other stores' records, never replacing one — then asks Vercel to verify. Sensitive: requires confirm:true. " +
      "Idempotent: a verified domain returns at once. `verified: false` with a TXT `created` or `exists` usually means DNS is still propagating — call again in a few minutes; an hourly job also retries. For a partner's CUSTOM domain use the storefront domain tools instead.",
    method: "POST",
    path: "/admin/partners/:id/storefront/verify-domain",
    pathParams: ["id"],
    previewPath: "/admin/partners/:id/storefront",
    write: true,
    sensitive: true,
    inputSchema: obj({ id: STR("Partner id.") }, ["id"]),
    sideEffects:
      "May create one TXT record on _vercel.<root domain> in our Cloudflare zone, and asks Vercel to verify the domain.",
    nextSteps: ["get_partner_storefront"],
  },

  // ---- Production ops: the note on a run's timeline ----------------------
  {
    name: "pause_production_run_reminders",
    description:
      "Pause or resume the daily partner reminders on ONE production run. Write; sensitive: requires confirm:true. " +
      "A paused run gets no reminder, no re-send at the reminder cap and no reassignment from the reminder flow until resumed; nothing else about the run changes and the partner is not told. " +
      "Use it when a run was sent but must WAIT (e.g. a stage order was reversed after dispatch) and a reminder would tell the partner to start. " +
      "The pause holds until resumed (paused:false). It is recorded on the run's timeline; get_production_run shows it in metadata.reminders_paused.",
    method: "POST",
    path: "/admin/production-runs/:id/reminders",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id",
    write: true,
    sensitive: true,
    bodyParams: ["paused", "reason"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        paused: BOOL("true to pause the reminders, false to resume them."),
        reason: STR("Why (shown on the run's timeline)."),
      },
      ["id", "paused"]
    ),
    sideEffects: "Sets or clears metadata.reminders_paused and writes one timeline note. Sends nothing.",
    nextSteps: ["list_production_run_activities"],
  },
  {
    name: "notify_production_run_customer",
    description:
      "Queue the 'Production complete' email to the customer linked to a COMPLETED run's design. Write; sensitive: requires confirm:true. " +
      "Every completion (admin, partner Complete button, last task) now queues it by itself; use this for a run completed before that, or with force:true to send it again. " +
      "Preview (GET) says who would get it, or why it cannot go: no_customer (attach one to the design first), stages_pending (another stage of the same order line is still open), already_sent / already_queued, not_completed. " +
      "The email goes out within a minute or two, batched with the customer's other designs.",
    method: "POST",
    path: "/admin/production-runs/:id/notify-customer",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id/notify-customer",
    write: true,
    sensitive: true,
    bodyParams: ["force"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        force: BOOL("true to send again although this order line's email already went or is queued."),
      },
      ["id"]
    ),
    sideEffects: "Queues one design_notice row (emailed by the flush job) and writes a customer_notified note on the run's timeline. Emails the CUSTOMER — it cannot be recalled.",
    nextSteps: ["list_production_run_activities"],
  },
  {
    name: "set_production_run_send_to",
    description:
      "Say where a production run's FINISHED goods are sent: one of our stock locations, or the customer of an order. Write; sensitive: requires confirm:true. " +
      "The partner sees it on the run in their app, and their goods transfer then goes there without them choosing a destination; with none set they are told to ask JYT. " +
      "kind 'location' needs location_id (from list_stock_locations). kind 'customer' ships to an order's shipping address: order_id defaults to the run's own order, and the address must have street, city, pincode and phone or the call is refused. kind 'none' clears it. " +
      "Set it on the run the partner actually works (the CHILD run): a child does not inherit its parent's destination. Works on a completed run; refused on a cancelled one. " +
      "It only records the destination: nothing is booked and nobody is messaged. Preview (GET) shows what is set now.",
    method: "POST",
    path: "/admin/production-runs/:id/send-to",
    pathParams: ["id"],
    previewPath: "/admin/production-runs/:id/send-to",
    write: true,
    sensitive: true,
    bodyParams: ["kind", "location_id", "order_id"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        kind: STR("'location' | 'customer', or 'none' to clear the destination."),
        location_id: STR("Stock location id (kind 'location')."),
        order_id: STR("Order whose shipping address is used (kind 'customer'). Defaults to the run's own order."),
      },
      ["id", "kind"]
    ),
    sideEffects: "Sets or clears send_to_kind / send_to_location_id / send_to_order_id on the run and writes one timeline note. Sends nothing.",
    nextSteps: ["get_production_run"],
  },
  {
    name: "add_production_run_activity_note",
    description:
      "Append a free-form note to a production run's activity timeline — designed for logging what a partner actually said in WhatsApp against the run it concerns. Sensitive: requires confirm:true. `summary` is required; pass `message_id` when the note came from a real WhatsApp message (it is stamped channel=whatsapp so the timeline can tell messages-originated notes from admin-typed ones).",
    method: "POST",
    path: "/admin/production-runs/:id/activities/note",
    pathParams: ["id"],
    write: true,
    sensitive: true,
    previewPath: "/admin/production-runs/:id/activities",
    bodyParams: ["summary", "message_id", "conversation_id", "partner_id", "payload"],
    inputSchema: obj(
      {
        id: STR("Production run id."),
        summary: STR(
          "The note text (required). What the partner said, or what the admin is recording."
        ),
        message_id: STR(
          "The WhatsApp message id, when this note came from a real message."
        ),
        conversation_id: STR("The WhatsApp conversation id, when known."),
        partner_id: STR(
          "Partner the note concerns — defaults to the run's own partner."
        ),
        payload: {
          type: "object",
          description: "Extra structured detail recorded on the activity.",
        },
      },
      ["id", "summary"]
    ),
    sideEffects:
      "Creates one 'note' activity on the run's timeline. Nothing else changes — no status, no money, no message to anybody.",
    nextSteps: ["list_production_run_activities", "get_production_run"],
  },
  // ---- #2625 S3 — notes on the Pending work board ---------------------------
  {
    name: "list_work_notes",
    description:
      "The founder's notes and follow-ups on the Pending work board, each with a quotable reference like N-12. Read. Open notes by default, overdue first, then by due date. When the founder says 'work on N-12', read it with get_work_note, do the work, then close_work_note. status=done or all for the history; node_key narrows to one board box (e.g. 'balances-due').",
    method: "GET",
    path: "/admin/work-notes",
    queryParams: ["status", "node_key", "entity_id", "limit"],
    inputSchema: obj(
      {
        status: { type: "string", enum: ["open", "done", "all"], description: "Default open." },
        node_key: STR("Optional: only notes pinned to this board box, e.g. 'partners-to-pay'."),
        entity_id: STR("Optional: only notes about this record id."),
        limit: INT("Max rows, 1–200. Default 100."),
      },
      []
    ),
    nextSteps: ["get_work_note", "close_work_note", "add_work_note"],
  },
  {
    name: "get_work_note",
    description:
      "One note from the Pending work board by its reference ('N-12', '12') or id. Read. Returns the text, due date, the board box it sits on and the record link (href, an admin path).",
    method: "GET",
    path: "/admin/work-notes/:ref",
    pathParams: ["ref"],
    inputSchema: obj({ ref: STR("Note reference like 'N-12', or the note id 'wnote_...'.") }, ["ref"]),
    nextSteps: ["close_work_note"],
  },
  {
    name: "add_work_note",
    description:
      "File a note or follow-up on the Pending work board; the reply carries its reference (N-12) — tell the founder that reference. Write. Use it for work you are leaving undone, a customer to chase, or anything the founder asks you to 'note down'. A due_at makes it a follow-up. Pin it to a board box with node_key (partners-to-pay, runs-without-price, products-awaiting, runs-awaiting-dispatch, runs-rejected, goods-to-count, parcels-to-confirm, runs-with-partner, design-orders-unpaid, quotes-waiting, balances-due) and link the record with entity_name/entity_id and href (admin path, e.g. '/orders/order_01…').",
    method: "POST",
    path: "/admin/work-notes",
    write: true,
    sensitive: true,
    bodyParams: ["body", "kind", "due_at", "node_key", "entity_name", "entity_id", "href"],
    inputSchema: obj(
      {
        body: STR("The note, in plain words: what needs doing and for whom."),
        kind: { type: "string", enum: ["note", "follow_up"], description: "Default note." },
        due_at: STR("Optional due date, e.g. '2026-11-30'."),
        node_key: STR("Optional board box this note belongs on."),
        entity_name: STR("Optional: the record's type, e.g. 'order', 'design', 'partner'."),
        entity_id: STR("Optional: the record's id."),
        href: STR("Optional: the record's admin path, e.g. '/orders/order_01…'."),
      },
      ["body"]
    ),
    sideEffects: "Creates one open note on the board. Messages nobody.",
    nextSteps: ["list_work_notes"],
  },
  {
    name: "close_work_note",
    description:
      "Mark a Pending work note done (it drops off the board, keeps its reference), reopen it, or edit its text or due date. Write. Pass ref 'N-12' and status 'done' once the work is actually done — read the data back first; never close a note on a write that only reported success.",
    method: "POST",
    path: "/admin/work-notes/:ref",
    pathParams: ["ref"],
    write: true,
    sensitive: true,
    bodyParams: ["status", "body", "due_at", "kind", "node_key", "href"],
    inputSchema: obj(
      {
        ref: STR("Note reference like 'N-12', or the note id."),
        status: { type: "string", enum: ["done", "open"], description: "done closes it; open reopens it." },
        body: STR("Optional: replace the note text."),
        due_at: STR("Optional: new due date, e.g. '2026-12-02'."),
        kind: { type: "string", enum: ["note", "follow_up"] },
        node_key: STR("Optional: move it to another board box."),
        href: STR("Optional: the record's admin path."),
      },
      ["ref"]
    ),
    previewPath: "/admin/work-notes/:ref",
    sideEffects: "Changes only the note. Messages nobody.",
    nextSteps: ["list_work_notes"],
  },
]
