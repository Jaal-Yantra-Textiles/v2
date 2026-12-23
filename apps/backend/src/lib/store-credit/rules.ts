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

import { formatMoneyFor } from "../../workflows/email/workflows/order-confirmation-email-lib"

export const CREDIT_SCOPES = ["network", "partner"] as const
export type CreditScope = (typeof CREDIT_SCOPES)[number]
export type CreditFunder = "jyt" | "partner"

/** Currencies credit can be given in. A credit only ever works on a cart in its own currency. */
export const CREDIT_CURRENCIES = ["inr"] as const

/** The cart credit line kind the loyalty plugin debits when the order completes. */
export const STORE_CREDIT_LINE_REFERENCE = "store-credit"

/**
 * Credit line references the loyalty plugin acts on. Nobody may write one of
 * these on an ORDER from a request body: a line is not money, the plugin's
 * ledger is, and a hand-written line would only look like a spend.
 */
export const RESERVED_CREDIT_LINE_REFERENCES = ["store-credit", "gift-card"] as const

/** PURE — is this a reference only the checkout itself may write. Case and spacing do not help a caller. */
export const isReservedCreditLineReference = (reference: unknown): boolean =>
  (RESERVED_CREDIT_LINE_REFERENCES as readonly string[]).includes(
    String(reference ?? "")
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, "-")
  )

/** How many credits one partner may give in any 24 hours. Previews do not count. */
export const PARTNER_GIVES_PER_DAY = 30

