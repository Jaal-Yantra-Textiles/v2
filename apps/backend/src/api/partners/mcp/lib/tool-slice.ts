/**
 * Per-ask registry slicing for the partner assistant.
 *
 * Mirrors the admin tool-slice (see ../../admin/mcp/lib/tool-slice) for the
 * Partner surface. The partner registry is ~178 tools — larger than admin's —
 * and the in-app assistant re-sends every bound tool definition on EVERY turn,
 * so registry size is both the dominant per-request token cost and (because the
 * free-model rotator ranks by context length) a lever on which model answers.
 *
 * This module maps each partner tool to a domain and picks the domains an ask
 * actually needs. The chat route binds the full registry (so every tool stays
 * callable) but passes only the slice as `activeTools`, so only those
 * definitions are serialised to the provider.
 *
 * Nothing here can make a tool permanently unreachable: the always-on core
 * includes the onboarding/breadth reads, and the chat route widens the slice
 * mid-run when the model asks for a domain it wasn't given. Getting the slice
 * wrong costs a round trip, not a capability.
 */
import type { McpToolDef } from "../../../../lib/mcp-core"
// Submodule, not the barrel — see the admin slicer for why.
import { widenedDomainsFromHistory as sharedWidenedDomainsFromHistory } from "../../../../lib/mcp-core/tool-slice"

export type PartnerToolDomain =
  | "core"
  | "orders"
  | "catalog"
  | "storefront"
  | "designs"
  | "production"
  | "inventory"
  | "customers"
  | "money"
  | "people"

/**
 * Route prefix -> domain. Longest prefix wins, so a more specific entry is
 * never shadowed by a broader one. The `/` guard in `toolDomain` means a
 * prefix only matches itself or a path segment under it — `/partners/me` does
 * NOT swallow `/partners/medias`. A new registry row under an existing prefix
 * is classified automatically; a genuinely new route family needs one line
 * here (and the invariant test below fails loudly until it gets one).
 */
