/**
 * #2942 — ONE rule set for every contextual screen: the Orders tabs, the
 * Create-order choices, dashboard cards and design-page sections. The iOS and
 * Android apps follow the same table.
 *
 * Founder (2026-12-19): decide from what the partner actually does (read by
 * the server from its records: GET /partners/role-signals), never from
 * `workspace_type`. A partner can be several things at once. Anything hidden
 * stays reachable through "Show all".
 *
 * Founder-approved table (2026-12-20):
 *
 *   Orders tab        shown to
 *   All, Inventory    everyone
 *   Design            producer or maker (or has design work)
 *   Ship for sellers  drop-ship maker
 *   Quotes            maker or own store
 *   Buying requests   producer or maker
 *
 *   Create order →    shown to
 *   Inventory order   producer or own store
 *   Quote             maker or own store
 *   Draft order       own store
 *   New design        whoever sees the Design tab (#2943: designs live
 *                     inside Orders › Design now)
 */

export type PartnerRoleSignals = {
  producer: boolean
  maker: boolean
  sells_direct: boolean
  dropship_listed: boolean
  has_design_work: boolean
}

export type OrdersTab =
  | "all"
  | "design"
  | "inventory"
  | "ship-for-sellers"
  | "quotes"
  | "buying-requests"

export const ORDERS_TABS: OrdersTab[] = [
  "all",
  "design",
  "inventory",
  "ship-for-sellers",
  "quotes",
  "buying-requests",
]

export type CreateOrderChoice = "inventory" | "quote" | "draft" | "design"

export const CREATE_ORDER_CHOICES: CreateOrderChoice[] = ["inventory", "quote", "draft", "design"]

/**
 * A partner who has done nothing yet: not a producer, not a maker, no store,
 * no design work. They see everything, since starting a design or buying
 * material is how a partner GETS a role. (`dropship_listed` is a listing
 * flag that new partners have by default, so it is not activity.)
 */
export const isNewPartner = (s: PartnerRoleSignals): boolean =>
  !s.producer && !s.maker && !s.sells_direct && !s.has_design_work

/** Does this tab fit the partner? Unknown signals (still loading) show everything. */
export const ordersTabFits = (
  tab: OrdersTab,
  s: PartnerRoleSignals | null | undefined
): boolean => {
  if (!s || isNewPartner(s)) return true
  switch (tab) {
    case "all":
    case "inventory":
      return true
    case "design":
      return s.producer || s.maker || s.has_design_work
    case "ship-for-sellers":
      return s.dropship_listed
    case "quotes":
      return s.maker || s.sells_direct
    case "buying-requests":
      return s.producer || s.maker
  }
}

export const createChoiceFits = (
  choice: CreateOrderChoice,
  s: PartnerRoleSignals | null | undefined
): boolean => {
  if (!s || isNewPartner(s)) return true
  switch (choice) {
    case "inventory":
      return s.producer || s.sells_direct
    case "quote":
      return s.maker || s.sells_direct
    case "draft":
      return s.sells_direct
    case "design":
      return ordersTabFits("design", s)
  }
}

/**
 * The tabs to show: the ones that fit, or all of them under "Show all". The
 * tab the partner is on always stays, so a link to a hidden tab still works.
 */
export const visibleOrdersTabs = (
  s: PartnerRoleSignals | null | undefined,
  opts: { showAll?: boolean; current?: OrdersTab } = {}
): OrdersTab[] =>
  ORDERS_TABS.filter(
    (t) => opts.showAll || t === opts.current || ordersTabFits(t, s)
  )

export const visibleCreateChoices = (
  s: PartnerRoleSignals | null | undefined,
  opts: { showAll?: boolean } = {}
): CreateOrderChoice[] =>
  CREATE_ORDER_CHOICES.filter((c) => opts.showAll || createChoiceFits(c, s))

/** True when "Show all" would reveal something. */
export const hasHiddenOrdersTabs = (s: PartnerRoleSignals | null | undefined): boolean =>
  ORDERS_TABS.some((t) => !ordersTabFits(t, s)) ||
  CREATE_ORDER_CHOICES.some((c) => !createChoiceFits(c, s))
