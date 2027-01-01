/**
 * The areas and levels of JYT's own roles and permissions.
 *
 * A permission is an AREA plus a LEVEL. A role is a named set of them. This
 * file has no imports on purpose: the guard, the admin screens and the tests
 * all read the same list.
 */

export const ACCESS_AREAS = [
  { id: "orders", label: "Orders & customers", hint: "Orders, returns, exchanges, customers, enquiry forms" },
  { id: "designs", label: "Design orders & quotes", hint: "Designs, design orders, quotes, briefs, estimates" },
  { id: "production", label: "Production runs", hint: "Runs, tasks, dye jobs, work notes" },
  { id: "materials", label: "Materials, inventory & purchases", hint: "Inventory orders, stock, material groups, supplier emails" },
  { id: "partners", label: "Partners & makers", hint: "Partners, people, agreements, census" },
  { id: "money", label: "Money", hint: "Payouts, bills, credits, refunds, tax invoices, partner billing" },
  { id: "shipping", label: "Shipping & couriers", hint: "Labels, courier bookings, rate cards, customs, delivery claims" },
  { id: "products", label: "Products & pricing", hint: "Products, collections, price lists, promotions, media" },
  { id: "storefronts", label: "Storefronts & store setup", hint: "Websites, stores, regions, sales channels, tax" },
  { id: "marketing", label: "Marketing & social", hint: "Ads, social posts, campaigns, audience" },
  { id: "messages", label: "Messages & email", hint: "WhatsApp inbox, email templates, notifications" },
  { id: "ai", label: "AI & assistants", hint: "Assistants, visual flows, AI usage" },
  { id: "company", label: "Company & investors", hint: "Companies, cap tables, funding rounds, investors" },
  { id: "team", label: "Team, roles & keys", hint: "Staff users, invites, roles, API keys, connected apps" },
  { id: "ops", label: "Ops & maintenance", hint: "Maintenance jobs, statistics, workflow runs" },
] as const

export type AccessArea = (typeof ACCESS_AREAS)[number]["id"]

export const ACCESS_AREA_IDS = ACCESS_AREAS.map((a) => a.id) as AccessArea[]

export const isAccessArea = (value: unknown): value is AccessArea =>
  typeof value === "string" && (ACCESS_AREA_IDS as string[]).includes(value)

export const accessAreaLabel = (area: string): string =>
  ACCESS_AREAS.find((a) => a.id === area)?.label ?? "this part of the admin"

/** none < view < manage < approve. */
export const ACCESS_LEVELS = ["none", "view", "manage", "approve"] as const

export type AccessLevel = (typeof ACCESS_LEVELS)[number]

export const ACCESS_LEVEL_LABELS: Record<AccessLevel, string> = {
  none: "No access",
  view: "View",
  manage: "Manage",
  approve: "Approve",
}

export const isAccessLevel = (value: unknown): value is AccessLevel =>
  typeof value === "string" && (ACCESS_LEVELS as readonly string[]).includes(value)

export const accessLevelRank = (level: string | null | undefined): number => {
  const i = (ACCESS_LEVELS as readonly string[]).indexOf(String(level))
  return i === -1 ? 0 : i
}

export const accessLevelAllows = (held: string | null | undefined, needed: AccessLevel): boolean =>
  accessLevelRank(held) >= accessLevelRank(needed)

export type AccessGrid = Record<AccessArea, AccessLevel>

/** A full grid from a partial one: anything missing or misspelt is "none". */
export const completeGrid = (partial: Partial<Record<string, unknown>> | null | undefined): AccessGrid => {
  const grid = {} as AccessGrid
  for (const area of ACCESS_AREA_IDS) {
    const level = partial?.[area]
    grid[area] = isAccessLevel(level) ? level : "none"
  }
  return grid
}

export const gridWith = (level: AccessLevel): AccessGrid =>
  completeGrid(Object.fromEntries(ACCESS_AREA_IDS.map((a) => [a, level])))

/** What `ACCESS_ENFORCE` can say. Anything else reads as the default, "watch". */
export type AccessMode = "off" | "watch" | "on"

export const accessMode = (env: Record<string, string | undefined> = process.env): AccessMode => {
  const raw = String(env.ACCESS_ENFORCE ?? "").trim().toLowerCase()
  return raw === "off" || raw === "on" ? raw : "watch"
}