const PREFIX_DOMAINS: ReadonlyArray<readonly [string, PartnerToolDomain]> = [
  // ---- core: identity, onboarding, UI, reference data, cross-cutting ----
  ["/partners/me", "core"],
  ["/partners/update", "core"],
  ["/partners/onboarding-profile", "core"],
  ["/partners/details", "core"],
  ["/partners/layouts", "core"],
  ["/partners/currencies", "core"],
  // Media uploads are cross-cutting (design references, product photos,
  // storefront assets) so they must be reachable from any conversation.
  ["/partners/medias", "core"],
  // #3062 slice 5 — the partner media library.
  ["/partners/media", "core"],
  ["/partners/media-folders", "core"],
  // AI vision + usage are cross-cutting — describe an image for a design OR a
  // product, check own usage from anywhere.
  ["/partners/ai", "core"],
  ["/partners/notifications", "core"],
  // #3041 — "what is waiting on me" must answer from any conversation.
  ["/partners/asks", "core"],
  // Writing to a maker, or answering one, comes up in any conversation too.
  ["/partners/work-messages", "core"],
  // Recipes are how the model finds the ORDER of a multi-step job, before it
  // knows which domain the job lives in. They have to be on every turn: a
  // recipe that loads only after the right words are said is found too late.
  ["/partners/recipes", "core"],
  /**
   * The partner's own people (weavers, artisans on their roster).
   *
   * 🔴 Without this entry the row classifies as `undefined` and loads in NO
   * slice — registered and reachable from no ask. `core` because adding a
   * person is onboarding work, and core is always present.
   */
  ["/partners/people", "core"],
  /**
   * Batch ID extraction (#1816) is NOT core, deliberately.
   *
   * Core is always-on, and these six tools cost ~1300 tokens of every partner
   * conversation whether or not anyone has photographed anything. The single
   * `add_person_from_id_card` above stays core because adding one person is
   * onboarding work; a paced background job over up to fifty cards is a task
   * someone asks for in words, so it loads on the ask.
   *
   * Longest prefix wins, so this entry takes the batch routes without
   * disturbing `/partners/people`.
   */
  ["/partners/people/id-extraction/batch", "people"],

  // ---- orders: fulfilment + the whole post-purchase lifecycle ----
  ["/partners/orders", "orders"],
  // "Ship for sellers": orders this partner makes and ships for another seller.
  ["/partners/dropship-shipments", "orders"],
  ["/partners/order-edits", "orders"],
  ["/partners/draft-orders", "orders"],
  ["/partners/returns", "orders"],
  ["/partners/claims", "orders"],
  ["/partners/exchanges", "orders"],
  // Refund / return reasons are reference data FOR the orders slice — an
  // operator creating a return needs the reason slug, so they ride together.
  ["/partners/refund-reasons", "orders"],
  ["/partners/return-reasons", "orders"],
  // B2B quotes (#1439). Pre-order rather than post-purchase, but this is the
  // sales slice and it is where the partner UI puts them too — a partner
  // quoting a buyer and a partner fulfilling that buyer's order are one
  // conversation, and the quote is what becomes the cart.
  ["/partners/quotes", "orders"],

  // ---- catalog: the partner's own product record + taxonomy ----
  ["/partners/products", "catalog"],
  ["/partners/product-categories", "catalog"],
  ["/partners/product-collections", "catalog"],
  ["/partners/product-tags", "catalog"],
  ["/partners/product-types", "catalog"],
  ["/partners/price-preferences", "catalog"],
  // The curated colour palette is the vocabulary for add_product_option, so it
  // has to be loaded on the same turn the model reaches for that tool.
  ["/partners/option-palettes", "catalog"],
  // discover = "copy a product from another store into mine" — it operates on
  // the partner's catalog, so it belongs here next to create_product.
  ["/partners/discover", "catalog"],

  // ---- storefront: store channels + the public site + store configuration ----
  ["/partners/stores", "storefront"],
  ["/partners/storefront", "storefront"],
  // #3062 slice 7 — store visitor analytics.
  ["/partners/analytics", "storefront"],
  // Coupon campaigns: what the shop runs to bring buyers in.
  ["/partners/campaigns", "storefront"],
  // Settings → Emails: the wording of the emails the shop sends its buyers.
  ["/partners/email-templates", "storefront"],

  // Sub-trees of /partners/stores that belong to ANOTHER domain by meaning.
  //
  // Longest-prefix wins, so these override the "/partners/stores" line above.
  // They exist because a domain is only useful if the words a partner would use
  // for a tool select the domain that OWNS it, and the store sub-tree is where
  // route shape and vocabulary part company hardest:
  //
  //   - store products/variants ARE the partner's products. "update the price
  //     of my product", "list my variants" and "bulk update" all say product,
  //     never "store", so they must land in `catalog` alongside create_product.
  //   - HS/HSN codes are a customs question about those same products.
  //   - a store "location" is a stock location — the tool's own description
  //     says "Location / warehouse name", which is the inventory vocabulary.
  //   - payment providers are a money question.
  //
  // What stays `storefront` is the genuine store CONFIGURATION surface: the
  // public site, regions, shipping options, tax regions and sales channels.
  ["/partners/stores/:id/products", "catalog"],
  ["/partners/stores/:id/product-variants", "catalog"],
  ["/partners/stores/:id/customs", "catalog"],
  ["/partners/stores/:id/locations", "inventory"],
  ["/partners/stores/:id/payment-providers", "money"],

  // ---- designs: the design record + cost / consumption / media ----
  ["/partners/designs", "designs"],
  // #1531 — a design inquiry IS a question about a design ("can you make
  // this?"), and the capability library is the evidence a partner answers it
  // with. Both ride the designs slice so one conversation can read the
  // questions, answer them, and attach the photograph that proves the answer.
  ["/partners/inquiries", "designs"],
  ["/partners/capabilities", "designs"],
  // #2753 — a producer finding someone to make their design, and the maker's
  // own rate card: both are about who can make a design, at what price.
  ["/partners/makers", "designs"],
  // #2990 — JYT's own fabric is attached to a DESIGN, so the catalogue of it
  // rides with the design tools that attach it.
  ["/partners/purchases/jyt-materials", "designs"],

  // ---- production: run lifecycle + run-level cost & consumption + run tasks ----
  // /partners/tasks and /partners/assigned-tasks are the per-task view onto a
  // production run (accept/finish a dispatched task), so they ride the
  // production slice — an ask about a task is an ask about a run.
  ["/partners/production-runs", "production"],
  // #3062 slice 4 — a dedicated store's production on JYT, over the link.
  ["/partners/production", "production"],
  // Founder 2026-12-28 — pieces lost in transit; the producer chooses credit or a replacement.
  ["/partners/transit-losses", "production"],
  ["/partners/task-templates", "production"],
  ["/partners/tasks", "production"],
  ["/partners/assigned-tasks", "production"],

  // ---- inventory: items, levels, raw materials, inventory orders, reservations ----
  ["/partners/inventory-items", "inventory"],
  ["/partners/inventory-orders", "inventory"],
  // #3062 slice 3 — buying material from a supplier (optionally delivered
  // straight to a maker) is an inventory order the producer places.
  ["/partners/purchases", "inventory"],
  ["/partners/reservations", "inventory"],
  // #3062 slice 6 — full inventory scoped to the partner.
  ["/partners/inventory", "inventory"],

  // ---- customers: the partner's buyers + groups ----
  ["/partners/customers", "customers"],
  ["/partners/customer-groups", "customers"],

  // ---- money: payments, providers, submissions, payment collections ----
  ["/partners/payments", "money"],
  ["/partners/payment-providers", "money"],
  ["/partners/payment-submissions", "money"],
  // Money the partner already holds (#1712). Without an entry the tool
  // classifies as undefined and loads in no slice at all.
  ["/partners/credits", "money"],
  // Store credit a partner gives a customer, and whether JYT credit works in
  // their store. Money ("credit" is money vocabulary), not customer admin.
  ["/partners/store-credits", "money"],
  ["/partners/jyt-balance", "money"],
  // Buying stock from a maker is asked for as stock ("order more stock"), not as money.
  ["/partners/maker-stock-orders", "inventory"],
  ["/partners/store-credit-settings", "money"],
  ["/partners/payment-collections", "money"],
]

