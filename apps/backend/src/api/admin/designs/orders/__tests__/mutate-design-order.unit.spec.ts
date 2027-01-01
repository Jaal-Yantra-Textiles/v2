import {
  blockingDesignIds,
  decideAmend,
  decideCancel,
  decideCustomerAttach,
  decideDeposit,
  decideReprice,
  isCancelled,
  isConverted,
} from "../mutate-design-order"
import { saleOrderCheckDesignId } from "../linked-sale-order"

const openCart = { id: "cart_1", customer_id: null, email: null }
const buyer = { id: "cus_1", email: "buyer@example.com" }

describe("decideCustomerAttach — a customer lives in TWO places", () => {
  /**
   * 🔴 The whole point of the pair. The detail route reads the link FIRST and
   * the cart second, so writing one without the other leaves a design order
   * that looks owned on screen and checks out anonymous, or vice versa (#1946).
   */
  it("writes the cart AND the link on a fresh attach", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: openCart,
      linkedCustomerIds: [],
      customer: buyer,
    })

    expect(d.ok).toBe(true)
    if (!d.ok) return
    expect(d.cart).toEqual({ customer_id: "cus_1", email: "buyer@example.com" })
    expect(d.link).toEqual({ design_id: "des_1", customer_id: "cus_1" })
    expect(d.noop).toBe(false)
  })

  /**
   * 🔴 `design-customer-link` is `isList: true` on BOTH sides, so attaching
   * without dismissing accumulates buyers — and the detail route then reads
   * `[0]`, whichever the database returns first. A design order has one buyer.
   */
  it("dismisses the previous customer instead of accumulating one", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: { ...openCart, customer_id: "cus_old", email: "old@example.com" },
      linkedCustomerIds: ["cus_old"],
      customer: buyer,
    })

    if (!d.ok) throw new Error("expected ok")
    expect(d.dismiss).toEqual([{ design_id: "des_1", customer_id: "cus_old" }])
    expect(d.link).toEqual({ design_id: "des_1", customer_id: "cus_1" })
  })

  it("dismisses every stale link, not just one", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: openCart,
      linkedCustomerIds: ["cus_a", "cus_b", "cus_a"],
      customer: buyer,
    })

    if (!d.ok) throw new Error("expected ok")
    expect(d.dismiss.map((x) => x.customer_id).sort()).toEqual(["cus_a", "cus_b"])
  })

  it("does not dismiss the customer it is attaching", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: { ...openCart, customer_id: "cus_1", email: "buyer@example.com" },
      linkedCustomerIds: ["cus_1"],
      customer: buyer,
    })

    if (!d.ok) throw new Error("expected ok")
    expect(d.dismiss).toEqual([])
    expect(d.link).toBeNull() // already linked — nothing to create
    expect(d.noop).toBe(true)
  })

  /** Re-running the same attach must not churn the cart or the links. */
  it("is idempotent", () => {
    const settled = {
      designId: "des_1",
      cart: { ...openCart, customer_id: "cus_1", email: "buyer@example.com" },
      linkedCustomerIds: ["cus_1"],
      customer: buyer,
    }
    expect(decideCustomerAttach(settled)).toEqual(decideCustomerAttach(settled))
  })

  it("detaches: clears the cart and dismisses every link", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: { ...openCart, customer_id: "cus_1", email: "buyer@example.com" },
      linkedCustomerIds: ["cus_1"],
      customer: null,
    })

    if (!d.ok) throw new Error("expected ok")
    expect(d.cart).toEqual({ customer_id: null, email: null })
    expect(d.link).toBeNull()
    expect(d.dismiss).toEqual([{ design_id: "des_1", customer_id: "cus_1" }])
  })

  /**
   * An invented address is an unreachable buyer on a real order — the same
   * rule the cart creation step states. Blank is not an email.
   */
  it("normalises a blank email to null rather than writing one", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: openCart,
      linkedCustomerIds: [],
      customer: { id: "cus_1", email: "   " },
    })

    if (!d.ok) throw new Error("expected ok")
    expect(d.cart.email).toBeNull()
    expect(d.cart.customer_id).toBe("cus_1")
  })

  /** 🔴 A completed cart is history — the ORDER is the record after that. */
  it("REFUSES a cart that has already been converted", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: { ...openCart, completed_at: "2026-09-01T00:00:00Z" },
      linkedCustomerIds: [],
      customer: buyer,
    })

    expect(d.ok).toBe(false)
    if (d.ok) return
    expect(d.reason).toBe("cart_completed")
    expect(d.message).toContain("order")
  })

  it("refuses when there is no cart at all", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: null,
      linkedCustomerIds: [],
      customer: buyer,
    })
    expect(d.ok).toBe(false)
    if (!d.ok) expect(d.reason).toBe("no_cart")
  })
})

