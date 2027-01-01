import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { resolveCartCheckoutLink } from "../../../../../../lib/carts/resolve-cart-link"
import {
  clearUnpaidCheckoutCollection,
  withCartLock,
  withDesignOrderEditLock,
} from "../../../../../../lib/design-orders/checkout-after-edit"
import { createPayuLinkForCart } from "../../../../../../lib/payments/payu-cart-link"
import designLineItemLink from "../../../../../../links/design-line-item-link"
import {
  depositBlocksEdit,
  resyncManualDeposit,
} from "../../../../../../lib/payments/resync-manual-deposit"
import { PAYMENT_SCHEDULE_MODULE } from "../../../../../../modules/payment_schedule"
import { deliverDesignOrderEmail } from "../../../../../../workflows/designs/deliver-design-order-email"
import { refreshDesignCartTax } from "../../../../../../workflows/designs/lib/refresh-design-cart-tax"
import { hasLinkedSaleOrderForDesignOrder } from "../../linked-sale-order"
import { decideReprice } from "../../mutate-design-order"

/**
 * POST /admin/designs/orders/:lineItemId/reprice
 *
 * Set a new price and/or quantity on a design order line that already exists.
 *
 * The price was decided once, when the cart was created from the design's
 * estimate, and nothing could change it afterwards — no admin route could
 * mutate a cart. A price agreed with the buyer after the fact had no way in.
 * #1970 PR5.
 *
 * 🔑 The line is already `is_custom_price: true`, which is what makes this
 * safe: nothing recalculates it, so writing it does not fight Medusa's
 * pricing. It is also why nothing will ever CORRECT a wrong one — the number
 * written here is the number the buyer pays.
 *
 * Body: `{ unit_price?: number, quantity?: number, notify?: boolean }`.
 *
 * - `unit_price`  PER PIECE, major units, in the cart's own currency. There is
 *                 no currency argument on purpose: the cart's region fixes the
 *                 currency, and a price in a different one would be valued by
 *                 one number and labelled by another (the #1979 shape).
 * - `quantity`    pieces on this line, a whole number from 1 to 10,000. Every
 *                 design line used to be written as 1, so a batch of six read
 *                 "1 × the batch price". Whichever of the two is left out
 *                 keeps its current value; both are written in one go.
 * - `notify`      true → email the buyer the updated order with the fresh
 *                 checkout link and PayU link. Default false: nothing is sent.
 *
 * ## What happens to the buyer's open payment
 *
 * The same as an amend. An unpaid payment request opened at checkout was made
 * for the old figures, so its open sessions are cancelled at the provider and
 * it is removed; checkout opens a new one for the cart as it is now. A PayU
 * link has its amount fixed in it, so a fresh one is minted (INR carts only —
 * any other currency gets none, with the reason). A checkout that already
 * HOLDS a payment refuses: money was taken against the old figures.
 *
 * ## The race with a payment
 *
 * The decision and the write run under the cart's lock — the one cart
 * completion takes — and every refusal is decided on rows read INSIDE it. A
 * buyer finishing checkout while staff change the line gets one of two clean
 * outcomes: the order at the old figures and this route refusing (409), or
 * this route winning and the payment meeting a cart with no open payment
 * request. The whole change also holds the design order's edit lock, so two
 * staff changes (or a change and a convert) run one after the other.
 */
type RepriceBody = { unit_price?: unknown; quantity?: unknown; notify?: unknown }

type Answer = { status: number; body: Record<string, unknown> }