/** The route family (PREFIX_DOMAINS entry) a tool matched — longest wins. */
const matchPrefix = (
  path: string
): readonly [string, PartnerToolDomain] | undefined => {
  let best: readonly [string, PartnerToolDomain] | undefined
  for (const entry of PREFIX_DOMAINS) {
    const [prefix] = entry
    if (
      (path === prefix || path.startsWith(`${prefix}/`)) &&
      (!best || prefix.length > best[0].length)
    ) {
      best = entry
    }
  }
  return best
}

/** Classify one tool by the route it wraps. */
export function toolDomain(def: McpToolDef): PartnerToolDomain | undefined {
  const path = def.path
  if (!path) return "core" // native tools are grounding/discovery
  return matchPrefix(path)?.[1]
}

/**
 * The route family a tool belongs to — its matched prefix, or "native" for the
 * pathless grounding tools.
 *
 * Exported for the vocabulary-coverage invariant: classification alone does not
 * make a tool reachable, so the suite asserts every FAMILY has a phrasing that
 * selects it. A new route family therefore fails the suite twice over until it
 * has both a prefix and words a partner would actually type.
 */
export function toolRouteFamily(def: McpToolDef): string {
  const path = def.path
  if (!path) return "native"
  return matchPrefix(path)?.[0] ?? "unclassified"
}

/**
 * Trigger words per domain, matched case-insensitively on word boundaries
 * against the recent conversation text. Deliberately generous — a false
 * positive costs a few hundred tokens, a false negative costs a round trip.
 */