describe("decideReprice", () => {
  it("accepts a new positive price and reports the previous one", () => {
    const d = decideReprice({ cart: openCart, currentUnitPrice: 800, unitPrice: 950 })
    expect(d).toEqual({ ok: true, unit_price: 950, previous: 800, quantity: 1, previous_quantity: 1 })
  })

  it("accepts a numeric string, because a JSON body may carry one", () => {
    const d = decideReprice({ cart: openCart, currentUnitPrice: 800, unitPrice: "950" })
    expect(d.ok).toBe(true)
    if (d.ok) expect(d.unit_price).toBe(950)
  })

  /**
   * 🔴 `Number(null)` is 0 and `Number("")` is 0 — a missing field arrives
   * looking like a deliberate zero, and a price of 0 is a claim (#1900).
   */
  it("REFUSES 0, null, '' and undefined alike", () => {
    for (const bad of [0, null, "", undefined, -5, NaN, "abc"]) {
      const d = decideReprice({ cart: openCart, currentUnitPrice: 800, unitPrice: bad })
      expect(d.ok).toBe(false)
      if (!d.ok) expect(d.reason).toBe("not_a_price")
    }
  })

  it("refuses a price identical to the current one", () => {
    const d = decideReprice({ cart: openCart, currentUnitPrice: 950, unitPrice: 950 })
    expect(d.ok).toBe(false)
    if (!d.ok) expect(d.reason).toBe("unchanged")
  })

  it("allows any positive price when the line has none recorded", () => {
    const d = decideReprice({ cart: openCart, currentUnitPrice: null, unitPrice: 10 })
    expect(d).toEqual({ ok: true, unit_price: 10, previous: null, quantity: 1, previous_quantity: 1 })
  })

  it("REFUSES a converted cart — reprice the order, not the cart", () => {
    const d = decideReprice({
      cart: { ...openCart, completed_at: new Date() },
      currentUnitPrice: 800,
      unitPrice: 950,
    })
    expect(d.ok).toBe(false)
    if (!d.ok) expect(d.reason).toBe("cart_completed")
  })
})

/**
 * 🔴 The guard that did not guard.
 *
 * The first cut refused only on `cart.completed_at`. Measured on a real local
 * database: **2 of 48 carts** carry it, and `order_cart` holds **1 row for 290
 * orders**. So a converted design order sailed through — observed live: the
 * drawer reported "Repriced 1200 → 1234.5 EUR" on an order that had already
 * been placed, and the buyer's ORDER was untouched. A silent no-op reported as
 * success.
 */
describe("isConverted — completed_at alone is not the answer", () => {
  it("says converted when the cart says so", () => {
    expect(isConverted({ cart: { completed_at: "2026-09-01T00:00:00Z" } })).toBe(true)
  })

  it("says converted on a linked order even when completed_at is NULL", () => {
    expect(isConverted({ cart: { completed_at: null }, hasLinkedOrder: true })).toBe(true)
  })

  it("says NOT converted only when neither signal fires", () => {
    expect(isConverted({ cart: { completed_at: null }, hasLinkedOrder: false })).toBe(false)
    expect(isConverted({ cart: null })).toBe(false)
  })
})

