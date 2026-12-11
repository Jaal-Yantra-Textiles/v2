/**
 * PURE: the only order-change fields a partner may write through
 * `POST /partners/orders/changes/:id`.
 *
 * Mirrors Medusa's own `POST /admin/order-changes/:id`, which accepts only
 * `carry_over_promotions` — the one field partner-ui sends. Passing the raw
 * body to `updateOrderChanges` let a caller rewrite `order_id`, `status`,
 * `confirmed_by`, ... on a change (2026-12-11 audit).
 */
export const pickOrderChangeUpdate = (
  body: unknown
): { carry_over_promotions?: boolean } => {
  const out: { carry_over_promotions?: boolean } = {}
  const raw = (body ?? {}) as Record<string, unknown>
  if (typeof raw.carry_over_promotions === "boolean") {
    out.carry_over_promotions = raw.carry_over_promotions
  }
  return out
}