const DOMAIN_KEYWORDS: Record<Exclude<PartnerToolDomain, "core">, string[]> = {
  orders: [
    // Hinglish.
    "bhejna", "bhejo", "bhej do", "pahuncha", "parcel", "kab aayega",
    "order", "orders", "fulfil", "fulfill", "fulfilment", "fulfillment",
    "ship", "shipped", "shipping", "shipment", "deliver", "delivered",
    "delivery", "courier", "awb", "waybill", "label", "tracking", "cancel",
    "refund", "return", "returns", "claim", "claims", "exchange", "exchanges",
    "line item", "line items", "mark as delivered", "mark delivered",
    "draft order", "draft orders", "draft",
    "order edit", "order edits", "edit order", "request edit", "confirm edit",
    // B2B quotes (#1439) — the ask that reaches `mint_quote` and its preflight.
    "quote", "quotes", "quoted", "quotation", "rfq", "mint a quote",
    "deposit", "moq", "bulk order", "wholesale",
  ],
  catalog: [
    // Hinglish.
    "daam", "rang",
    "product", "products", "variant", "variants", "sku", "catalog",
    "catalogue", "category", "categories", "collection", "collections",
    "tag", "tags", "product type", "product types", "price", "prices",
    "pricing", "price preference", "price preferences", "price list",
    "discover", "copy product", "artisan", "artisan detail", "resubmit",
    // A partner asks about colour in colour words, never in "option" ones, and
    // the palette is what `add_product_option` has to be called with — so the
    // ask that means "add a colour" must load both.
    "option", "options", "colour", "colours", "color", "colors", "palette",
    "swatch", "swatches", "shade", "shades", "colourway", "colourways",
    // Store product listings classify here (see PREFIX_DOMAINS), so the
    // listing vocabulary belongs with them.
    "store product", "product listing", "product listings",
    "store product variant", "listing", "listings",
    // Bulk store-product edits are the partner's "update all my products"
    // path; without these the one tool that can serve it never loads.
    "bulk", "in bulk", "all products", "every product", "all my products",
    "bulk update",
    // Customs codes are set ON products (/partners/stores/:id/customs), and a
    // partner asks about them in customs words, never product ones. Mirrors
    // the admin slicer, which carries the same list for /admin/customs.
    "hsn", "hs code", "hs codes", "hs_code", "customs", "harmonized",
    "harmonised", "tariff", "duty", "commodity code",
    // Production-spec vocabulary (#1346). The spec tools classify as catalog by
    // route, but a maker's ask for them is phrased in loom words — "record the
    // weave and palette for this shawl" says neither "product" nor "catalog".
    // Classification without an activating phrase is a tool nobody can reach.
    "spec", "specs", "specification", "production spec", "weave", "weaves",
    "woven", "weaving", "warp", "weft", "loom", "gsm", "thread count",
    "ends per inch", "picks per inch", "palette", "colour palette",
    "color palette", "colours", "colors", "finish", "finishes",
    "custom order", "custom orders", "made to order",
  ],
  storefront: [
    "store", "stores", "storefront", "website", "web site", "page", "pages",
    "analytics", "visitors", "traffic", "page views", "conversion",
    "block", "blocks", "domain", "provision", "provisioning", "deploy",
    "redeploy", "seed", "region", "regions",
    "homepage", "home page", "landing", "hero",
    "campaign", "campaigns", "coupon", "coupons", "promo code", "promo codes",
    "promotion", "promotions", "discount code", "discount codes",
    // Settings → Emails (the shop's own wording for its buyer emails).
    "email template", "email templates", "email wording", "order email",
    "order emails", "buyer email", "buyer emails", "customer email",
    "customer emails", "confirmation email", "test email",
    // Store CONFIGURATION. Without these the shipping-option / tax-region /
    // sales-channel tools have no phrasing that reaches them: "shipping" alone
    // selects `orders`, whose tools are order fulfilment, not store setup.
    "shipping option", "shipping options", "delivery option",
    "delivery options", "tax", "taxes", "tax region", "tax regions",
    "sales channel", "sales channels", "channel", "channels",
  ],
  designs: [
    "design", "designs", "designer", "moodboard", "tech pack", "techpack",
    "size set", "size sets", "sizing", "measurement", "measurements",
    "colourway", "colorway", "revision", "revisions", "bom",
    "bill of materials", "consumption", "consumption log", "consumption logs",
    "cost", "recalculate", "design media", "reference", "reference image",
    // NOT "work order" — deliberately, and unlike the admin slicer, which maps
    // it to `designs` because /admin/design-work-orders lives there. There is
    // no partner equivalent of that route, so mirroring it here would load
    // design tools for an ask that is about the partner's own work. The phrase
    // belongs to `orders` + `production` — see the production slice below.
    // #1531 — a partner never says "inquiry". They say what was asked of them:
    // "can you make this", "they want to know if". Classification without the
    // words a partner actually types is a tool nobody can reach.
    "inquiry", "inquiries", "enquiry", "enquiries", "asked me", "asked us",
    "can you make", "can we make", "can i make", "questionnaire", "questions",
    "answer the questions", "lead time", "verdict",
    // The capability library — the photographs a partner answers WITH.
    "capability", "capabilities", "sample", "samples", "photo", "photos",
    "photograph", "photographs", "picture", "pictures", "portfolio",
    "what we can make", "what i can make",
    // #2753 — finding a maker and keeping a rate card.
    "maker", "makers", "find a maker", "who can make", "rate", "rates",
    "rate card", "my rates", "price list", "what i charge", "estimate",
    "take work",
    // #2935 / #2990 — the producer's plan: stages, and JYT's fabric for them.
    "production plan", "stage", "stages", "ask makers", "jyt fabric",
    "fabric from jyt", "jyt material", "material from jyt", "set aside",
  ],
  production: [
    "production", "production run", "production runs", "run", "runs",
    "accept", "accept run", "start", "start run", "finish", "finish run",
    "complete", "complete run", "decline", "decline run", "cost summary",
    "manufacture", "manufacturing", "in progress", "wip",
    "task", "tasks", "assigned task", "assigned tasks", "accept task",
    "finish task",
    // #2030 item 4. "show me my recent work orders" is a partner asking about
    // the work they have been given. The bare "order" keyword already carries
    // it to `orders` — the right list surface (`list_partner_orders`, whose
    // `kind` switches retail / design / inventory work-orders) — but that slice
    // is fulfilment tools alone, so the runs and tasks the partner then wants
    // to accept, start or finish never load and it reads as a missing feature.
    // Both slices, not one: the list answers "which", these answer "now what".
    "work order", "work orders",
  ],
  inventory: [
    // Hinglish.
    "kapda", "kapde", "kapada", "dhaga", "maal",
    "inventory", "stock", "stocks", "raw material", "raw materials",
    "material", "materials", "fabric", "yarn", "warehouse", "location",
    "restock", "purchase order", "reservation", "reservations",
    "material group", "material groups", "swatch", "swatches", "trim", "trims",
    "bolt", "bolts", "roll", "rolls", "composition", "gsm", "yardage",
    "meterage", "delivery note", "packing list", "unit cost", "moq",
    "inventory order", "inventory orders", "inventory level", "stock level",
  ],
  customers: [
    "customer", "customers", "buyer", "buyers", "shopper", "shoppers",
    "group", "groups", "customer group", "customer groups", "address",
  ],
  /**
   * A partner photographing their roster says none of the words in `customers`
   * — these are weavers and workers, not buyers — so folding this into that
   * domain would have been both wrong and unreachable.
   */
  people: [
    // Hinglish.
    "karigar", "kaarigar", "bunkar", "julaha",
    "id card", "id cards", "identity card", "identity document", "identity documents",
    "aadhaar", "aadhar", "pan card", "voter id", "voter card", "driving licence",
    "driving license", "passport",
    "weaver", "weavers", "artisan", "artisans", "worker", "workers", "labour",
    "roster", "staff", "my people", "these people", "add people", "add them",
    "add these", "id proof", "identity proof", "enroll", "enrol", "onboard them",
    "register them",
    // What the operator calls the job itself.
    "batch", "batches", "id batch", "extraction", "read the cards", "read these",
    "photos of", "photographs of", "scan", "scanned",
  ],
  money: [
    // Hinglish.
    "paisa", "paise", "bhugtan", "hisab", "hisaab", "udhaar", "baki",
    "payment", "payments", "payout", "payouts", "invoice", "invoices",
    "revenue", "settle", "settlement", "money", "paid", "unpaid", "balance",
    "submission", "payment submission", "payment provider", "payment providers",
    "payment collection", "payment collections", "mark as paid", "collect payment",
    // What the partner may still bill for, and what they already hold. "what
    // can I invoice for?" / "am I owed anything?" name none of the words above.
    // Bare "pay" is deliberate: "what can I still PAY this partner for?" is the
    // most natural phrasing of the question these tools exist to answer, and
    // "paid" below does not match it — word boundaries are exact.
    "pay", "pays", "paying", "owe", "owed", "owing", "outstanding", "bill", "billed", "billable",
    "payable", "credit", "credits", "overpaid", "overpayment", "advance",
  ],
}

