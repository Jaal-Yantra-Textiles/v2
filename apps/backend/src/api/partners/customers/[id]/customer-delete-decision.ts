/**
 * PURE: after a partner removes a customer from THEIR store, may the
 * platform-wide customer row itself be deleted?
 *
 * 🔴 Customers are shared rows: `POST /partners/customers` ADOPTS an existing
 * platform customer into a store by link (#1515), so one row can belong to
 * several stores, to our main store (which does not use the store↔customer
 * link), and to a registered account. Before the 2026-12-11 audit the DELETE
 * route dismissed this store's link and then deleted the row outright —
 * erasing another store's (or our own) buyer.
 *
 * Only delete when nobody else can be relying on the row:
 *   - no other store still links it,
 *   - it is not a registered account (the buyer's login),
 *   - it has no orders anywhere.
 * Otherwise the partner's DELETE only removes their store's link.
 */
export const shouldDeletePlatformCustomer = (facts: {
  otherStoreLinks: number
  hasAccount: boolean
  hasOrders: boolean
}): boolean =>
  facts.otherStoreLinks === 0 && !facts.hasAccount && !facts.hasOrders
