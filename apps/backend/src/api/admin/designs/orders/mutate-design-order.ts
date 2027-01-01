import { checkDesignQuantities, checkLineQuantity } from "../../../../lib/design-orders/line-quantity"

/**
 * The rules for changing a design order that ALREADY exists.
 *
 * A design order is a CART with custom-priced design line items
 * (`create-draft-order-from-designs`). Everything about it was decided at
 * creation and nothing could change afterwards, because no admin route could
 * mutate a cart — Medusa's cart mutations are store-side. So an order created
 * without a buyer stayed buyer-less, and a price agreed after the fact could
 * not be recorded. #1970 PR5.
 *
 * ## 🔴 A customer lives in TWO places, and they can disagree
 *
 * The design-order detail route reads the buyer from three sources in order:
 * the design↔customer LINK first, then `cart.customer_id`, then the converted
 * order's customer. Writing only one of the first two leaves the other stale:
 *
 * - link only → the admin screen shows a buyer, while checkout still has a
 *   cart with `customer_id: null` and `email: null`, so nothing can be sent to
 *   them and the order completes anonymous.
 * - cart only → checkout is right, but every reader that goes through the link
 *   (the design pages, the status emails) still says nobody owns this design.
 *
 * That is the shape of #1946 — one surface writing one side of a pair while
 * another surface reads the other. So an attach writes BOTH, and these
 * functions decide what both writes should be before either is attempted.
 *
 * Pure on purpose: the decision is testable without a cart, a container, or a
 * link module.
 */

export type DesignOrderCart = {
  id: string
  customer_id?: string | null
  email?: string | null
  /**
   * Medusa sets this when a cart completes — but on this platform it is
   * almost never set: 2 of 48 carts locally, and the repo ships
   * `scripts/backfill-converted-cart-completed-at.ts` precisely because of
   * that gap. Kept as one signal, never as the only one. See `isConverted`.
   */
  completed_at?: string | Date | null
  /** Carries `cancelled_at` once the order is cancelled. See `isCancelled`. */
  metadata?: Record<string, unknown> | null
}

/**
 * 🔴 Has this design order become a real order?
 *
 * Asking `cart.completed_at` alone does NOT answer it. Measured on a local
 * database: **2 of 48 carts** carry `completed_at`, and `order_cart` holds
 * **1 row for 290 orders**. A guard keyed on either is a guard that does not
 * fire — a converted design order could be "repriced" through its cart, the
 * write would succeed, the toast would say so, and the buyer's ORDER would be
 * unchanged. A silent no-op reported as success.
 *
 * So the linked order is the authority, which is also exactly what the detail
 * page uses to decide it is past the cart stage. UI and API then agree about
 * what "converted" means rather than each deciding privately.
 *
 * ⚠️ That link is per DESIGN, not per cart, so a repeat customer's SECOND
 * design order for the same design reads as converted and is refused. That is
 * the safe direction: refusing costs an operator one order edit, while
 * allowing it writes a number nobody will ever read.
 */
export const isConverted = (input: {
  cart?: { completed_at?: string | Date | null } | null
  hasLinkedOrder?: boolean
}): boolean => Boolean(input.cart?.completed_at) || Boolean(input.hasLinkedOrder)

/**
 * PURE: which of these designs are genuinely stuck in a LIVE checkout.
 *
 * 🔴 The duplicate guard on `createDesignDraftOrder` matched ANY
 * `design-line-item` link row, with no look at the cart behind it. Because
 * nothing in the codebase ever deletes one of those rows, a design was locked
 * to the first cart it ever entered, permanently.
 *
 * That made the cancel route unable to do the job its own docstring claims:
 * retiring "a design order created with the wrong currency, buyer or designs"
 * left the design unusable, so the corrected order could never be raised.
 * Cancel it and you had nothing; leave it and the buyer had the wrong currency.
 *
 * ⚠️ A CONVERTED order still blocks, deliberately. Whether a design that has
 * already been sold may be ordered a second time is a product question, not
 * this bug — and answering it here by quietly allowing it would mint a second
 * cart for a garment somebody has paid for.
 *
 * A link whose cart is missing does NOT block: there is no checkout to be in.
 */