describe("the linked order refuses both mutations", () => {
  it("refuses a reprice on a cart with completed_at NULL but an order linked", () => {
    const d = decideReprice({
      cart: { id: "cart_1", completed_at: null },
      currentUnitPrice: 1200,
      unitPrice: 1234.5,
      hasLinkedOrder: true,
    })
    expect(d.ok).toBe(false)
    if (!d.ok) {
      expect(d.reason).toBe("cart_completed")
      expect(d.message).toContain("order edit")
    }
  })

  it("refuses an attach on the same shape", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: { id: "cart_1", customer_id: null, email: null, completed_at: null },
      linkedCustomerIds: [],
      customer: { id: "cus_1", email: "a@b.c" },
      hasLinkedOrder: true,
    })
    expect(d.ok).toBe(false)
    if (!d.ok) expect(d.reason).toBe("cart_completed")
  })

  it("still allows both when no order is linked", () => {
    expect(
      decideReprice({
        cart: { id: "cart_1", completed_at: null },
        currentUnitPrice: 1200,
        unitPrice: 1300,
        hasLinkedOrder: false,
      }).ok
    ).toBe(true)
  })
})

/**
 * #2176 item 6 — a design order created wrong could only be ABANDONED.
 *
 * `/admin/designs/orders/:lineItemId` was GET only: no cancel, no delete. A
 * wrong-currency order sat in the list forever, indistinguishable from one a
 * customer simply had not paid yet. The live case: an INR design order for a
 * buyer in the EU, which the India region can only offer PayU for.
 */
describe("decideCancel", () => {
  const cart = (over: Record<string, any> = {}) => ({
    id: "cart_1",
    completed_at: null,
    metadata: {},
    ...over,
  })
  const NOW = new Date("2026-09-19T13:00:00.000Z")

  it("cancels an open design order and stamps the time", () => {
    const d = decideCancel({ cart: cart(), reason: "Wrong currency for an EU buyer", now: NOW })
    expect(d).toEqual({
      ok: true,
      cancelled_at: "2026-09-19T13:00:00.000Z",
      cancelled_reason: "Wrong currency for an EU buyer",
    })
  })

  /**
   * 🔴 Required, not politeness. A cancelled design order and a stale one look
   * identical a month later; the reason is the whole difference.
   */
  it("refuses without a reason — including whitespace and non-strings", () => {
    for (const reason of [undefined, null, "", "   ", 42, {}]) {
      const d = decideCancel({ cart: cart(), reason })
      expect(d.ok).toBe(false)
      expect((d as any).reason).toBe("no_reason")
    }
  })

  it("trims the reason rather than storing the operator's spacing", () => {
    const d = decideCancel({ cart: cart(), reason: "  duplicate order  ", now: NOW })
    expect((d as any).cancelled_reason).toBe("duplicate order")
  })

  /**
   * A converted design order has a live ORDER. Stamping its cart would leave
   * the admin screen saying "cancelled" over an order still being fulfilled.
   */
  it("refuses a converted design order — cancel the order instead", () => {
    const viaLink = decideCancel({ cart: cart(), reason: "x", hasLinkedOrder: true })
    expect((viaLink as any).reason).toBe("cart_completed")

    const viaCompletedAt = decideCancel({
      cart: cart({ completed_at: "2026-09-01T00:00:00.000Z" }),
      reason: "x",
    })
    expect((viaCompletedAt as any).reason).toBe("cart_completed")
  })

  /**
   * 🔴 Idempotent, and says so. Re-cancelling would overwrite the ORIGINAL
   * reason and date with today's, losing the only record of why.
   */
  it("refuses a second cancel rather than overwriting the first reason", () => {
    const d = decideCancel({
      cart: cart({ metadata: { cancelled_at: "2026-09-18T10:00:00.000Z" } }),
      reason: "changed my mind again",
    })
    expect(d.ok).toBe(false)
    expect((d as any).reason).toBe("already_cancelled")
    expect((d as any).message).toContain("2026-09-18T10:00:00.000Z")
  })

  it("an empty cancelled_at stamp does not count as cancelled", () => {
    const d = decideCancel({
      cart: cart({ metadata: { cancelled_at: "   " } }),
      reason: "real reason",
      now: NOW,
    })
    expect(d.ok).toBe(true)
  })

  it("refuses when there is no cart at all", () => {
    expect((decideCancel({ cart: null, reason: "x" }) as any).reason).toBe("no_cart")
  })
})