/**
 * Always sent, regardless of the ask: the onboarding grounding, the partner's
 * own detail record, and the cheap top-level list read for each domain. Those
 * list_* tools are what let an unclassifiable ask ("what's going on with my
 * shop?") still get somewhere, and they give the model the vocabulary to
 * widen the slice deliberately.
 */
export const ALWAYS_ON_TOOLS: readonly string[] = [
  "get_partner_profile",
  "get_onboarding_profile",
  "get_partner_details",
  "list_orders",
  "list_products",
  "list_stores",
  "list_designs",
  "list_inventory_items",
  "list_notifications",
  "list_my_asks",
]

export type ToolSlice = {
  /** Tool names to expose on this turn. */
  names: string[]
  /** Domains the ask matched (excludes the always-on core). */
  domains: PartnerToolDomain[]
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Domains whose trigger words appear in the given text. */
export function matchDomains(text: string): PartnerToolDomain[] {
  const haystack = text.toLowerCase()
  // "Order more stock" is buying, not a customer's order: no fulfilment tools for it.
  const sales = haystack.replace(/\border (more |some )?stock\b/g, " stock ")
  const hits: PartnerToolDomain[] = []
  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS)) {
    const hit = keywords.some((kw) =>
      new RegExp(`\\b${escapeRe(kw)}\\b`).test(domain === "orders" ? sales : haystack)
    )
    if (hit) hits.push(domain as PartnerToolDomain)
  }
  return hits
}