export function blockingDesignIds(input: {
  links: Array<{ design_id: string; line_item_id: string }>
  /** line_item_id → its cart, or null when the cart could not be read. */
  cartByLineItem: Record<
    string,
    | { completed_at?: string | Date | null; metadata?: Record<string, unknown> | null }
    | null
    | undefined
  >
  /** design_id → true when a real order already exists for it. */
  hasLinkedOrder?: Record<string, boolean>
}): string[] {
  const blocked = new Set<string>()

  for (const link of input.links ?? []) {
    const cart = input.cartByLineItem?.[link.line_item_id]
    if (!cart) continue
    if (isCancelled(cart)) continue
    blocked.add(link.design_id)
  }

  for (const [design_id, yes] of Object.entries(input.hasLinkedOrder ?? {})) {
    if (yes) blocked.add(design_id)
  }

  return [...blocked]
}

export type AttachCustomerRefusal =
  | "cart_completed"
  | "no_cart"
  | "customer_not_found"
  | "cancelled"

export type AttachCustomerDecision =
  | {
      ok: true
      /** Already true in both places — write nothing, report it as a no-op. */
      noop: boolean
      cart: { customer_id: string | null; email: string | null }
      /** design↔customer links to create. Empty when one already exists. */
      link: { design_id: string; customer_id: string } | null
      /**
       * Links to OTHER customers that must go.
       *
       * `design-customer-link` is `isList: true` on both sides, so attaching
       * without dismissing accumulates buyers and the detail route then shows
       * `[0]` — whichever the database returns first. A design order has one
       * buyer; "several, pick one" is how a stranger's name ends up on it.
       */
      dismiss: Array<{ design_id: string; customer_id: string }>
    }
  | { ok: false; reason: AttachCustomerRefusal; message: string }

export function decideCustomerAttach(input: {
  designId: string
  cart: DesignOrderCart | null | undefined
  /** Every customer currently linked to this design. */
  linkedCustomerIds: string[]
  /** The customer to attach, already verified to exist. `null` detaches. */
  customer: { id: string; email?: string | null } | null
  /** Does an order already exist for this design? See `isConverted`. */
  hasLinkedOrder?: boolean
}): AttachCustomerDecision {
  const { designId, cart, linkedCustomerIds, customer } = input

  if (!cart) {
    return {
      ok: false,
      reason: "no_cart",
      message:
        "This design order has no cart — there is nothing to attach a customer to.",
    }
  }

  /**
   * 🔴 A completed cart is history. Its order already carries a customer (or
   * deliberately does not), and rewriting the cart now would change neither
   * the order nor anything a buyer sees — it would only make the admin screen
   * disagree with the order. Repair the ORDER instead.
   */
  if (isConverted({ cart, hasLinkedOrder: input.hasLinkedOrder })) {
    return {
      ok: false,
      reason: "cart_completed",
      message:
        `This design order has already been converted to an order, so its cart ` +
        `can no longer be changed. Change the customer on the order itself.`,
    }
  }

  /**
   * A cancelled design order is retired: attaching a buyer would put a live
   * customer on an order whose checkout link no longer works.
   */
  if (isCancelled(cart)) {
    return {
      ok: false,
      reason: "cancelled",
      message: "This design order is cancelled. Create a new design order for this buyer.",
    }
  }

  const targetId = customer?.id ?? null
  // `?? null`, not `|| null`: preserved so an empty-string email is normalised
  // to null rather than written as a present-but-unreachable address.
  const targetEmail = customer?.email?.trim() ? customer.email.trim() : null

  const stale = [...new Set(linkedCustomerIds)].filter((id) => id !== targetId)
  const linkAlreadyRight = targetId !== null && linkedCustomerIds.includes(targetId)
  const cartAlreadyRight =
    (cart.customer_id ?? null) === targetId && (cart.email ?? null) === targetEmail

  return {
    ok: true,
    noop: cartAlreadyRight && linkAlreadyRight && stale.length === 0,
    cart: { customer_id: targetId, email: targetEmail },
    link: targetId && !linkAlreadyRight ? { design_id: designId, customer_id: targetId } : null,
    dismiss: stale.map((customer_id) => ({ design_id: designId, customer_id })),
  }
}

export type RepriceRefusal =
  | "cart_completed"
  | "no_cart"
  | "not_a_price"
  | "not_a_quantity"
  | "unchanged"
  | "cancelled"

export type RepriceDecision =
  | {
      ok: true
      unit_price: number
      previous: number | null
      /** Pieces on the line after the write. */
      quantity: number
      previous_quantity: number
    }
  | { ok: false; reason: RepriceRefusal; message: string }

