/**
 * Scoped store credit: the rules, with no database in sight.
 *
 * Founder, 2026-12-23:
 *   - PARTNER credit: a partner gives it to a customer of their store. It can
 *     be spent only in that partner's store, and the partner pays for it (it
 *     comes off what they earn on the order).
 *   - NETWORK credit: JYT gives it. It can be spent on JYT's own stores and in
 *     every partner store that has not switched it off. JYT pays for it: the
 *     partner is paid in full and JYT's fee is worked out on the full order.
 *
 * A grant's scope and who pays are decided ONCE, here (`planGrant`), and the
 * database refuses a row where they disagree.
 */

export const CREDIT_SCOPES = ["network", "partner"] as const
export type CreditScope = (typeof CREDIT_SCOPES)[number]
export type CreditFunder = "jyt" | "partner"

/** Currencies credit can be given in. A credit only ever works on a cart in its own currency. */
export const CREDIT_CURRENCIES = ["inr"] as const

/** The cart credit line kind the loyalty plugin debits when the order completes. */
export const STORE_CREDIT_LINE_REFERENCE = "store-credit"

const num = (v: unknown) => {
  const raw = v && typeof v === "object" && "value" in (v as any) ? (v as any).value : v
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export type GrantLike = {
  id: string
  customer_id: string
  customer_email: string
  currency_code: string
  scope: CreditScope
  partner_id: string | null
  funded_by: CreditFunder
  account_id: string
  expires_at?: string | Date | null
  voided_at?: string | Date | null
  created_at?: string | Date | null
}

/** The store a cart is in. `null` = one of JYT's own stores. */
export type CreditStore = { partnerId: string; acceptsNetworkCredit: boolean; name?: string | null } | null

// ───────────────────────────── giving ─────────────────────────────

export type PlanGrantInput = {
  amount: unknown
  currency_code?: string | null
  scope: CreditScope
  partner_id?: string | null
  expires_at?: string | Date | null
  now?: Date
}

export type GrantPlan =
  | {
      ok: true
      amount: number
      currency_code: string
      scope: CreditScope
      partner_id: string | null
      funded_by: CreditFunder
      expires_at: Date | null
    }
  | { ok: false; reason: string }

/** PURE — who pays for a credit of this scope. There is no other combination. */
export const funderOf = (scope: CreditScope): CreditFunder => (scope === "partner" ? "partner" : "jyt")

/** PURE — check a credit before it is given, and fix who pays for it. */
export function planGrant(input: PlanGrantInput): GrantPlan {
  const amount = round2(num(input.amount))
  if (!(amount > 0)) return { ok: false, reason: "The credit must be more than 0." }

  const currency = String(input.currency_code || "inr").trim().toLowerCase()
  if (!(CREDIT_CURRENCIES as readonly string[]).includes(currency)) {
    return {
      ok: false,
      reason: `Store credit can only be given in ${CREDIT_CURRENCIES.join(", ").toUpperCase()} for now.`,
    }
  }

  if (!(CREDIT_SCOPES as readonly string[]).includes(input.scope)) {
    return { ok: false, reason: "The credit must be for the network or for one partner's store." }
  }
  const partnerId = String(input.partner_id ?? "").trim() || null
  if (input.scope === "partner" && !partnerId) {
    return { ok: false, reason: "A partner credit needs the partner whose store it is for." }
  }
  if (input.scope === "network" && partnerId) {
    return { ok: false, reason: "A network credit is not tied to one partner. Use a partner credit for that." }
  }

  let expiresAt: Date | null = null
  if (input.expires_at != null && input.expires_at !== "") {
    expiresAt = new Date(input.expires_at)
    if (Number.isNaN(expiresAt.getTime())) return { ok: false, reason: "The expiry date is not a date." }
    if (expiresAt.getTime() <= (input.now ?? new Date()).getTime()) {
      return { ok: false, reason: "The expiry date is already past." }
    }
  }

  return {
    ok: true,
    amount,
    currency_code: currency,
    scope: input.scope,
    partner_id: input.scope === "partner" ? partnerId : null,
    funded_by: funderOf(input.scope),
    expires_at: expiresAt,
  }
}

// ───────────────────────────── spending ─────────────────────────────

export type CreditRefusal =
  | "voided"
  | "expired"
  | "spent"
  | "currency"
  | "other_store"
  | "store_opted_out"

export const REFUSAL_MESSAGE: Record<CreditRefusal, string> = {
  voided: "This credit was cancelled.",
  expired: "This credit has expired.",
  spent: "This credit has been used up.",
  currency: "This credit is in a different currency from this order.",
  other_store: "This credit is for a different store.",
  store_opted_out: "This store does not accept JYT credit.",
}

export type CreditStatus = "active" | "spent" | "expired" | "voided"

/** PURE — where a grant stands, whatever store it is looked at from. */
export function grantStatus(grant: Pick<GrantLike, "expires_at" | "voided_at">, remaining: number, now = new Date()): CreditStatus {
  if (grant.voided_at) return "voided"
  if (grant.expires_at && new Date(grant.expires_at).getTime() <= now.getTime()) return "expired"
  if (!(round2(remaining) > 0)) return "spent"
  return "active"
}

/**
 * PURE — may this credit be used on a cart in this store, in this currency.
 *
 *   - a partner credit works ONLY in the store of the partner who gave it;
 *   - a network credit works in JYT's own stores, and in a partner's store
 *     unless that partner switched it off;
 *   - never across currencies, never once expired, voided or used up.
 */
export function creditUsability(
  grant: GrantLike,
  remaining: number,
  cart: { currency_code?: string | null; store: CreditStore },
  now = new Date()
): { usable: true } | { usable: false; reason: CreditRefusal; message: string } {
  const no = (reason: CreditRefusal) => ({ usable: false as const, reason, message: REFUSAL_MESSAGE[reason] })

  const status = grantStatus(grant, remaining, now)
  if (status !== "active") return no(status)

  if (String(grant.currency_code).toLowerCase() !== String(cart.currency_code ?? "").toLowerCase()) {
    return no("currency")
  }

  if (grant.scope === "partner") {
    if (!cart.store || !grant.partner_id || cart.store.partnerId !== grant.partner_id) return no("other_store")
    return { usable: true }
  }

  if (cart.store && cart.store.acceptsNetworkCredit !== true) return no("store_opted_out")
  return { usable: true }
}

/**
 * PURE — is this grant the signed-in customer's. Either it was given to their
 * customer row, or to the address they PROVED by an emailed code (a customer
 * who signs in for the first time gets a new row; a typed, unproven address
 * never counts).
 */
export function grantBelongsTo(
  grant: Pick<GrantLike, "customer_id" | "customer_email">,
  who: { customerId: string | null | undefined; verifiedEmail?: string | null }
): boolean {
  if (who.customerId && grant.customer_id === who.customerId) return true
  const email = String(who.verifiedEmail ?? "").trim().toLowerCase()
  return !!email && String(grant.customer_email ?? "").trim().toLowerCase() === email
}

export type CreditAllocation = { grant_id: string; account_id: string; amount: number }

const time = (d: unknown, fallback: number) => {
  if (!d) return fallback
  const t = new Date(d as any).getTime()
  return Number.isNaN(t) ? fallback : t
}

/**
 * PURE — split what the customer wants to use across their usable credits.
 *
 * Order: the partner's own credit first (it works nowhere else), then the one
 * that expires soonest, then the oldest. `toPay` is the cart total before any
 * of these credits. With no `requested` amount, as much as possible is used.
 */
export function allocateCredit(
  usable: Array<{ grant: GrantLike; remaining: number }>,
  toPay: number,
  requested?: number | null
): { ok: true; lines: CreditAllocation[]; applied: number } | { ok: false; reason: string } {
  const available = round2(usable.reduce((t, u) => t + Math.max(0, round2(u.remaining)), 0))
  const ceiling = round2(Math.min(available, Math.max(0, round2(toPay))))

  let want = ceiling
  if (requested != null) {
    want = round2(num(requested))
    if (!(want > 0)) return { ok: false, reason: "The credit to use must be more than 0." }
    if (want > ceiling) {
      return {
        ok: false,
        reason:
          available < want
            ? `Only ${available} of credit can be used here.`
            : `The order comes to ${round2(toPay)}, so at most ${ceiling} of credit can be used.`,
      }
    }
  }

  const ordered = [...usable].sort((a, b) => {
    if (a.grant.scope !== b.grant.scope) return a.grant.scope === "partner" ? -1 : 1
    const ea = time(a.grant.expires_at, Number.POSITIVE_INFINITY)
    const eb = time(b.grant.expires_at, Number.POSITIVE_INFINITY)
    if (ea !== eb) return ea - eb
    return time(a.grant.created_at, 0) - time(b.grant.created_at, 0)
  })

  const lines: CreditAllocation[] = []
  let left = want
  for (const u of ordered) {
    if (!(left > 0)) break
    const take = round2(Math.min(left, Math.max(0, round2(u.remaining))))
    if (!(take > 0)) continue
    lines.push({ grant_id: u.grant.id, account_id: u.grant.account_id, amount: take })
    left = round2(left - take)
  }
  return { ok: true, lines, applied: round2(want - left) }
}

// ───────────────────────────── who pays, after the order ─────────────────────────────

export type RedemptionPlan = {
  grant_id: string
  amount: number
  scope: CreditScope
  funded_by: CreditFunder
  grant_partner_id: string | null
  store_partner_id: string | null
  collected_by: "jyt" | "seller"
  jyt_owes_partner_amount: number
}

/**
 * PURE — the redemption rows for one order: one per grant whose account a
 * store-credit line on the order names. Lines that name no grant (a gift card,
 * the plugin's own per-customer balance) are not ours and are left out.
 *
 * `jyt_owes_partner_amount`: JYT's credit, spent in a partner's store whose
 * payment went into the PARTNER's own account. The buyer paid the partner the
 * order less the credit, so JYT owes the partner the credit.
 */
export function redemptionsForOrder(
  creditLines: Array<{ reference?: string | null; reference_id?: string | null; amount?: unknown }>,
  grantsByAccount: Map<string, GrantLike>,
  ctx: { storePartnerId: string | null; collectedBy: "jyt" | "seller" }
): RedemptionPlan[] {
  const byGrant = new Map<string, RedemptionPlan>()
  for (const line of creditLines || []) {
    if (line?.reference !== STORE_CREDIT_LINE_REFERENCE || !line.reference_id) continue
    const grant = grantsByAccount.get(String(line.reference_id))
    if (!grant) continue
    const amount = round2(num(line.amount))
    if (!(amount > 0)) continue
    const row = byGrant.get(grant.id) ?? {
      grant_id: grant.id,
      amount: 0,
      scope: grant.scope,
      funded_by: grant.funded_by,
      grant_partner_id: grant.partner_id ?? null,
      store_partner_id: ctx.storePartnerId,
      collected_by: ctx.collectedBy,
      jyt_owes_partner_amount: 0,
    }
    row.amount = round2(row.amount + amount)
    row.jyt_owes_partner_amount =
      grant.funded_by === "jyt" && ctx.storePartnerId && ctx.collectedBy === "seller" ? row.amount : 0
    byGrant.set(grant.id, row)
  }
  return [...byGrant.values()]
}

export type OrderCreditUse = {
  /** JYT's credit spent on the order (order currency). */
  jyt_funded: number
  /** The store partner's own credit spent on the order. */
  partner_funded: number
  /** What JYT owes the store partner because the partner collected the payment. */
  jyt_owes_partner: number
}

export const NO_CREDIT_USE: OrderCreditUse = { jyt_funded: 0, partner_funded: 0, jyt_owes_partner: 0 }

/** PURE — fold an order's redemption rows into the three figures the payout code needs. */
export function foldCreditUse(
  rows: Array<{ amount?: unknown; funded_by?: string | null; jyt_owes_partner_amount?: unknown; restored_amount?: unknown }>
): OrderCreditUse {
  let jyt = 0
  let partner = 0
  let owed = 0
  for (const r of rows || []) {
    const amount = num(r?.amount)
    if (r?.funded_by === "partner") partner += amount
    else jyt += amount
    owed += num(r?.jyt_owes_partner_amount)
  }
  return { jyt_funded: round2(jyt), partner_funded: round2(partner), jyt_owes_partner: round2(owed) }
}

/**
 * PURE — the order value JYT's fee is worked out on.
 *
 * An order's `total` is what the buyer paid after credit. JYT's own credit is
 * JYT's money, so it goes back in: the fee is on the full order. A partner's
 * credit stays out, exactly like a partner's coupon: the partner gave that
 * money away, and JYT takes no fee on it.
 */
export const feeBaseFor = (orderTotal: unknown, use: Pick<OrderCreditUse, "jyt_funded">): number =>
  round2(num(orderTotal) + Math.max(0, num(use?.jyt_funded)))