describe("isCancelled", () => {
  it("reads the stamp, and only a real one", () => {
    expect(isCancelled({ metadata: { cancelled_at: "2026-09-19T13:00:00.000Z" } })).toBe(true)
    expect(isCancelled({ metadata: { cancelled_at: "" } })).toBe(false)
    expect(isCancelled({ metadata: { cancelled_at: "  " } })).toBe(false)
    expect(isCancelled({ metadata: {} })).toBe(false)
    expect(isCancelled({ metadata: null })).toBe(false)
    expect(isCancelled(null)).toBe(false)
    expect(isCancelled(undefined)).toBe(false)
  })

  it("a non-string stamp is not a cancellation", () => {
    expect(isCancelled({ metadata: { cancelled_at: true as any } })).toBe(false)
    expect(isCancelled({ metadata: { cancelled_at: 1 as any } })).toBe(false)
  })
})

/**
 * #2176 follow-up — the duplicate guard matched any link row and never looked
 * at the cart behind it, so a design was locked to the first cart it ever
 * entered and the cancel route could retire an order but never let the
 * corrected one be raised.
 */
describe("blockingDesignIds", () => {
  const link = (design_id: string, line_item_id: string) => ({
    design_id,
    line_item_id,
  })

  it("blocks a design sitting in a live cart", () => {
    expect(
      blockingDesignIds({
        links: [link("d1", "li1")],
        cartByLineItem: { li1: { completed_at: null, metadata: {} } },
      })
    ).toEqual(["d1"])
  })

  it("RELEASES a design whose only cart was cancelled", () => {
    expect(
      blockingDesignIds({
        links: [link("d1", "li1")],
        cartByLineItem: {
          li1: { completed_at: null, metadata: { cancelled_at: "2026-09-19T14:00:00.000Z" } },
        },
      })
    ).toEqual([])
  })

  it("does not block on a link whose cart is missing — there is no checkout to be in", () => {
    expect(
      blockingDesignIds({ links: [link("d1", "li1")], cartByLineItem: { li1: null } })
    ).toEqual([])
    expect(
      blockingDesignIds({ links: [link("d1", "li1")], cartByLineItem: {} })
    ).toEqual([])
  })

  it("still blocks a design that already has a real order", () => {
    // Deliberate: re-selling a paid garment is a product decision, not this fix.
    expect(
      blockingDesignIds({
        links: [link("d1", "li1")],
        cartByLineItem: {
          li1: { completed_at: null, metadata: { cancelled_at: "2026-09-19T14:00:00.000Z" } },
        },
        hasLinkedOrder: { d1: true },
      })
    ).toEqual(["d1"])
  })

  it("blocks only the designs that are actually stuck, not the whole batch", () => {
    const got = blockingDesignIds({
      links: [link("live", "li1"), link("cancelled", "li2")],
      cartByLineItem: {
        li1: { completed_at: null, metadata: {} },
        li2: { completed_at: null, metadata: { cancelled_at: "2026-09-19T14:00:00.000Z" } },
      },
    })
    expect(got).toEqual(["live"])
  })

  it("deduplicates a design linked to several carts", () => {
    expect(
      blockingDesignIds({
        links: [link("d1", "li1"), link("d1", "li2")],
        cartByLineItem: {
          li1: { completed_at: null, metadata: {} },
          li2: { completed_at: null, metadata: {} },
        },
      })
    ).toEqual(["d1"])
  })
})

