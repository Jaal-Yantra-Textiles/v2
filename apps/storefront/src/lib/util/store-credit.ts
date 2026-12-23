/**
 * Store credit: the pure half. What the checkout block shows for a given
 * answer from the backend, and what the account page lists.
 *
 * The backend decides everything that matters (which credit works in which
 * store, how much may go on a cart). Nothing here re-derives those rules: it
 * only turns `GET /store/carts/:id/credits` and `GET /store/credits` into
 * something a component can render without thinking.
 *
 * Amounts are major units (500 = ₹500), as everywhere in Medusa v2.
 */

export type CreditScope = "network" | "partner"

export type CartCredit = {
  id: string
  scope: CreditScope | string
  store_name: string | null
  currency_code: string
  amount: number
  remaining: number
  expires_at: string | null
  status: string
  usable: boolean
  reason: string | null
  message: string | null
}

/** `store_credit` from `GET|POST|DELETE /store/carts/:id/credits`. */
export type CartCreditView = {
  cart_id: string
  currency_code: string
  cart_is_yours: boolean
  store: {
    partner_id: string | null
    name: string | null
    accepts_network_credit: boolean
  }
  /** The cart total before any store credit. */
  to_pay: number
  applied_total: number
  applied: Array<{ credit_id: string; scope: string; amount: number }>
  /** What is still to pay after the credit on the cart. */
  total_after_credit: number
  available_total: number
  /** The most that can go on this cart. */
  max_applicable: number
  credits: CartCredit[]
}

/** One row of `store_credits` from `GET /store/credits`. */
export type AccountCredit = {
  id: string
  scope: CreditScope | string
  store_name: string | null
  store_url: string | null
  currency_code: string
  amount: number
  remaining: number
  status: string
  note: string | null
  expires_at: string | null
  created_at: string | null
}

export type CreditBalance = {
  currency_code: string
  network: number
  partner_stores: number
}

export type AccountCredits = {
  store_credits: AccountCredit[]
  balances: CreditBalance[]
}

const n = (v: unknown) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100

/** Where a credit can be spent, in words. */
export const creditWhere = (credit: {
  scope: string
  store_name?: string | null
}): string =>
  credit.scope === "partner"
    ? credit.store_name?.trim() || "One partner store"
    : "Any JYT store"

export type CreditBlockState =
  /** Nothing to show: signed in, and no credit that concerns this cart. */
  | { kind: "hidden" }
  /** Signed out: one line that sends the shopper to sign in. */
  | { kind: "sign_in" }
  | {
      kind: "credit"
      currency_code: string
      /** Credit usable in this store, in total. */
      available: number
      /** The most that can go on this order. 0 = nothing can be applied. */
      max: number
      /** On the order now. 0 = none. */
      applied: number
      /** Left to pay after the applied credit. */
      left_to_pay: number
      can_apply: boolean
      /** Credit the shopper holds that does not work here, with the backend's reason. */
      unusable: Array<{ id: string; where: string; remaining: number; message: string }>
    }

/**
 * PURE: what the checkout block shows.
 *
 *   - signed out                      -> the sign-in line
 *   - no answer (the lookup failed)   -> nothing; a checkout must not break on it
 *   - no credit at all                -> nothing
 *   - otherwise                       -> the block, with whatever is usable,
 *                                        applied, and refused
 */
export function creditBlockState(
  view: CartCreditView | null | undefined,
  signedIn: boolean
): CreditBlockState {
  if (!signedIn) return { kind: "sign_in" }
  if (!view) return { kind: "hidden" }

  const credits = Array.isArray(view.credits) ? view.credits : []
  const applied = round2(n(view.applied_total))
  if (!credits.length && !(applied > 0)) return { kind: "hidden" }

  const max = round2(Math.max(0, n(view.max_applicable)))
  return {
    kind: "credit",
    currency_code: view.currency_code,
    available: round2(n(view.available_total)),
    max,
    applied,
    left_to_pay: round2(Math.max(0, n(view.total_after_credit))),
    can_apply: max > 0,
    unusable: credits
      .filter((c) => !c.usable)
      .map((c) => ({
        id: c.id,
        where: creditWhere(c),
        remaining: round2(n(c.remaining)),
        message: c.message?.trim() || "This credit cannot be used here.",
      })),
  }
}