/**
 * A new custom price and/or a new quantity on an existing design line.
 *
 * The line is already `is_custom_price: true`, so nothing recalculates it —
 * which is exactly why it can be set safely, and exactly why nothing else
 * will ever correct a wrong one.
 *
 * `unit_price` is PER PIECE. A batch of six agreed at 6,000 is quantity 6 at
 * 1,000, not quantity 1 at 6,000 — the order, the invoice and the maker's run
 * all read the quantity. Give either field or both; whichever is left out
 * keeps its current value.
 */
export function decideReprice(input: {
  cart: DesignOrderCart | null | undefined
  currentUnitPrice: number | null | undefined
  unitPrice: unknown
  /** The line's quantity now. A line with none recorded counts as 1. */
  currentQuantity?: number | string | null
  /** The quantity asked for. `undefined` = not given, keep the current one. */
  quantity?: unknown
  /** Does an order already exist for this design? See `isConverted`. */
  hasLinkedOrder?: boolean
}): RepriceDecision {
  const { cart, currentUnitPrice } = input

  if (!cart) {
    return { ok: false, reason: "no_cart", message: "This design order has no cart." }
  }
  if (isConverted({ cart, hasLinkedOrder: input.hasLinkedOrder })) {
    return {
      ok: false,
      reason: "cart_completed",
      message:
        "This design order has already been converted to an order. Reprice it " +
        "through an order edit, not the cart.",
    }
  }
  if (isCancelled(cart)) {
    return {
      ok: false,
      reason: "cancelled",
      message: "This design order is cancelled. Create a new design order at the new price.",
    }
  }

  const previous =
    currentUnitPrice == null || !Number.isFinite(Number(currentUnitPrice))
      ? null
      : Number(currentUnitPrice)
  const currentQty = Number(input.currentQuantity)
  const previousQuantity =
    Number.isInteger(currentQty) && currentQty >= 1 ? currentQty : 1

  const priceGiven = input.unitPrice !== undefined
  const quantityGiven = input.quantity !== undefined

  /**
   * Neither field: the old answer, on purpose. A body with no `unit_price`
   * was always "not a price", and a caller that forgot both must not read
   * "unchanged" as a success of some kind.
   */
  let next = previous
  if (priceGiven || !quantityGiven) {
    const asked = Number(input.unitPrice)
    /**
     * 🔴 `> 0`, never `!= null`. `Number(null)` is 0 and `Number("")` is 0, so a
     * missing field arrives here looking like a deliberate zero — and a price of
     * 0 is a claim, not a price (#1900 caught one on the storefront).
     */
    if (!Number.isFinite(asked) || asked <= 0) {
      return {
        ok: false,
        reason: "not_a_price",
        message:
          `unit_price must be a number greater than 0 — received ${JSON.stringify(
            input.unitPrice
          )}. A price of 0 is a claim, not a price.` +
          (quantityGiven ? "" : " Give unit_price, quantity, or both."),
      }
    }
    next = asked
  }

  let nextQuantity = previousQuantity
  if (quantityGiven) {
    const q = checkLineQuantity(input.quantity)
    if (!q.ok) return { ok: false, reason: "not_a_quantity", message: q.message }
    nextQuantity = q.quantity
  }

  /**
   * A quantity on a line that has no readable price would multiply nothing:
   * the caller has to say what one piece costs.
   */
  if (next === null) {
    return {
      ok: false,
      reason: "not_a_price",
      message:
        "This line has no price yet, so a quantity alone cannot be set. Give unit_price (per piece) with it.",
    }
  }

  if (previous !== null && previous === next && previousQuantity === nextQuantity) {
    return {
      ok: false,
      reason: "unchanged",
      message:
        nextQuantity === 1 && !quantityGiven
          ? `This line is already priced at ${next}.`
          : `This line is already ${nextQuantity} × ${next}.`,
    }
  }

  return {
    ok: true,
    unit_price: next,
    previous,
    quantity: nextQuantity,
    previous_quantity: previousQuantity,
  }
}

export type CancelRefusal =
  | "no_cart"
  | "cart_completed"
  | "already_cancelled"
  | "no_reason"

export type CancelDecision =
  /**
   * `cancelled_reason` is the operator's words; the refusal branch's `reason`
   * is a machine code. Two different things, deliberately not sharing a name —
   * they did briefly, and a union whose discriminated branches disagree about
   * what one field MEANS is a trap for every reader after.
   */
  | { ok: true; cancelled_at: string; cancelled_reason: string }
  | { ok: false; reason: CancelRefusal; message: string }