describe("decideDeposit — a part payment through the same checkout link", () => {
  const cart = { id: "cart_1", total: 8400, metadata: null }

  it("takes 10% of the cart total, with the balance raised by hand by default", () => {
    expect(decideDeposit({ cart, depositPct: 10 })).toEqual({
      ok: true,
      deposit_pct: 10,
      deposit_amount: null,
      balance_trigger: "manual",
      total_due: 8400,
      replaces_schedule: false,
    })
  })

  // Tara, 2026-10-28: ₹800 agreed against an ₹8,400 total — not 10%.
  it("takes a fixed deposit_amount with no percentage", () => {
    expect(decideDeposit({ cart, depositAmount: 800 })).toEqual({
      ok: true,
      deposit_pct: null,
      deposit_amount: 800,
      balance_trigger: "manual",
      total_due: 8400,
      replaces_schedule: false,
    })
  })

  it.each([0, -1, 8400, 9000, "800", NaN])("refuses a deposit_amount of %p", (amt) => {
    expect(decideDeposit({ cart, depositAmount: amt })).toMatchObject({
      ok: false,
      reason: "not_an_amount",
    })
  })

  it("refuses a percentage and an amount together", () => {
    expect(decideDeposit({ cart, depositPct: 10, depositAmount: 800 })).toMatchObject({
      ok: false,
      reason: "pct_and_amount",
    })
  })

  it("replaces an unpaid manual deposit only when asked", () => {
    const unpaidManual = { source_type: "manual", deposit_status: "pending" }
    expect(
      decideDeposit({ cart, depositAmount: 800, hasSchedule: true, existingSchedule: unpaidManual })
    ).toMatchObject({ ok: false, reason: "already_has_deposit" })
    expect(
      decideDeposit({
        cart,
        depositAmount: 800,
        hasSchedule: true,
        replace: true,
        existingSchedule: unpaidManual,
      })
    ).toMatchObject({ ok: true, deposit_amount: 800, replaces_schedule: true })
  })

  it.each([
    { source_type: "manual", deposit_status: "paid" },
    { source_type: "quote", deposit_status: "pending" },
  ])("never replaces %p", (existingSchedule) => {
    expect(
      decideDeposit({ cart, depositAmount: 800, hasSchedule: true, replace: true, existingSchedule })
    ).toMatchObject({ ok: false, reason: "already_has_deposit" })
  })

  it("accepts a dispatch-triggered balance", () => {
    const d = decideDeposit({ cart, depositPct: 10, balanceTrigger: "dispatch" })
    expect(d.ok && d.balance_trigger).toBe("dispatch")
  })

  // 0 mints a free checkout; 100 is no deposit; null/"" are Number() → 0.
  it.each([0, 100, -5, 150, null, undefined, "10", NaN])(
    "refuses a deposit_pct of %p",
    (pct) => {
      const d = decideDeposit({ cart, depositPct: pct })
      expect(d).toMatchObject({ ok: false, reason: "not_a_pct" })
    }
  )

  it("refuses an unknown balance trigger", () => {
    expect(
      decideDeposit({ cart, depositPct: 10, balanceTrigger: "sample_approved" })
    ).toMatchObject({ ok: false, reason: "bad_balance_trigger" })
  })

  it("refuses a converted order", () => {
    expect(
      decideDeposit({ cart, depositPct: 10, hasLinkedOrder: true })
    ).toMatchObject({ ok: false, reason: "cart_completed" })
  })

  it("refuses a cancelled order", () => {
    expect(
      decideDeposit({
        cart: { ...cart, metadata: { cancelled_at: "2026-10-27T10:27:43.728Z" } },
        depositPct: 10,
      })
    ).toMatchObject({ ok: false, reason: "cancelled" })
  })

  it("refuses a second schedule rather than replacing the first", () => {
    expect(
      decideDeposit({ cart, depositPct: 10, hasSchedule: true })
    ).toMatchObject({ ok: false, reason: "already_has_deposit" })
  })

  it("refuses a cart with no total", () => {
    expect(
      decideDeposit({ cart: { ...cart, total: 0 }, depositPct: 10 })
    ).toMatchObject({ ok: false, reason: "no_total" })
    expect(
      decideDeposit({ cart: { ...cart, total: null }, depositPct: 10 })
    ).toMatchObject({ ok: false, reason: "no_total" })
  })

  it("refuses a missing cart", () => {
    expect(decideDeposit({ cart: null, depositPct: 10 })).toMatchObject({
      ok: false,
      reason: "no_cart",
    })
  })
})

