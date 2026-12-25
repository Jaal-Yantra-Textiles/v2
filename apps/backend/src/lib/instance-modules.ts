/**
 * #343 / #3063 experiment: which of our modules a store instance leaves out.
 *
 * `instance-profile.ts` switches network work OFF but keeps every module
 * loaded. This goes one step further: on a store instance the modules below
 * are not registered at all, so they cost no memory, no database pool and no
 * migrations. JYT itself (`full`) is untouched.
 *
 * Names are folder names under `src/modules`. Two things read this list:
 *   - `medusa-config*.ts` drops the matching entries (`withoutOffModules`).
 *   - each link file that touches one of them skips itself (`linkOff`),
 *     because `defineLink` throws at boot when either side is not loaded.
 *
 * `JYT_STORE_KEEP_MODULES=a,b` puts modules back without a rebuild, for
 * finding out which one a broken screen needs.
 *
 * No imports on purpose: the Medusa config loads this file.
 */
export const STORE_OFF_MODULES: readonly string[] = [
  "ad-planning",
  "admin-assistant",
  "agreement-responses",
  "agreements",
  "aivtwo",
  "assistant-context-cache",
  "audience",
  "census",
  "company",
  "consumption_log",
  "crm",
  "design_inquiry",
  "designer-invite",
  "designs",
  "email_engagement",
  "energy_rates",
  "etsysync",
  "external_stores",
  "fullfilled_orders",
  "google_merchant",
  "hang_tag_settings",
  "inbound_emails",
  "internal_payments",
  "inventory_orders",
  "investor",
  "location_ownership",
  "marketing",
  "messaging",
  "notes",
  "ops_audit",
  "order-approval",
  "partner-assistant",
  "partner-quote",
  "partner_capability",
  "payment_reports",
  "payment_submissions",
  "personproperty",
  "persontype",
  "platform-cost-config",
  "production_policy",
  "production_runs",
  "raw_material",
  "stats",
  "storefront-design-assistant",
  "tasks",
  "textile-analysis",
  "visual_flows",
  "work_orders",
]

const isStore = (): boolean => process.env.JYT_INSTANCE_PROFILE === "store"

/** The modules left out right now. Empty on JYT itself. */
export function offModules(): Set<string> {
  if (!isStore()) return new Set()
  const keep = new Set(
    (process.env.JYT_STORE_KEEP_MODULES || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  )
  return new Set(STORE_OFF_MODULES.filter((m) => !keep.has(m)))
}

export function isModuleOff(folder: string): boolean {
  return offModules().has(folder)
}

/** True when a link touching any of these module folders must skip itself. */
export function linkOff(...folders: string[]): boolean {
  const off = offModules()
  return folders.some((f) => off.has(f))
}

/**
 * Providers (payment, courier, email) a store instance leaves out, by their
 * `id` in the config. Stripe stays: JYT can offer it to a seller who sells
 * abroad. `JYT_STORE_KEEP_PROVIDERS=a,b` puts providers back, for a shop whose
 * saved shipping option or payment setting already points at one.
 */
export const STORE_OFF_PROVIDERS: readonly string[] = [
  "mailjet",
  "maileroo",
  "btc",
  "packlink",
  "shiprocket",
  "bluedart",
  "dhl-express",
  "ups",
  "fedex",
  "auspost",
  "shipglobal",
]

/** Plugins a store instance leaves out (marketplace sync is JYT's business). */
export const STORE_OFF_PLUGINS: readonly string[] = [
  "@jytextiles/medusa-plugin-etsy-sync",
  "@jytextiles/medusa-plugin-faire-store-sync",
]

const envList = (name: string): Set<string> =>
  new Set(
    (process.env[name] || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  )

export function offProviders(): Set<string> {
  if (!isStore()) return new Set()
  const keep = envList("JYT_STORE_KEEP_PROVIDERS")
  return new Set(STORE_OFF_PROVIDERS.filter((p) => !keep.has(p)))
}

const MODULE_PATH = /^\.\/src\/modules\/([^/]+)$/

/**
 * Drop the left-out modules from a config `modules` list, and the left-out
 * providers from any module that lists `options.providers`.
 */
export function withoutOffModules<T>(modules: T[]): T[] {
  const off = offModules()
  if (!off.size) return modules
  const offIds = offProviders()
  return modules
    .filter((entry) => {
      const resolve = (entry as { resolve?: unknown })?.resolve
      if (typeof resolve !== "string") return true
      const match = MODULE_PATH.exec(resolve)
      return !(match && off.has(match[1]))
    })
    .map((entry) => {
      const options = (entry as { options?: { providers?: unknown } })?.options
      if (!options || !Array.isArray(options.providers)) return entry
      const providers = options.providers.filter(
        (p: { id?: unknown }) => !(typeof p?.id === "string" && offIds.has(p.id))
      )
      return { ...entry, options: { ...options, providers } }
    })
}

/** Drop the left-out plugins from a config `plugins` list. */
export function withoutOffPlugins<T>(plugins: T[]): T[] {
  if (!isStore()) return plugins
  const off = new Set(STORE_OFF_PLUGINS)
  return plugins.filter((entry) => {
    const resolve =
      typeof entry === "string" ? entry : (entry as { resolve?: unknown })?.resolve
    return !(typeof resolve === "string" && off.has(resolve))
  })
}

/**
 * What a skipped link file exports. Code reads `link.entryPoint` at import
 * time (`entity: someLink.entryPoint`), so the export cannot be undefined.
 * A query against this name fails loudly, which is what we want: it means a
 * kept code path still needs a module this instance left out.
 */
export const OFF_LINK = Object.freeze({
  entryPoint: "jyt_link_left_out_on_this_instance",
  serviceName: "jyt_link_left_out_on_this_instance",
}) as never