/**
 * Retire a design order that should never be paid.
 *
 * ## Why cancel and not delete
 *
 * There was no way to do either: `/admin/designs/orders/:lineItemId` is GET
 * only, so a design order created with the wrong currency, the wrong buyer or
 * the wrong designs could only be ABANDONED — left in the list forever, looking
 * exactly like one a customer simply has not paid yet. The founder's instinct
 * was "delete it and make a new one"; the record is the reason not to.
 *
 * A design order that was sent to somebody is a thing that happened. The
 * checkout link must stop working, but the row, its price and its links are the
 * evidence of what was offered and for how much. So this is SOFT: a stamp on
 * the cart, not a removal.
 *
 * ## The reason is required
 *
 * 🔴 Not politeness. A cancelled design order and a stale one look identical a
 * month later, and "why is this cancelled" is the question the next person
 * asks. An optional field here would be empty on every row that mattered. The
 * platform already refuses to invent a human's reason on their behalf for
 * destructive maintenance jobs; this is the same rule.
 *
 * ## What it refuses
 *
 * A CONVERTED design order, because cancelling its cart would change nothing a
 * buyer sees — the order is the live object and has its own cancel. Silently
 * stamping the cart would leave the admin screen saying "cancelled" over an
 * order still being fulfilled, which is worse than refusing.
 */
export function decideCancel(input: {
  cart: (DesignOrderCart & { metadata?: Record<string, unknown> | null }) | null | undefined
  reason: unknown
  /** Does an order already exist for this design? See `isConverted`. */
  hasLinkedOrder?: boolean
  now?: Date
}): CancelDecision {
  const { cart } = input

  if (!cart) {
    return { ok: false, reason: "no_cart", message: "This design order has no cart." }
  }

  if (isConverted({ cart, hasLinkedOrder: input.hasLinkedOrder })) {
    return {
      ok: false,
      reason: "cart_completed",
      message:
        "This design order has already been converted to an order. Cancel the " +
        "order itself — cancelling the cart now would change nothing the buyer sees.",
    }
  }

  /**
   * Idempotent, and says so rather than stamping a second time. Re-cancelling
   * would overwrite the ORIGINAL reason and date with today's, quietly losing
   * the only record of why this was retired.
   */
  const existing = cart.metadata?.cancelled_at
  if (typeof existing === "string" && existing.trim()) {
    return {
      ok: false,
      reason: "already_cancelled",
      message: `This design order was already cancelled on ${existing}.`,
    }
  }

  const text = typeof input.reason === "string" ? input.reason.trim() : ""
  if (!text) {
    return {
      ok: false,
      reason: "no_reason",
      message:
        "A cancellation reason is required — a cancelled design order and a " +
        "stale one look identical later, and the reason is the difference.",
    }
  }

  return {
    ok: true,
    cancelled_at: (input.now ?? new Date()).toISOString(),
    cancelled_reason: text,
  }
}

/**
 * PURE: is this design order cancelled?
 *
 * One reader, so a surface cannot decide privately. Used by the detail route to
 * withhold the checkout link — a cancelled order whose link still works is the
 * cancel not having happened.
 */
export const isCancelled = (
  cart: { metadata?: Record<string, unknown> | null } | null | undefined
): boolean => {
  const v = cart?.metadata?.cancelled_at
  return typeof v === "string" && v.trim().length > 0
}

export type DepositRefusal =
  | "no_cart"
  | "cart_completed"
  | "cancelled"
  | "already_has_deposit"
  | "not_a_pct"
  | "not_an_amount"
  | "pct_and_amount"
  | "bad_balance_trigger"
  | "no_total"

export type DepositBalanceTrigger = "manual" | "dispatch"

export type DepositDecision =
  | {
      ok: true
      /** Null when the deposit is a fixed amount. */
      deposit_pct: number | null
      /** Set only for a fixed deposit — it does not follow the total. */
      deposit_amount: number | null
      balance_trigger: DepositBalanceTrigger
      /** The cart total the schedule is written against — tax included. */
      total_due: number
      /** True when an unpaid manual deposit is being replaced in place. */
      replaces_schedule: boolean
    }
  | { ok: false; reason: DepositRefusal; message: string }

