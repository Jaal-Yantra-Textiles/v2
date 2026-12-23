import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createCartCreditLinesWorkflow,
  deleteCartCreditLinesWorkflow,
  refreshCartItemsWorkflow,
  refreshPaymentCollectionForCartWorkflow,
} from "@medusajs/medusa/core-flows"

import { PARTNER_MODULE } from "../../modules/partner"
import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import { CART_EARNINGS_FIELDS, sellerEarningsOnCart } from "../seller-store-settlement"
import {
  asGrantLike,
  creditStoreOfChannel,
  grantRowsOfProvenEmail,
  grantsModule,
  provenEmailsOfCustomer,
  remainingByAccount,
  verifiedEmailOf,
  viewOfGrant,
  type CreditOwner,
} from "./grants"
import { recordStoreCreditRefusal } from "./payment-issue"
import {
  PARTNER_CAP_MESSAGE,
  REFUSAL_MESSAGE,
  STORE_CREDIT_LINE_REFERENCE,
  allocateCredit,
  creditUsability,
  grantBelongsTo,
  partnerCreditCap,
  round2,
  type CreditRefusal,
  type CreditStore,
} from "./rules"

/**
 * Spending scoped store credit on a cart.
 *
 * Applying a credit puts a core cart credit line on the cart (reference
 * `store-credit`, reference id = the grant's own plugin account). That lowers
 * the cart total, and the loyalty plugin debits that account when the cart
 * completes. This file only decides WHICH credit may go on WHICH cart.
 *
 * The same rules run again when the cart completes (`assertCartCreditUsable`,
 * called from the one `completeCartWorkflow.hooks.validate` handler), so a
 * credit that expired, was cancelled, or sits on a cart that moved to another
 * store is refused before any money is taken.
 */

const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)
const notAllowed = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

const num = (v: unknown) => {
  const raw = v && typeof v === "object" && "value" in (v as any) ? (v as any).value : v
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

const readCart = async (container: any, cartId: string) => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: [
      "id",
      "customer_id",
      "currency_code",
      "sales_channel_id",
      "completed_at",
      "total",
      "credit_lines.*",
      // For the cap on a partner's own credit (`sellerEarningsOnCart`).
      ...CART_EARNINGS_FIELDS,
    ],
    filters: { id: cartId },
  })
  return data?.[0] ?? null
}

/** The cart's credit lines that spend one of OUR grants, with the grant. */
const grantLinesOf = async (container: any, cart: any) => {
  const lines = (cart?.credit_lines || []).filter(
    (l: any) => l && l.reference === STORE_CREDIT_LINE_REFERENCE && l.reference_id
  )
  if (!lines.length) return []
  const grants: any[] = await grantsModule(container).listStoreCreditGrants(
    { account_id: lines.map((l: any) => String(l.reference_id)) },
    { take: 500 }
  )
  const byAccount = new Map(grants.map((g) => [g.account_id, g]))
  return lines
    .filter((l: any) => byAccount.has(String(l.reference_id)))
    .map((l: any) => ({ line: l, grant: byAccount.get(String(l.reference_id)) }))
}