/**
 * Pick the tools to expose for one ask.
 *
 * `tools` should already be filtered by the write gate — this only narrows
 * further, it never re-admits a tool the surface disabled.
 */
export function selectPartnerToolSlice(
  text: string,
  tools: McpToolDef[]
): ToolSlice {
  const available = new Set(tools.map((t) => t.name))
  const domains = matchDomains(text)
  const wanted = new Set<PartnerToolDomain>([...domains, "core"])

  const names = new Set<string>()
  for (const name of ALWAYS_ON_TOOLS) {
    if (available.has(name)) names.add(name)
  }
  for (const def of tools) {
    const domain = toolDomain(def)
    if (domain && wanted.has(domain)) names.add(def.name)
  }

  return { names: [...names], domains }
}

/** Every tool in a domain (used to widen the slice on request). */
export function toolsInDomains(
  domains: string[],
  tools: McpToolDef[]
): string[] {
  const wanted = new Set(domains)
  return tools.filter((t) => wanted.has(toolDomain(t) ?? "")).map((t) => t.name)
}

/** The escape-hatch tool the model calls to widen its own slice. */
export const LOAD_TOOLS_TOOL_NAME = "load_partner_tools"

/**
 * Domains the model already widened into earlier in THIS conversation.
 *
 * The slice is recomputed per HTTP request from keywords, and the chat route
 * strips tool parts from history — so without this a domain bought with a
 * round trip on turn N is silently gone on turn N+1, and the model has no
 * transcript evidence it ever had it. A follow-up like "now do the same for the
 * other one" would re-pay the widening AND burn one of the step budget.
 *
 * Reads the RAW inbound messages (before the route's text-only normalisation),
 * and only ever returns known selectable domains, so a malformed or
 * adversarial history part can widen nothing it could not widen by asking.
 *
 * The parse is shared with the admin surface via lib/mcp-core; only the domain
 * union and the load-tool name differ.
 */
export function widenedDomainsFromHistory(
  rawMessages: unknown
): PartnerToolDomain[] {
  return sharedWidenedDomainsFromHistory(rawMessages, {
    loadToolName: LOAD_TOOLS_TOOL_NAME,
    selectable: SELECTABLE_DOMAINS,
  })
}

/** The domains a partner can ask to be widened into. */
export const SELECTABLE_DOMAINS: PartnerToolDomain[] = [
  "orders",
  "catalog",
  "storefront",
  "designs",
  "production",
  "inventory",
  "customers",
  "money",
  "people",
]