/**
 * Put a deposit on a design order: the buyer pays `deposit_pct` of the total
 * through the SAME checkout link, and the rest is raised later as the balance.
 *
 * ## Why this reuses the quote's machinery
 *
 * A deposit already exists end to end for carts minted by accepting a B2B
 * quote: a `payment_schedule` row keyed on the cart decides what the checkout
 * collects (`planCartCollection`), `order-placed-mark-deposit` attaches the
 * order and marks the deposit paid, and `request_order_balance` raises the
 * rest. But a quote needs a partner and a catalogue variant, and a design order
 * is our own made-to-order line with neither — Tara's 10 aprons (2026-10-27)
 * had no way to take 10% down. The schedule service already anticipated this
 * with `source_type: "manual"`; nothing exposed it.
 *
 * ## What it refuses
 *
 * - a CONVERTED order: the cart no longer decides what is charged.
 * - a CANCELLED one: its link is dead, so there is nothing to collect against.
 * - a cart that already HAS a schedule: one schedule per cart, and silently
 *   replacing one could change a figure a buyer was already shown — or paid.
 *   `replace: true` replaces an UNPAID MANUAL deposit only (the founder agreed
 *   a new figure with the buyer — Tara's ₹800, 2026-10-28).
 * - a fixed `deposit_amount` that is not above 0 and below the total.
 * - a percentage that is not strictly between 0 and 100. 0 would mint a free
 *   checkout (a completed order having paid nothing), and 100 is no deposit at
 *   all — just leave the order as it is.
 */
export function decideDeposit(input: {
  cart:
    | (DesignOrderCart & {
        metadata?: Record<string, unknown> | null
        total?: number | string | null
      })
    | null
    | undefined
  depositPct?: unknown
  balanceTrigger?: unknown
  /** Does an order already exist for this design? See `isConverted`. */
  hasLinkedOrder?: boolean
  /** Does the cart already carry a payment schedule? */
  hasSchedule?: boolean
  /** A fixed deposit, in the cart's currency — instead of `depositPct`. */
  depositAmount?: unknown
  /**
   * Replace the cart's existing schedule. Only an unpaid MANUAL deposit can
   * be replaced: a quote's schedule is the deal the buyer accepted.
   */
  replace?: boolean
  existingSchedule?: { source_type?: string | null; deposit_status?: string | null } | null
}): DepositDecision {
  const { cart } = input

  if (!cart) {
    return { ok: false, reason: "no_cart", message: "This design order has no cart." }
  }

  if (isConverted({ cart, hasLinkedOrder: input.hasLinkedOrder })) {
    return {
      ok: false,
      reason: "cart_completed",
      message:
        "This design order has already been converted to an order, so its cart no " +
        "longer decides what is charged. Raise a balance on the order instead.",
    }
  }

  if (isCancelled(cart)) {
    return {
      ok: false,
      reason: "cancelled",
      message: "This design order is cancelled; its checkout link no longer works.",
    }
  }

  const existing = input.existingSchedule
  const replaceable =
    input.replace === true &&
    existing?.source_type === "manual" &&
    existing?.deposit_status === "pending"
  if (input.hasSchedule && !replaceable) {
    return {
      ok: false,
      reason: "already_has_deposit",
      message:
        "This design order already has a payment schedule. One schedule per cart — " +
        "replacing it could change a figure the buyer was already shown. An unpaid " +
        "manual deposit can be replaced with `replace: true`.",
    }
  }

  const hasPct = input.depositPct !== undefined && input.depositPct !== null
  const hasAmount = input.depositAmount !== undefined && input.depositAmount !== null
  if (hasPct && hasAmount) {
    return {
      ok: false,
      reason: "pct_and_amount",
      message: "Give deposit_pct OR deposit_amount, not both.",
    }
  }

  let pct: number | null = null
  let amount: number | null = null
  if (hasAmount) {
    amount = typeof input.depositAmount === "number" ? input.depositAmount : NaN
    if (!Number.isFinite(amount) || amount <= 0) {
      return {
        ok: false,
        reason: "not_an_amount",
        message: "deposit_amount must be a number greater than 0.",
      }
    }
  } else {
    // `typeof` first: Number(null) and Number("") are both 0, and a missing field
    // must not arrive looking like a deliberate 0%.
    pct = typeof input.depositPct === "number" ? input.depositPct : NaN
    if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) {
      return {
        ok: false,
        reason: "not_a_pct",
        message:
          "deposit_pct must be a number greater than 0 and less than 100 — 0 would let " +
          "the buyer check out paying nothing, and 100 is no deposit at all.",
      }
    }
  }

  const trigger = input.balanceTrigger ?? "manual"
  if (trigger !== "manual" && trigger !== "dispatch") {
    return {
      ok: false,
      reason: "bad_balance_trigger",
      message: "balance_trigger must be 'manual' or 'dispatch'.",
    }
  }

  const total = Number(cart.total)
  if (cart.total === null || cart.total === undefined || !Number.isFinite(total) || total <= 0) {
    return {
      ok: false,
      reason: "no_total",
      message: "This design order has no total to take a deposit against.",
    }
  }

  if (amount !== null && amount >= total) {
    return {
      ok: false,
      reason: "not_an_amount",
      message: `deposit_amount ${amount} must be less than the order total ${total}; the whole total is no deposit at all.`,
    }
  }

  return {
    ok: true,
    deposit_pct: pct,
    deposit_amount: amount,
    balance_trigger: trigger,
    total_due: total,
    replaces_schedule: Boolean(input.hasSchedule),
  }
}