export type CartCreditView = {
  cart_id: string
  currency_code: string
  /** The cart is the signed-in customer's own. Credit can only go on such a cart. */
  cart_is_yours: boolean
  /** Whose store the cart is in. `partner_id: null` = one of JYT's own stores. */
  store: { partner_id: string | null; name: string | null; accepts_network_credit: boolean }
  /** The cart total before any store credit. */
  to_pay: number
  /** Store credit on the cart now. */
  applied_total: number
  applied: Array<{ credit_id: string; scope: string; amount: number }>
  /** What the customer still pays after the applied credit. */
  total_after_credit: number
  /** All the credit usable on THIS cart. */
  available_total: number
  /** The most that can be applied: the smaller of `available_total` and `to_pay`. */
  max_applicable: number
  /**
   * False = this sign-in did not prove an email address (a password sign-in),
   * so no credit is shown. Credit is found by the address it was given to, and
   * only a sign-in by emailed code proves an address.
   */
  email_verified: boolean
  /**
   * The most of this store's OWN credit the cart can carry: what the store
   * earns on it. Null when the cart is not in a partner's store or the
   * customer has none of that store's credit. Already counted in
   * `available_total` and `max_applicable`.
   */
  partner_credit_cap: number | null
  /** Set when the cap is lower than the store credit the customer holds. Show it as is. */
  partner_credit_cap_message: string | null
  /** Carts this credit was taken OFF when it was applied here (a credit sits on one open cart at a time). */
  removed_from_other_carts: string[]
  credits: Array<{
    id: string
    scope: string
    /** Where it works: the partner's store name, or null for network credit. */
    store_name: string | null
    currency_code: string
    amount: number
    remaining: number
    expires_at: string | null
    status: string
    usable: boolean
    reason: CreditRefusal | null
    message: string | null
  }>
}

const partnerNames = async (container: any, ids: string[]): Promise<Map<string, string>> => {
  const out = new Map<string, string>()
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return out
  const rows: any[] = await container.resolve(PARTNER_MODULE).listPartners({ id: unique }, { select: ["id", "name"] })
  for (const r of rows || []) out.set(r.id, String(r.name ?? ""))
  return out
}

/** The cap on the store partner's own credit for this cart, or null when it is not a partner's store. */
const partnerCapFor = async (container: any, cart: any, store: CreditStore, toPay: number): Promise<number | null> => {
  if (!store?.partnerId) return null
  return partnerCreditCap(await sellerEarningsOnCart(container, cart, store.partnerId, toPay))
}

const buildState = async (container: any, cart: any, who: CreditOwner) => {
  const store: CreditStore = await creditStoreOfChannel(container, cart.sales_channel_id)
  const provenEmail = await verifiedEmailOf(container, who.authIdentityId, who.customerId)
  const rows = await grantRowsOfProvenEmail(container, provenEmail)
  const remaining = await remainingByAccount(container, rows.map((r) => r.account_id))
  const onCart = await grantLinesOf(container, cart)
  const appliedTotal = round2(onCart.reduce((t: number, x: any) => t + num(x.line.amount), 0))
  const toPay = round2(num(cart.total) + appliedTotal)
  const names = await partnerNames(container, rows.map((r) => r.partner_id))

  const now = new Date()
  const judged = rows.map((row) => {
    const left = remaining.get(row.account_id) ?? 0
    const verdict = creditUsability(asGrantLike(row), left, { currency_code: cart.currency_code, store }, now)
    return { row, left, verdict }
  })
  const usable = judged.filter((j) => j.verdict.usable).map((j) => ({ grant: asGrantLike(j.row), remaining: j.left }))
  const heldPartnerCredit = round2(
    usable.filter((u) => u.grant.funded_by === "partner").reduce((t, u) => t + u.remaining, 0)
  )
  const partnerCap = heldPartnerCredit > 0 ? await partnerCapFor(container, cart, store, toPay) : null
  // The same function that splits the credit says how much there is to split.
  const reach = allocateCredit(usable, Number.MAX_SAFE_INTEGER, null, { partnerFundedCap: partnerCap })
  const availableTotal = reach.ok ? reach.available : 0

  const view: CartCreditView = {
    cart_id: cart.id,
    currency_code: String(cart.currency_code ?? "").toLowerCase(),
    cart_is_yours: !!cart.customer_id && cart.customer_id === who.customerId,
    store: {
      partner_id: store?.partnerId ?? null,
      name: store?.name ?? null,
      accepts_network_credit: store ? store.acceptsNetworkCredit === true : true,
    },
    to_pay: toPay,
    applied_total: appliedTotal,
    applied: onCart.map((x: any) => ({ credit_id: x.grant.id, scope: x.grant.scope, amount: round2(num(x.line.amount)) })),
    total_after_credit: round2(num(cart.total)),
    available_total: availableTotal,
    max_applicable: round2(Math.min(availableTotal, Math.max(0, toPay))),
    email_verified: Boolean(provenEmail),
    partner_credit_cap: partnerCap,
    partner_credit_cap_message:
      partnerCap != null && partnerCap < heldPartnerCredit ? PARTNER_CAP_MESSAGE(partnerCap, store?.name, cart.currency_code) : null,
    removed_from_other_carts: [],
    credits: judged
      // Used-up and cancelled credit is history, not something to show at checkout.
      .filter((j) => j.verdict.usable || !["spent", "voided"].includes((j.verdict as any).reason))
      .map((j) => {
        const v = viewOfGrant(j.row, j.left, now)
        return {
          id: v.id,
          scope: v.scope,
          store_name: v.scope === "partner" ? names.get(String(v.partner_id)) || null : null,
          currency_code: v.currency_code,
          amount: v.amount,
          remaining: v.remaining,
          expires_at: v.expires_at,
          status: v.status,
          usable: j.verdict.usable,
          reason: j.verdict.usable ? null : (j.verdict as any).reason,
          message: j.verdict.usable ? null : (j.verdict as any).message,
        }
      }),
  }
  return { view, usable, onCart, toPay, judged, partnerCap }
}

