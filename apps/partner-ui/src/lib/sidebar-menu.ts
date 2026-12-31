/**
 * How the main sidebar turns its list of routes plus the partner's saved
 * Customize choices into what is drawn. Pure: no React, no translation.
 *
 * Two kinds of group:
 *
 *  - a group with a page of its own (Products, Orders, Web store): its widget
 *    id is that page's address, as it always was;
 *  - a grouping row (Stock & buying, Media, Customers): its widget id is
 *    `group:…`, so it can never collide with a page a partner already has a
 *    saved choice for. Its header links to `to` when that page is showing,
 *    else to the first item that is.
 */

export const STOCK_GROUP_ID = "group:stock-buying"
export const MEDIA_GROUP_ID = "group:media"
export const CUSTOMERS_GROUP_ID = "group:customers"

export type MenuItem = { label: string; to: string }

export type MenuRoute = {
  /** Widget id in the saved settings. Defaults to `to`. */
  id?: string
  label: string
  to: string
  /**
   * The name of the group's own page in Customize ("All customers"). Set on a
   * grouping row whose `to` is a page that is not one of its items, so that
   * page can be hidden apart from the rest of the group.
   */
  ownPageLabel?: string
  items?: MenuItem[]
}

type Widgets = Record<string, { hidden?: boolean; order?: number; section?: string }>

export const menuId = (route: Pick<MenuRoute, "id" | "to">): string => route.id ?? route.to

const isGroupingRow = (route: MenuRoute) => !!route.id && route.id !== route.to

/**
 * A saved arrangement from before the menu was regrouped has no entry for the
 * new groups. Give each the place (and, for stock, the visibility) of the row
 * its items came from. Once Customize saves again the groups have entries of
 * their own and this does nothing.
 */
export const carryOverSidebar = <T extends Widgets>(widgets: T): T => {
  const out: Widgets = { ...widgets }
  const products = widgets["/products"]
  // Stock and buying were sub-items of Products: hiding Products hid them too.
  if (!out[STOCK_GROUP_ID] && products) {
    out[STOCK_GROUP_ID] = {
      ...(products.hidden !== undefined && { hidden: products.hidden }),
      ...(products.order !== undefined && { order: products.order + 0.5 }),
    }
  }
  // These two took the place of one top-level row. That row's hidden flag
  // stays on the row itself, now an item: hiding Shared folders must not hide
  // All media, and hiding Customers never hid Coupons.
  if (!out[MEDIA_GROUP_ID] && widgets["/shared-folders"]?.order !== undefined) {
    out[MEDIA_GROUP_ID] = { order: widgets["/shared-folders"].order }
  }
  if (!out[CUSTOMERS_GROUP_ID] && widgets["/customers"]?.order !== undefined) {
    out[CUSTOMERS_GROUP_ID] = { order: widgets["/customers"].order }
  }
  // Coupons and Store credit sit under Customers and now start hidden with it.
  // Someone who chose to see Customers before they had a choice of their own
  // keeps seeing them.
  // Campaigns came after Coupons and are only of use with them: until it has a
  // choice of its own, it is shown or hidden with Coupons.
  const coupons = widgets["/promotions"]?.hidden
  if (coupons !== undefined) out["/campaigns"] = { hidden: coupons, ...out["/campaigns"] }
  if (widgets["/customers"]?.hidden === false) {
    for (const id of ["/promotions", "/campaigns", "/store-credits"]) {
      out[id] = { hidden: false, ...out[id] }
    }
  }
  return out as T
}

/**
 * The rows to draw: saved order, hidden rows and items left out. A grouping
 * row with nothing left is left out; one with a single item left is drawn as
 * that item, not as a group of one.
 */
export const visibleMenu = <R extends MenuRoute>(
  routes: R[],
  widgets: Widgets,
  preset: Widgets
): R[] => {
  const hidden = (id: string) => widgets[id]?.hidden ?? preset[id]?.hidden ?? false
  return routes
    .map((route, index) => ({
      route,
      order: widgets[menuId(route)]?.order ?? preset[menuId(route)]?.order ?? index,
    }))
    .filter(({ route }) => !hidden(menuId(route)))
    .sort((a, b) => a.order - b.order)
    .flatMap(({ route }): R[] => {
      if (!route.items) return [route]
      const items = route.items.filter((item) => !hidden(item.to))
      if (!isGroupingRow(route)) return [{ ...route, items }]

      const ownPage = !!route.ownPageLabel && !hidden(route.to)
      if (ownPage) return [{ ...route, items }]
      if (!items.length) return []
      if (items.length === 1) return [{ ...route, ...items[0], items: undefined }]
      return [{ ...route, to: items[0].to, items }]
    })
}

/** What Customize lists under a row: its items, and its own page if named. */
export const customizeChildren = (route: MenuRoute): Array<{ id: string; label: string }> | undefined =>
  route.items && [
    ...(route.ownPageLabel ? [{ id: route.to, label: route.ownPageLabel }] : []),
    ...route.items.map((i) => ({ id: i.to, label: i.label })),
  ]

const covers = (to: string, pathname: string) =>
  to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`)

/**
 * The one menu address the current page belongs to: the longest that covers
 * it. /orders/purchases is Buy handwoven material, not Orders; /products/x is
 * Products. Looks at hidden rows too, so a page whose item is hidden does not
 * light up some other group.
 */
export const activeMenuPath = (routes: MenuRoute[], pathname: string): string | null =>
  routes
    .flatMap((r) => [r.to, ...(r.items ?? []).map((i) => i.to)])
    .filter((to) => covers(to, pathname))
    .sort((a, b) => b.length - a.length)[0] ?? null