const num = (v: unknown) => {
  const raw = v && typeof v === "object" && "value" in (v as any) ? (v as any).value : v
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/**
 * An amount as a customer reads it: "₹1,877.71", the same formatter the order
 * emails use. A sentence shown to a customer never carries a bare number.
 * (No currency = a caller with no cart in hand; the plain number then.)
 */
export const creditMoney = (amount: number, currency?: string | null): string =>
  currency ? formatMoneyFor(currency)(round2(amount)) : String(round2(amount))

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

/**
 * The store a cart is in. `null` = one of JYT's own stores.
 *
 * `unclear: true` = the sales channel is shared: its stores do not all belong
 * to one partner (two partners, or a partner's store beside an unlinked one).
 * Nobody can say whose sale it is, so no credit works there: `partnerId` is
 * null and `acceptsNetworkCredit` is false.
 */
export type CreditStore = {
  partnerId: string | null
  acceptsNetworkCredit: boolean
  name?: string | null
  unclear?: boolean
} | null

/**
 * PURE — whose store a sales channel is, for credit. Fails CLOSED.
 *
 *   - no store on the channel, or stores with no partner linked at all: JYT's own (`"jyt"`);
 *   - every store linked to the same single partner: that partner's;
 *   - anything else (two partners, or a partner's store beside an unlinked
 *     one): `"unclear"`. Network credit is not usable there, because the
 *     opt-out and "what JYT owes" both need one known owner.
 */
export function channelOwner(
  storeIds: string[],
  links: Array<{ partner_id?: string | null; store_id?: string | null }>
): { kind: "jyt" } | { kind: "partner"; partnerId: string } | { kind: "unclear" } {
  const ids = [...new Set((storeIds || []).filter(Boolean))]
  if (!ids.length) return { kind: "jyt" }
  const owners = new Map<string, Set<string>>()
  for (const l of links || []) {
    if (!l?.store_id || !l?.partner_id || !ids.includes(l.store_id)) continue
    owners.set(l.store_id, (owners.get(l.store_id) ?? new Set<string>()).add(l.partner_id))
  }
  if (!owners.size) return { kind: "jyt" }
  const all = new Set<string>()
  for (const id of ids) {
    const set = owners.get(id)
    if (!set || set.size !== 1) return { kind: "unclear" }
    all.add([...set][0])
  }
  return all.size === 1 ? { kind: "partner", partnerId: [...all][0] } : { kind: "unclear" }
}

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
  | "store_unclear"

export const REFUSAL_MESSAGE: Record<CreditRefusal, string> = {
  store_unclear: "JYT credit cannot be used in this store yet.",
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

  if (cart.store?.unclear) return no("store_unclear")
  if (cart.store && cart.store.acceptsNetworkCredit !== true) return no("store_opted_out")
  return { usable: true }
}

/**
 * PURE — is this grant this person's. ONE test: it was given to an address
 * they PROVED by an emailed code.
 *
 * The customer row a grant was filed under proves nothing: anyone can register
 * an account for an address they do not own (a password sign-up never checks
 * the address), and credit given to that address would land on their row. So
 * `customer_id` is never looked at here.
 */
export function grantBelongsTo(
  grant: Pick<GrantLike, "customer_email">,
  who: { provenEmails: Array<string | null | undefined> }
): boolean {
  const given = String(grant.customer_email ?? "").trim().toLowerCase()
  if (!given) return false
  return (who.provenEmails || []).some((e) => String(e ?? "").trim().toLowerCase() === given)
}

/**
 * PURE — the most of a PARTNER's own credit one order can carry: what that
 * partner earns on it (items before tax, less the maker's pay, less JYT's
 * fee; tax and shipping are never theirs). Past this, the partner's "gift"
 * would be paid by JYT.
 */
export const partnerCreditCap = (sellerEarnings: unknown): number => round2(Math.max(0, num(sellerEarnings)))

export const PARTNER_CAP_MESSAGE = (cap: number, storeName?: string | null, currency?: string | null) =>
  `At most ${creditMoney(cap, currency)} of ${storeName ? `${storeName}'s` : "this store's"} own credit can be used on this order.`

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
  requested?: number | null,
  opts: { partnerFundedCap?: number | null; currency?: string | null } = {}
): { ok: true; lines: CreditAllocation[]; applied: number; available: number } | { ok: false; reason: string } {
  const ordered = [...usable].sort((a, b) => {
    if (a.grant.scope !== b.grant.scope) return a.grant.scope === "partner" ? -1 : 1
    const ea = time(a.grant.expires_at, Number.POSITIVE_INFINITY)
    const eb = time(b.grant.expires_at, Number.POSITIVE_INFINITY)
    if (ea !== eb) return ea - eb
    return time(a.grant.created_at, 0) - time(b.grant.created_at, 0)
  })
  // A partner's own credit counts only up to what they earn on the order.
  let capLeft = opts.partnerFundedCap == null ? Number.POSITIVE_INFINITY : partnerCreditCap(opts.partnerFundedCap)
  const spendable = ordered.map((u) => {
    let left = Math.max(0, round2(u.remaining))
    if (u.grant.funded_by === "partner") {
      left = round2(Math.min(left, capLeft))
      capLeft = round2(capLeft - left)
    }
    return { u, left }
  })
  const available = round2(spendable.reduce((t, s) => t + s.left, 0))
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
            ? `Only ${creditMoney(available, opts?.currency)} of credit can be used here.`
            : `The order comes to ${creditMoney(toPay, opts?.currency)}, so at most ${creditMoney(ceiling, opts?.currency)} of credit can be used.`,
      }
    }
  }

  const lines: CreditAllocation[] = []
  let left = want
  for (const s of spendable) {
    if (!(left > 0)) break
    const take = round2(Math.min(left, s.left))
    if (!(take > 0)) continue
    lines.push({ grant_id: s.u.grant.id, account_id: s.u.grant.account_id, amount: take })
    left = round2(left - take)
  }
  return { ok: true, lines, applied: round2(want - left), available }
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

/** One debit the loyalty plugin's ledger holds for the cart that became the order. */
export type LedgerDebit = { account_id?: string | null; amount?: unknown }

/**
 * PURE — the redemption rows for one order: one per grant whose account the
 * LEDGER shows a debit on for the order's cart.
 *
 * 🔑 The amounts come from the ledger and from nowhere else. An order credit
 * line is only a note that lowers the total: a partner can write one on their
 * own order, so a line alone never proves a spend. No debit, no row.
 *
 * `jyt_owes_partner_amount`: JYT's credit, spent in a partner's store whose
 * payment went into the PARTNER's own account. The buyer paid the partner the
 * order less the credit, so JYT owes the partner the credit.
 */