const cartOrThrow = async (container: any, cartId: string) => {
  const cart = await readCart(container, cartId)
  if (!cart) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Cart ${cartId} was not found`)
  return cart
}

/** What store credit the signed-in customer can use on this cart, and what is on it now. */
export async function cartCreditState(container: any, cartId: string, who: CreditOwner): Promise<CartCreditView> {
  const cart = await cartOrThrow(container, cartId)
  return (await buildState(container, cart, who)).view
}

/**
 * A deposit order (a quote or a design order paid part now, part later) is
 * out for now: the deposit is a share of the cart total and the balance is
 * asked for later, while credit is debited in full the moment the order is
 * placed. Until that split is designed, credit is refused there rather than
 * guessed at.
 */
export const DEPOSIT_CART_MESSAGE = "Store credit cannot be used on an order paid by deposit yet."

const assertNotDepositCart = async (container: any, cartId: string) => {
  // Not caught on purpose: a lookup that failed must not read as "no deposit".
  const schedule = await container.resolve(PAYMENT_SCHEDULE_MODULE).findByCartId(cartId)
  if (schedule) throw invalid(DEPOSIT_CART_MESSAGE)
}

/**
 * A credit sits on ONE open cart at a time. Applying it here takes ALL of it
 * off the customer's other open carts (whatever amount is used here), so a
 * second cart can never be paid for (by link or QR, where the money moves
 * before the order is placed) on the strength of credit that the first cart
 * then spends. A DIFFERENT credit on the other cart stays there: it is not on
 * this one.
 */
const removeFromOtherCarts = async (container: any, accountIds: string[], keepCartId: string): Promise<string[]> => {
  const ids = [...new Set(accountIds.filter(Boolean))]
  if (!ids.length) return []
  const cartModule: any = container.resolve(Modules.CART)
  const lines: any[] = await cartModule.listCreditLines(
    { reference: STORE_CREDIT_LINE_REFERENCE, reference_id: ids },
    { select: ["id", "cart_id"], take: 1000 }
  )
  const elsewhere = (lines || []).filter((l) => l?.cart_id && l.cart_id !== keepCartId)
  if (!elsewhere.length) return []
  const carts: any[] = await cartModule.listCarts(
    { id: [...new Set(elsewhere.map((l) => l.cart_id))] },
    { select: ["id", "completed_at"], take: 1000 }
  )
  const open = new Set(carts.filter((c) => !c.completed_at).map((c) => c.id))
  const stale = elsewhere.filter((l) => open.has(l.cart_id))
  if (!stale.length) return []
  await deleteCartCreditLinesWorkflow(container).run({ input: { id: stale.map((l) => l.id) } })
  const touched = [...new Set(stale.map((l) => String(l.cart_id)))]
  for (const cartId of touched) {
    // The other cart's total goes back up, so the payment it had open is for
    // too little: the refresh drops its payment sessions and resets the
    // amount. The line is gone either way; if the full refresh fails, the
    // payment alone is still reset, and a failure of that is logged, not hidden.
    try {
      await refreshCartItemsWorkflow(container).run({ input: { cart_id: cartId } })
    } catch (e: any) {
      try {
        await refreshPaymentCollectionForCartWorkflow(container).run({ input: { cart_id: cartId } })
      } catch (e2: any) {
        try {
          container
            .resolve(ContainerRegistrationKeys.LOGGER)
            .error(`[store-credit] credit taken off cart ${cartId} but its payment was not reset: ${e2?.message ?? e?.message}`)
        } catch {
          // no logger: nothing more to do
        }
      }
    }
  }
  return touched
}

const assertOwnOpenCart = (cart: any, who: CreditOwner) => {
  if (cart.completed_at) throw invalid("This order is already placed.")
  if (!cart.customer_id || cart.customer_id !== who.customerId) {
    throw notAllowed("Store credit can only be used on your own cart. Sign in and try again.")
  }
}

/**
 * Put store credit on the cart: `amount`, or as much as possible when omitted.
 * Replaces whatever store credit was on it. Refused with a plain reason when
 * none of the customer's credit works in this cart's store or currency.
 */
export async function applyCreditToCart(
  container: any,
  cartId: string,
  who: CreditOwner,
  amount?: number | null
): Promise<CartCreditView> {
  const cart = await cartOrThrow(container, cartId)
  assertOwnOpenCart(cart, who)
  await assertNotDepositCart(container, cart.id)

  const state = await buildState(container, cart, who)
  if (!state.view.email_verified) {
    throw notAllowed("Sign in with a code sent to your email to use store credit.")
  }
  if (!state.usable.length) {
    const why = state.judged.find((j) => !j.verdict.usable && !["spent", "voided"].includes((j.verdict as any).reason))
    throw invalid(why ? (why.verdict as any).message : "You have no store credit to use.")
  }
  const plan = allocateCredit(state.usable, state.toPay, amount, {
    partnerFundedCap: state.partnerCap,
    currency: cart.currency_code,
  })
  if (!plan.ok) throw invalid(state.view.partner_credit_cap_message ? `${plan.reason} ${state.view.partner_credit_cap_message}` : plan.reason)
  if (!plan.lines.length) {
    throw invalid(state.view.partner_credit_cap_message ?? "There is nothing to pay on this order, so no credit was used.")
  }

  const oldIds = state.onCart.map((x: any) => x.line.id)
  if (oldIds.length) await deleteCartCreditLinesWorkflow(container).run({ input: { id: oldIds } })
  await createCartCreditLinesWorkflow(container).run({
    input: plan.lines.map((l) => ({
      cart_id: cart.id,
      amount: l.amount,
      reference: STORE_CREDIT_LINE_REFERENCE,
      reference_id: l.account_id,
      metadata: {},
    })) as any,
  })
  await refreshCartItemsWorkflow(container).run({ input: { cart_id: cart.id } })
  const removed = await removeFromOtherCarts(container, plan.lines.map((l) => l.account_id), cart.id)

  return { ...(await cartCreditState(container, cart.id, who)), removed_from_other_carts: removed }
}

/** Take all store credit off the cart. Nothing was debited yet, so nothing is given back. */
export async function removeCreditFromCart(container: any, cartId: string, who: CreditOwner): Promise<CartCreditView> {
  const cart = await cartOrThrow(container, cartId)
  assertOwnOpenCart(cart, who)
  const onCart = await grantLinesOf(container, cart)
  if (onCart.length) {
    await deleteCartCreditLinesWorkflow(container).run({ input: { id: onCart.map((x: any) => x.line.id) } })
    await refreshCartItemsWorkflow(container).run({ input: { cart_id: cart.id } })
  }
  return cartCreditState(container, cart.id, who)
}

const REMOVE_AND_RETRY = " Take the store credit off your order and try again."

/**
 * The last check before a cart becomes an order. Runs for every cart; a cart
 * with none of our credit on it passes straight through.
 *
 * Between "apply" and "place order" a credit can expire or be cancelled, be
 * spent on another order, the partner can switch network credit off, or the
 * cart can shrink below the credit on it. Any of those is refused here, before
 * payment is authorised and before the plugin debits anything.
 */
export async function assertCartCreditUsable(
  container: any,
  cartLike: { id?: string; credit_lines?: any[] | null } | null | undefined
): Promise<void> {
  if (!cartLike?.id || !container) return
  // The workflow hands over the cart with its credit lines. A cart with no
  // store-credit line (nearly every cart) leaves here without a single query,
  // so nothing in this file can ever stand between it and checkout.
  if (
    Array.isArray(cartLike.credit_lines) &&
    !cartLike.credit_lines.some((l: any) => l?.reference === STORE_CREDIT_LINE_REFERENCE)
  ) {
    return
  }
  const cart = await readCart(container, cartLike.id)
  if (!cart) return
  const onCart = await grantLinesOf(container, cart)
  if (!onCart.length) return

  try {
    await assertPlaceable(container, cart, onCart)
  } catch (e: any) {
    // The buyer may already have paid (a payment link, a QR, a PayU redirect):
    // then this refusal leaves money with us and no order. Make that loud.
    await recordStoreCreditRefusal(container, cart.id, String(e?.message ?? e))
    throw e
  }
}

const assertPlaceable = async (container: any, cart: any, onCart: Array<{ line: any; grant: any }>) => {
  // Staff can set a deposit AFTER the credit went on. Refused, not stripped:
  // taking the credit off here would change the total under a payment that is
  // already being made for the old one.
  const schedule = await container.resolve(PAYMENT_SCHEDULE_MODULE).findByCartId(cart.id)
  if (schedule) throw notAllowed(DEPOSIT_CART_MESSAGE + REMOVE_AND_RETRY)

  // The credit must be the cart's own customer's: given to an address that
  // customer proved. A line is never trusted on its own.
  const proven = await provenEmailsOfCustomer(container, cart.customer_id)
  for (const x of onCart) {
    if (!grantBelongsTo(x.grant, { provenEmails: proven })) {
      throw notAllowed("This store credit belongs to someone else." + REMOVE_AND_RETRY)
    }
  }

  const store = await creditStoreOfChannel(container, cart.sales_channel_id)
  const remaining = await remainingByAccount(container, onCart.map((x: any) => x.grant.account_id))
  const asked = new Map<string, number>()
  for (const x of onCart) asked.set(x.grant.id, round2((asked.get(x.grant.id) ?? 0) + num(x.line.amount)))

  const now = new Date()
  for (const x of onCart) {
    const left = remaining.get(x.grant.account_id) ?? 0
    const verdict = creditUsability(asGrantLike(x.grant), left, { currency_code: cart.currency_code, store }, now)
    if (!verdict.usable) throw notAllowed(verdict.message + REMOVE_AND_RETRY)
    if ((asked.get(x.grant.id) ?? 0) > left + 0.005) {
      throw notAllowed(REFUSAL_MESSAGE.spent + REMOVE_AND_RETRY)
    }
  }

  const appliedTotal = round2(onCart.reduce((t, x) => t + num(x.line.amount), 0))
  const partnerFunded = round2(
    onCart.filter((x) => x.grant.funded_by === "partner").reduce((t, x) => t + num(x.line.amount), 0)
  )
  if (partnerFunded > 0) {
    const cap = await partnerCapFor(container, cart, store, round2(num(cart.total) + appliedTotal))
    if (cap != null && partnerFunded > cap + 0.005) {
      throw notAllowed(PARTNER_CAP_MESSAGE(cap, store?.name, cart.currency_code) + REMOVE_AND_RETRY)
    }
  }
  if (num(cart.total) < -0.005) {
    throw notAllowed("Your order changed and is now less than the store credit on it." + REMOVE_AND_RETRY)
  }
}
