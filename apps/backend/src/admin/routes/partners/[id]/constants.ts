/**
 * Fields the partner detail page reads.
 *
 * Both the route loader and `usePartner` must use the SAME list: the query key
 * includes the query object, so a loader that prefetches with a shorter list
 * warms a cache entry the page never reads — every open then shows the
 * skeleton and makes a second request.
 */
export const PARTNER_DETAIL_FIELDS = [
  "*",
  "admins.*",
  "admins.preferred_language",
  "internal_payments.*",
  "internal_payments.paid_to.*",
]