export function redemptionsForOrder(
  debits: LedgerDebit[],
  grantsByAccount: Map<string, GrantLike>,
  ctx: { storePartnerId: string | null; collectedBy: "jyt" | "seller" }
): RedemptionPlan[] {
  const byGrant = new Map<string, RedemptionPlan>()
  for (const debit of debits || []) {
    if (!debit?.account_id) continue
    const grant = grantsByAccount.get(String(debit.account_id))
    if (!grant) continue
    const amount = round2(num(debit.amount))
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

/**
 * PURE — what a cancelled order gives back to one grant: what the ledger
 * really took for it, never more than the row says, less what was already
 * given back. 0 when the ledger shows no debit.
 */
export function restorableAmount(
  row: { amount?: unknown; restored_amount?: unknown },
  ledgerDebited: unknown
): number {
  const spent = Math.min(Math.max(0, num(row?.amount)), Math.max(0, num(ledgerDebited)))
  return round2(Math.max(0, spent - Math.max(0, num(row?.restored_amount))))
}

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

// ───────────────────────────── the tax invoice ─────────────────────────────

/**
 * DECISION FOR THE ACCOUNTANT (isolated here so it is one line to change):
 * a PARTNER's own store credit is treated on the tax invoice exactly like any
 * other order credit today: a discount given at the time of supply, which
 * lowers taxable value and GST. If the accountant says it is a payment (a
 * voucher redeemed) instead, return `"payment"` here and nothing else moves.
 */
export const partnerCreditOnTaxInvoice = (): "discount" | "payment" => "discount"

/**
 * PURE — split an order's credit lines for the tax invoice.
 *
 * JYT's own (network) store credit is MONEY the buyer paid with: the supply is
 * still worth its full value, so taxable value and GST stay whole and the
 * credit prints as a payment received. Everything else on the order's credit
 * lines stays a discount (see `partnerCreditOnTaxInvoice`).
 */
export function splitCreditForTaxInvoice(
  creditLinesTotal: unknown,
  use: Pick<OrderCreditUse, "jyt_funded" | "partner_funded">
): { discount: number; paid_by_store_credit: number } {
  const total = Math.max(0, round2(num(creditLinesTotal)))
  let paid = Math.max(0, num(use?.jyt_funded))
  if (partnerCreditOnTaxInvoice() === "payment") paid += Math.max(0, num(use?.partner_funded))
  paid = round2(Math.min(total, paid))
  return { discount: round2(total - paid), paid_by_store_credit: paid }
}

// ───────────────────────────── money taken, order refused ─────────────────────────────

export type TakenPayment = { provider_id: string; reference: string | null; amount: number }

/**
 * PURE — the payment sessions on a cart that show money ALREADY taken from
 * the buyer before the cart completes: an authorised or captured session, a
 * PayU redirect that came back with a transaction, or a payment link that was
 * paid outside checkout.
 */
export function takenPaymentsOf(
  sessions: Array<{ provider_id?: string | null; status?: string | null; amount?: unknown; data?: any }>
): TakenPayment[] {
  const out: TakenPayment[] = []
  for (const s of sessions || []) {
    const d = (s?.data ?? {}) as Record<string, any>
    const ext = d.external_payment && typeof d.external_payment === "object" ? d.external_payment : null
    const reference =
      d.payu_redirect_txnid || d.mihpayid || ext?.mihpayid || ext?.txnid || ext?.payment_id || ext?.id || null
    const taken = s?.status === "authorized" || s?.status === "captured" || Boolean(d.payu_redirect_txnid) || Boolean(ext)
    if (!taken) continue
    out.push({
      provider_id: String(s?.provider_id ?? ""),
      reference: reference ? String(reference) : d.txnid ? String(d.txnid) : null,
      amount: round2(num(s?.amount)),
    })
  }
  return out
}

/** PURE — the name to greet a customer by when the giver may not know their real one. */
export const localPartOf = (email: string): string => String(email ?? "").split("@")[0] || "there"