export type AmendRefusal =
  | "no_cart"
  | "cart_completed"
  | "cancelled"
  | "has_deposit"
  | "collection_has_payments"
  | "nothing_to_change"
  | "already_in_order"
  | "product_already_in_order"
  | "not_in_order"
  | "would_empty"
  | "bad_price"
  | "bad_quantity"

export type AmendDecision =
  | {
      ok: true
      /** Designs to add as new lines, de-duplicated, in the order given. */
      add_design_ids: string[]
      /** #2595 — shop products to add, one line each. */
      add_product_lines: Array<{ variant_id: string } & Record<string, unknown>>
      /** Cart line items to remove. */
      remove_line_item_ids: string[]
      /** How many lines the order will hold afterwards. */
      line_count_after: number
      /** Pieces per ADDED design, checked. A design not named here is 1. */
      quantities: Record<string, number>
    }
  | { ok: false; reason: AmendRefusal; message: string }

/**
 * Add designs to, or take lines off, a design order the buyer has NOT paid yet.
 *
 * ## Why this exists
 *
 * A design order could be repriced, given a buyer, a deposit, or cancelled —
 * but never given another garment. A buyer who asked for "one more trouser"
 * before paying (Vikram Nair, 2026-11-21) meant cancelling the whole order and
 * re-issuing it: a new link, the old one dead, the reminder emails pointing at
 * nothing. The cart can hold the extra line perfectly well; nothing let an
 * admin write it.
 *
 * ## What it refuses
 *
 * - a CONVERTED order — the order is the live object; change it with an order
 *   edit, not the cart.
 * - a CANCELLED one — its link is dead.
 * - a cart whose DEPOSIT cannot follow a new total — paid, from a quote, or a
 *   fixed amount (`depositBlocksEdit`). An UNPAID percentage deposit is fine:
 *   the route re-splits it on the new total (#2566).
 * - a cart whose checkout already HOLDS A PAYMENT — money was taken against
 *   the old total, and changing the total under it would leave the buyer
 *   having paid for a different order.
 * - removing every line — that is a cancel, and cancel requires a reason.
 * - a design already on this order, or a line that is not on it.
 * - a price override that is not > 0 (`Number(null)` is 0).
 * - a quantity that is not a whole number of pieces, or that names a design
 *   not being added.
 */