export type CreditAmountInput =
  /** Blank: use as much as the order allows. */
  | { ok: true; amount: null }
  | { ok: true; amount: number }
  | { ok: false; error: string }

/**
 * PURE: read the "smaller amount" field. Blank means "as much as possible"
 * (the backend's default when `amount` is omitted). Anything else must be a
 * number above 0 and no more than `max`.
 */
export function parseCreditAmount(raw: string, max: number): CreditAmountInput {
  const text = String(raw ?? "").trim().replace(/,/g, "")
  if (!text) return { ok: true, amount: null }
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return { ok: false, error: "Enter an amount, like 250 or 250.50." }
  }
  const amount = round2(Number(text))
  if (!(amount > 0)) return { ok: false, error: "Enter an amount above 0." }
  if (amount > round2(max) + 0.005) {
    return { ok: false, error: "That is more than you can use on this order." }
  }
  return { ok: true, amount }
}

/**
 * PURE: the store credit on a cart or order, read from Medusa's own totals.
 *
 * 🔑 `total` ALREADY has the credit taken off (a credit line lowers the cart
 * total in core). So the summary shows this as a line and prints `total`
 * unchanged. Subtracting it from `total` again would take it off twice.
 */
export const creditOnTotals = (totals: {
  credit_line_total?: number | null
} | null | undefined): number => round2(Math.max(0, n(totals?.credit_line_total)))

/**
 * PURE: the order is fully covered by store credit, so there is nothing to
 * pay and no payment method to choose. Only true when credit is what brought
 * it to zero: a cart that is free for another reason keeps its normal flow.
 */
export const coveredByCredit = (cart: {
  total?: number | null
  credit_line_total?: number | null
} | null | undefined): boolean =>
  !!cart && creditOnTotals(cart) > 0 && round2(n(cart.total)) <= 0

export type AccountCreditRow = {
  id: string
  where: string
  /** The partner store's address for a partner credit; null for network credit. */
  url: string | null
  currency_code: string
  amount: number
  remaining: number
  /** `active` credit can still be spent. */
  active: boolean
  /** Short word for a credit that cannot be spent any more; null when active. */
  state: string | null
  expires_at: string | null
  note: string | null
}

const STATE_WORD: Record<string, string> = {
  spent: "Used up",
  expired: "Expired",
  voided: "Cancelled",
}

/** PURE: the account page's rows, usable credit first, newest first within each. */
export function accountCreditRows(
  credits: AccountCredit[] | null | undefined
): AccountCreditRow[] {
  const rows = (credits ?? []).map((c) => {
    const active = c.status === "active"
    const url = c.scope === "partner" && c.store_url && /^https:\/\//.test(c.store_url) ? c.store_url : null
    return {
      id: c.id,
      where: creditWhere(c),
      url,
      currency_code: c.currency_code,
      amount: round2(n(c.amount)),
      remaining: active ? round2(n(c.remaining)) : 0,
      active,
      state: active ? null : STATE_WORD[c.status] ?? "Not usable",
      expires_at: c.expires_at ?? null,
      note: c.note?.trim() || null,
      created_at: String(c.created_at ?? ""),
    }
  })
  rows.sort(
    (a, b) =>
      Number(b.active) - Number(a.active) ||
      b.created_at.localeCompare(a.created_at)
  )
  return rows.map(({ created_at: _created, ...row }) => row)
}

/** PURE: balances worth showing (anything above zero), one per currency. */
export function accountCreditTotals(
  balances: CreditBalance[] | null | undefined
): Array<{ currency_code: string; network: number; partner_stores: number; total: number }> {
  return (balances ?? [])
    .map((b) => {
      const network = round2(n(b.network))
      const partner_stores = round2(n(b.partner_stores))
      return {
        currency_code: b.currency_code,
        network,
        partner_stores,
        total: round2(network + partner_stores),
      }
    })
    .filter((b) => b.total > 0)
}

/** PURE: an expiry date in words, or null when there is none or it is unreadable. */
export function creditExpiryText(
  expiresAt: string | null | undefined,
  locale = "en-GB"
): string | null {
  if (!expiresAt) return null
  const d = new Date(expiresAt)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
}