describe("a cancelled design order refuses every mutation", () => {
  const cancelledCart = {
    ...openCart,
    metadata: { cancelled_at: "2026-10-29T03:00:00.000Z", cancelled_reason: "re-issued" },
  }

  it("refuses a reprice", () => {
    const d = decideReprice({ cart: cancelledCart, currentUnitPrice: 60, unitPrice: 70 })
    expect(d.ok).toBe(false)
    if (d.ok) return
    expect(d.reason).toBe("cancelled")
  })

  it("refuses attaching a buyer", () => {
    const d = decideCustomerAttach({
      designId: "des_1",
      cart: cancelledCart,
      linkedCustomerIds: [],
      customer: buyer,
    })
    expect(d.ok).toBe(false)
    if (d.ok) return
    expect(d.reason).toBe("cancelled")
  })

  it("still reprices an open cart whose metadata carries no cancel stamp", () => {
    const d = decideReprice({
      cart: { ...openCart, metadata: { source: "admin" } },
      currentUnitPrice: 60,
      unitPrice: 70,
    })
    expect(d.ok).toBe(true)
  })
})

describe("decideAmend — change what an unpaid design order holds", () => {
  const lines = [
    { line_item_id: "cali_a", design_id: "d_blazer" },
    { line_item_id: "cali_b", design_id: "d_shirts" },
  ]

  it("adds new designs and reports the line count after", () => {
    const d = decideAmend({
      cart: openCart,
      currentLines: lines,
      addDesignIds: ["d_trouser", "d_wool_shirt", "d_trouser"],
    })
    expect(d).toEqual({
      ok: true,
      add_design_ids: ["d_trouser", "d_wool_shirt"],
      add_product_lines: [],
      remove_line_item_ids: [],
      line_count_after: 4,
      quantities: {},
    })
  })

  it("removes a line that is on the order", () => {
    const d = decideAmend({ cart: openCart, currentLines: lines, removeLineItemIds: ["cali_b"] })
    expect(d).toMatchObject({ ok: true, remove_line_item_ids: ["cali_b"], line_count_after: 1 })
  })

  it("refuses removing every line — that is a cancel", () => {
    const d = decideAmend({
      cart: openCart,
      currentLines: lines,
      removeLineItemIds: ["cali_a", "cali_b"],
    })
    expect(d).toMatchObject({ ok: false, reason: "would_empty" })
  })

  it("refuses a design already on the order, but allows swapping it back in", () => {
    expect(
      decideAmend({ cart: openCart, currentLines: lines, addDesignIds: ["d_blazer"] })
    ).toMatchObject({ ok: false, reason: "already_in_order" })
    expect(
      decideAmend({
        cart: openCart,
        currentLines: lines,
        addDesignIds: ["d_blazer"],
        removeLineItemIds: ["cali_a"],
      })
    ).toMatchObject({ ok: true, line_count_after: 2 })
  })

  it("refuses a line that is not on the order", () => {
    expect(
      decideAmend({ cart: openCart, currentLines: lines, removeLineItemIds: ["cali_x"] })
    ).toMatchObject({ ok: false, reason: "not_in_order" })
  })

  it("refuses nothing to change", () => {
    expect(decideAmend({ cart: openCart, currentLines: lines })).toMatchObject({
      ok: false,
      reason: "nothing_to_change",
    })
    expect(
      decideAmend({ cart: openCart, currentLines: lines, addDesignIds: "d_trouser" })
    ).toMatchObject({ ok: false, reason: "nothing_to_change" })
  })

  it.each([0, -5, null, "", "100"])("refuses a price override of %p", (price) => {
    const d = decideAmend({
      cart: openCart,
      currentLines: lines,
      addDesignIds: ["d_trouser"],
      priceOverrides: { d_trouser: price },
    })
    expect(d).toMatchObject({ ok: false, reason: "bad_price" })
  })

  it("refuses converted, cancelled, deposit and paid-into carts — in that order", () => {
    const add = { currentLines: lines, addDesignIds: ["d_trouser"] }
    expect(decideAmend({ ...add, cart: null })).toMatchObject({ reason: "no_cart" })
    expect(decideAmend({ ...add, cart: openCart, hasLinkedOrder: true })).toMatchObject({
      reason: "cart_completed",
    })
    expect(
      decideAmend({ ...add, cart: { ...openCart, metadata: { cancelled_at: "2026-11-01" } } })
    ).toMatchObject({ reason: "cancelled" })
    expect(decideAmend({ ...add, cart: openCart, depositBlock: "paid" })).toMatchObject({
      reason: "has_deposit",
      message: "paid",
    })
    // An unpaid percentage deposit does not block (#2566) — the route re-splits it.
    expect(decideAmend({ ...add, cart: openCart, depositBlock: null }).ok).toBe(true)
    expect(
      decideAmend({ ...add, cart: openCart, collectionHasPayments: true })
    ).toMatchObject({ reason: "collection_has_payments" })
  })
})