export function decideAmend(input: {
  cart: DesignOrderCart | null | undefined
  hasLinkedOrder?: boolean
  /**
   * Why the cart's deposit cannot follow a new total, or null/absent when
   * there is no deposit or it is an unpaid percentage (`depositBlocksEdit`).
   */
  depositBlock?: string | null
  collectionHasPayments?: boolean
  /**
   * The order's current lines: cart line item id → design id, and for a
   * product line (#2595) the variant it sells.
   */
  currentLines: Array<{
    line_item_id: string
    design_id: string | null
    product_variant_id?: string | null
  }>
  addDesignIds?: unknown
  /** #2595 — already validated against `ProductLineSchema` by the route. */
  addProductLines?: Array<{ variant_id: string } & Record<string, unknown>>
  removeLineItemIds?: unknown
  priceOverrides?: unknown
  /** `{ design_id: pieces }` for the designs being added. */
  quantities?: unknown
}): AmendDecision {
  const { cart } = input

  if (!cart) {
    return { ok: false, reason: "no_cart", message: "This design order has no cart." }
  }
  if (isConverted({ cart, hasLinkedOrder: input.hasLinkedOrder })) {
    return {
      ok: false,
      reason: "cart_completed",
      message:
        "This design order has already been converted to an order. Change it " +
        "through an order edit, not the cart.",
    }
  }
  if (isCancelled(cart)) {
    return {
      ok: false,
      reason: "cancelled",
      message: "This design order is cancelled. Create a new design order instead.",
    }
  }
  if (input.depositBlock) {
    return { ok: false, reason: "has_deposit", message: input.depositBlock }
  }
  if (input.collectionHasPayments) {
    return {
      ok: false,
      reason: "collection_has_payments",
      message:
        "The buyer's checkout already holds a payment against the current total. " +
        "Resolve that payment before changing what is on the order.",
    }
  }

  const strings = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === "string").map((s) => s.trim()).filter(Boolean)
      : []
  const add = [...new Set(strings(input.addDesignIds))]
  const remove = [...new Set(strings(input.removeLineItemIds))]
  const addProducts = input.addProductLines ?? []

  if (!add.length && !remove.length && !addProducts.length) {
    return {
      ok: false,
      reason: "nothing_to_change",
      message:
        "Give add_design_ids, add_product_lines and/or remove_line_item_ids — there is nothing to change.",
    }
  }

  const lineIds = new Set(input.currentLines.map((l) => l.line_item_id))
  const missing = remove.filter((id) => !lineIds.has(id))
  if (missing.length) {
    return {
      ok: false,
      reason: "not_in_order",
      message: `These lines are not on this design order: ${missing.join(", ")}.`,
    }
  }

  // A design on a line being removed in the same call may be re-added.
  const staying = input.currentLines.filter((l) => !remove.includes(l.line_item_id))
  // #2595 — a product line holds a piece, not its design: adding the design
  // as a new piece beside it is not a duplicate.
  const present = new Set(
    staying
      .filter((l) => !l.product_variant_id)
      .map((l) => l.design_id)
      .filter(Boolean) as string[]
  )
  const dup = add.filter((id) => present.has(id))
  if (dup.length) {
    return {
      ok: false,
      reason: "already_in_order",
      message:
        `These designs are already on this order: ${dup.join(", ")}. ` +
        "Reprice the existing line (or set its quantity) instead of adding a second one.",
    }
  }

  // The same shop variant twice is a quantity, not a second line.
  const variantsOnOrder = new Set(
    staying.map((l) => l.product_variant_id).filter(Boolean) as string[]
  )
  const seen = new Set<string>()
  const dupVariants: string[] = []
  for (const p of addProducts) {
    if (variantsOnOrder.has(p.variant_id) || seen.has(p.variant_id)) dupVariants.push(p.variant_id)
    seen.add(p.variant_id)
  }
  if (dupVariants.length) {
    return {
      ok: false,
      reason: "product_already_in_order",
      message:
        `These products are already on this order (or listed twice): ${[...new Set(dupVariants)].join(", ")}. ` +
        "Give one line with a quantity, or remove the old line in the same call.",
    }
  }

  const after = staying.length + add.length + addProducts.length
  if (after === 0) {
    return {
      ok: false,
      reason: "would_empty",
      message:
        "That would leave the design order with no lines. Cancel it instead — a " +
        "cancel records why.",
    }
  }

  const overrides =
    input.priceOverrides && typeof input.priceOverrides === "object"
      ? (input.priceOverrides as Record<string, unknown>)
      : {}
  for (const [designId, price] of Object.entries(overrides)) {
    if (!add.includes(designId)) continue
    const n = typeof price === "number" ? price : NaN
    if (!Number.isFinite(n) || n <= 0) {
      return {
        ok: false,
        reason: "bad_price",
        message:
          `price_overrides[${designId}] must be a number greater than 0 — received ` +
          `${JSON.stringify(price)}. A price of 0 is a claim, not a price.`,
      }
    }
  }

  const quantities = checkDesignQuantities(input.quantities, add)
  if (!quantities.ok) {
    return { ok: false, reason: "bad_quantity", message: quantities.message }
  }

  return {
    ok: true,
    add_design_ids: add,
    add_product_lines: addProducts,
    remove_line_item_ids: remove,
    line_count_after: after,
    quantities: quantities.quantities,
  }
}