export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
): Promise<void> {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)

  try {
    const { lineItemId } = req.params
    const raw = req.body
    const body: RepriceBody =
      raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as RepriceBody) : {}
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as any
    const cartService = req.scope.resolve(Modules.CART) as any

    const { data: linkRows } = await query.graph({
      entity: designLineItemLink.entryPoint,
      filters: { line_item_id: lineItemId },
      fields: ["design_id", "line_item_id"],
    })
    if (!linkRows?.length) {
      res.status(404).json({ message: "Design order not found" })
      return
    }

    const [found] = await cartService.listLineItems(
      { id: lineItemId },
      { select: ["id", "cart_id"] }
    )
    if (!found?.cart_id) {
      res.status(404).json({ message: "This design order has no cart.", reason: "no_cart" })
      return
    }
    const cartId: string = found.cart_id

    const answer = await withDesignOrderEditLock<Answer>(req.scope, cartId, async () => {
      const schedules: any = req.scope.resolve(PAYMENT_SCHEDULE_MODULE)

      /**
       * Decide, clear the open payment request and write the line under the
       * CART's lock. Module calls only in here — see `withCartLock`.
       */
      const written = await withCartLock(req.scope, cartId, async () => {
      // Read again, inside the lock: these are the rows the decision stands on.
      const [lineItem] = await cartService.listLineItems(
        { id: lineItemId },
        { select: ["id", "cart_id", "unit_price", "quantity"] }
      )
      const cart = await cartService
        .retrieveCart(cartId, {
          select: ["id", "email", "currency_code", "completed_at", "metadata"],
        })
        .catch(() => null)

      /**
       * 🔴 `cart.completed_at` is NOT a usable conversion signal here — 2 of 48
       * carts carry it locally. The linked order is, and it is the same thing
       * the detail page uses to decide it is past the cart stage.
       */
      // Sale orders only — a partner's work order on this design is not a purchase.
      const linkedSaleOrder = await hasLinkedSaleOrderForDesignOrder(
        req.scope,
        query,
        lineItemId,
        linkRows[0].design_id
      )

      const decision = decideReprice({
        // A line that left the cart while we waited has nothing to reprice.
        cart: lineItem?.cart_id === cartId ? cart : null,
        currentUnitPrice: lineItem?.unit_price,
        unitPrice: body.unit_price,
        currentQuantity: lineItem?.quantity,
        quantity: body.quantity,
        hasLinkedOrder: linkedSaleOrder,
      })

      if (!decision.ok) {
        const status =
          decision.reason === "cart_completed" || decision.reason === "cancelled"
            ? 409
            : decision.reason === "no_cart"
              ? 404
              : 400
        return {
          refused: { status, body: { message: decision.message, reason: decision.reason } } as Answer,
        }
      }

      /**
       * A deposit's schedule records the split of the old total. An UNPAID
       * percentage deposit is re-split below (#2566); a paid, quote or fixed one
       * still refuses — see `depositBlocksEdit`.
       */
      const schedule = await schedules.findByCartId(cartId)
      const blocked = depositBlocksEdit(schedule)
      if (blocked) {
        return {
          refused: { status: 409, body: { reason: "has_deposit", message: blocked } } as Answer,
        }
      }

      /**
       * The open payment request goes BEFORE the line is written: if it holds
       * money, or an open session cannot be cancelled, nothing has changed yet.
       */
      const cleared = await clearUnpaidCheckoutCollection(req.scope, cartId)
      if (!cleared.ok) {
        return {
          refused: {
            status: 409,
            body: { reason: cleared.reason, message: cleared.message },
          } as Answer,
        }
      }

      // One write: the price and the quantity land together or not at all.
      await cartService.updateLineItems(
        { id: lineItemId },
        {
          unit_price: decision.unit_price,
          quantity: decision.quantity,
          is_custom_price: true,
        }
      )
      return { refused: null, decision, schedule, cleared, cart }
      })
      if (written.refused) return written.refused
      const { decision, schedule, cleared, cart } = written

      // A cart minted before tax was computed at mint has no tax lines to carry
      // the new price; recompute so the buyer is charged GST on it.
      const totals = await refreshDesignCartTax(req.scope, cartId)
      // Re-split before minting the link: the link prices off the schedule.
      const resynced = schedule
        ? await resyncManualDeposit(
            schedules,
            schedule,
            Number(totals.total),
            (req as any).auth_context?.actor_id ?? null
          )
        : null

      const { link } = await resolveCartCheckoutLink(req.scope, cartId)
      const payu = await createPayuLinkForCart(req.scope, cartId, {
        description: `Design order ${cartId}`,
      })

      // 🔴 Only on an explicit `true`. A reprice never writes to the buyer by itself.
      const email =
        body.notify === true
          ? await deliverDesignOrderEmail(req.scope, {
              cart,
              checkoutUrl: link.url,
              paymentLink: payu.payment_link,
              paymentLinkExpiresLabel: payu.expires_label ?? null,
              paymentQrKind: payu.qr_kind ?? null,
            })
          : null

      logger?.info?.(
        `[admin] design order line ${lineItemId} repriced ` +
          `${decision.previous_quantity} × ${decision.previous} -> ` +
          `${decision.quantity} × ${decision.unit_price} ${cart!.currency_code}, ` +
          `total now ${totals.total}` +
          (cleared.cleared_payment_collection_id
            ? `; cleared unpaid collection ${cleared.cleared_payment_collection_id}`
            : "")
      )

      return {
        status: 200,
        body: {
          design_order_reprice: {
            line_item_id: lineItemId,
            design_id: linkRows[0].design_id,
            cart_id: cartId,
            currency_code: cart!.currency_code,
            unit_price: decision.unit_price,
            previous_unit_price: decision.previous,
            quantity: decision.quantity,
            previous_quantity: decision.previous_quantity,
            line_total: decision.unit_price * decision.quantity,
            tax_total: totals.tax_total,
            total: totals.total,
            /** Null when the order has no deposit. Re-split on the new total (#2566). */
            deposit: resynced
              ? {
                  deposit_pct: Number(resynced.deposit_pct),
                  deposit_amount: Number(resynced.deposit_amount),
                  balance_amount: Number(resynced.balance_amount),
                }
              : null,
            cleared_payment_collection_id: cleared.cleared_payment_collection_id,
            checkout_url: link.url,
            checkout_url_reason: link.url ? null : link.reason,
            payment_link: payu.payment_link,
            /** Why there is no payment link — a non-INR order is the ordinary case. */
            payment_link_reason: payu.reason,
            payment_link_expires_at: payu.expires_at ?? null,
            replaced_payment_link_invoice: payu.replaced_invoice_number ?? null,
            /** Null when `notify` was not true — nothing was sent. */
            email,
          },
        },
      }
    })

    res.status(answer.status).json(answer.body)
  } catch (e: any) {
    logger?.error?.(
      `[admin] repricing design order ${req.params.lineItemId} failed: ${e?.message ?? e}`
    )
    res.status(500).json({ message: "Failed to reprice this design order line." })
  }
}