/**
 * #2595 — shop products on an amend. A product line holds one piece, not its
 * design; the same variant twice is a quantity.
 */
describe("decideAmend — product lines (#2595)", () => {
  const lines = [
    { line_item_id: "cali_lion", design_id: "d_chupa", product_variant_id: "variant_lion" },
    { line_item_id: "cali_trouser", design_id: "d_trouser", product_variant_id: null },
  ]
  const tws = { variant_id: "variant_tws_m", price: 4500, fulfil: "make" }

  it("adds a product line on its own (it counts as a change and as a line)", () => {
    const d = decideAmend({ cart: openCart, currentLines: lines, addProductLines: [tws] })
    expect(d).toMatchObject({ ok: true, add_design_ids: [], add_product_lines: [tws], line_count_after: 3 })
  })

  it("lets a NEW piece of a design sit beside a product line of that design", () => {
    expect(
      decideAmend({ cart: openCart, currentLines: lines, addDesignIds: ["d_chupa"] }).ok
    ).toBe(true)
    // ...while a design LINE still can't be added twice.
    expect(
      decideAmend({ cart: openCart, currentLines: lines, addDesignIds: ["d_trouser"] })
    ).toMatchObject({ ok: false, reason: "already_in_order" })
  })

  it("refuses the same variant twice, on the order or in the call", () => {
    expect(
      decideAmend({
        cart: openCart,
        currentLines: lines,
        addProductLines: [{ variant_id: "variant_lion", price: 6000, fulfil: "stock" }],
      })
    ).toMatchObject({ ok: false, reason: "product_already_in_order" })
    expect(
      decideAmend({ cart: openCart, currentLines: lines, addProductLines: [tws, tws] })
    ).toMatchObject({ ok: false, reason: "product_already_in_order" })
    // Removing the old line in the same call frees the variant.
    expect(
      decideAmend({
        cart: openCart,
        currentLines: lines,
        removeLineItemIds: ["cali_lion"],
        addProductLines: [{ variant_id: "variant_lion", price: 6500, fulfil: "stock" }],
      }).ok
    ).toBe(true)
  })
})

describe("saleOrderCheckDesignId — which design says 'already a sale' (#2595)", () => {
  const product = { line_kind: "product", fulfil: "stock" }
  it("a design-line anchor answers for itself", () => {
    expect(
      saleOrderCheckDesignId({ line_item_id: "a", design_id: "d_trouser", metadata: {} }, [])
    ).toBe("d_trouser")
  })
  it("a product-line anchor never answers; the order's design line does", () => {
    expect(
      saleOrderCheckDesignId({ line_item_id: "a", design_id: "d_chupa", metadata: product }, [
        { line_item_id: "a", design_id: "d_chupa", metadata: product },
        { line_item_id: "b", design_id: "d_trouser", metadata: {} },
      ])
    ).toBe("d_trouser")
  })
  it("an order of products only has nobody to ask (the cart's own stamps decide)", () => {
    expect(
      saleOrderCheckDesignId({ line_item_id: "a", design_id: "d_chupa", metadata: product }, [
        { line_item_id: "a", design_id: "d_chupa", metadata: product },
      ])
    ).toBeNull()
  })
})
