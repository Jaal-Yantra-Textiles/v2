/**
 * #2808 — the sidebar fits the partner, through the layout view configuration.
 *
 * Every commerce partner used to get the same long menu. Loomcraft Fabric Studio
 * and Basil Clothing (makers that drop-ship for sellers, no JYT store of
 * their own) saw "Buy handwoven material", Categories, the Web store pages and
 * Customers, none of which they use.
 *
 * This does not remove anything. It adds HIDDEN flags to the sidebar preset,
 * the same `{ widgets }` contract the Customize editor saves, so the apply
 * order stays:
 *
 *   partner's own Customize choice  →  persona preset  →  this fit  →  shown
 *
 * A partner who wants an item back turns it on in Customize. Hidden pages stay
 * reachable by URL and search.
 *
 * It decides from what the partner actually HAS, not from `workspace_type`
 * (that enum mixes "who they are" with "do they sell direct", #2061):
 *
 *  - `sellsDirect`: a JYT storefront is provisioned (Vercel-linked with a
 *    storefront domain). Same test as the backend's `sellsDirect()`.
 *  - `dropshipListed`: listed as a maker that ships for other sellers.
 *
 * Widget ids are nav `to` paths, for groups and sub-items alike. Grouping rows
 * (lib/sidebar-menu) need no entry here: one with nothing left is not drawn.
 */

type WidgetPreset = Record<string, { hidden?: boolean; order?: number }>

type PartnerLike =
  | {
      vercel_linked?: boolean | null
      storefront_domain?: string | null
      dropship_listed?: boolean | null
    }
  | null
  | undefined

export type SidebarSignals = {
  sellsDirect: boolean
  dropshipListed: boolean
}

/** Mirrors the backend's `sellsDirect()` (vercel_linked + storefront_domain). */
export const partnerSellsDirect = (partner: PartnerLike): boolean =>
  partner?.vercel_linked === true && Boolean(partner?.storefront_domain)

export const sidebarSignals = (partner: PartnerLike): SidebarSignals => ({
  sellsDirect: partnerSellsDirect(partner),
  dropshipListed: partner?.dropship_listed === true,
})

/** Groups and sub-items that only make sense with your own JYT store. */
export const STORE_WIDGET_IDS = [
  "/customers",
  // What you give the customers of your own store.
  "/promotions",
  "/campaigns",
  "/store-credits",
  "/content",
  "/categories",
  "/collections",
  "/product-types",
  // Buying material to make and sell your own products.
  "/orders/purchases",
  // Finding makers to ship YOUR store's products.
  "/products/dropship-makers",
] as const

/** Sub-items that only make sense for a maker who ships for sellers. */
export const DROPSHIP_WIDGET_IDS = [
  "/orders/ship-for-sellers",
  "/products/made-by-you",
] as const

/** Hidden flags for what this partner has no use for. */
export const contextualSidebarPreset = (signals: SidebarSignals): WidgetPreset => {
  const preset: WidgetPreset = {}
  if (!signals.sellsDirect) {
    for (const id of STORE_WIDGET_IDS) preset[id] = { hidden: true }
  }
  if (!signals.dropshipListed) {
    for (const id of DROPSHIP_WIDGET_IDS) preset[id] = { hidden: true }
  }
  return preset
}

/**
 * Lay the persona preset over the contextual one: a persona's own entry for an
 * id wins (it was chosen on purpose for that persona).
 */
export const mergePresets = (
  contextual: WidgetPreset,
  persona: WidgetPreset
): WidgetPreset => {
  const out: WidgetPreset = { ...contextual }
  for (const [id, entry] of Object.entries(persona)) {
    out[id] = { ...(out[id] ?? {}), ...entry }
  }
  return out
}
