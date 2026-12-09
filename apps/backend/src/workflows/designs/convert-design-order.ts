import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import type { Link } from "@medusajs/modules-sdk"
import {
  convertDraftOrderWorkflow,
  createOrderPaymentCollectionWorkflow,
  createOrderWorkflow,
  markPaymentCollectionAsPaid,
} from "@medusajs/medusa/core-flows"
import { DESIGN_MODULE } from "../../modules/designs"
import designLineItemLink from "../../links/design-line-item-link"
import { NO_AUTO_PRODUCE_METADATA_KEY } from "../../lib/resolve-line-item-production"
import { planManualDeposit } from "../../lib/payments/manual-deposit"
import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import { deliverDepositReceivedEmail } from "./deliver-deposit-received-email"
import { orderItemFromDesignCartLine } from "./lib/product-lines"
import { carriedCartMetadata } from "../../lib/order-source"

/**
 * #404 (#31) PR-A — admin "Convert to Order" for a design order.
 *
 * A "design order" in the admin (GET /admin/designs/orders) is a CART carrying
 * one or more design line items whose backing core `order` is still `null`
 * (the customer never checked out). This helper turns that cart into a real,
 * shippable order ADMIN-side — without routing the customer through checkout —
 * by reusing Medusa core's draft-order primitives:
 *
 *   1. createOrderWorkflow  (is_draft_order: true, status: "draft")  — build the
 *      draft from the cart's line items, addresses, customer, region, currency.
 *   2. convertDraftOrderWorkflow — recomputes tax lines, flips status
 *      draft→pending, is_draft_order→false, and emits OrderWorkflowEvents.PLACED.
 *   3. createOrderPaymentCollectionWorkflow for the order's TAXED total (read
 *      back after step 2 — #2328); prepaid → markPaymentCollectionAsPaid
 *      (core's `pp_system_default` manual provider, no region config needed) so
 *      the order lands payment_status=captured. COD → not captured; the order
 *      stays not_paid and is reconciled later via Shiprocket remittance (P4).
 *
 * Plain async helper (not a createWorkflow) to mirror projectRunToUnifiedOrder —
 * it composes core workflows the same way the partner routes do.
 *
 * PLACED side-effects (order-placed.ts) are deliberately safe here:
 *  - Every order item is stamped `metadata.no_auto_produce: true` (#1920), so
 *    the subscriber's production-run branch skips it BY DECISION rather than by
 *    the accident of a missing product_id — converting a customer design order
 *    must NOT spawn a production work-order. Producing one is an explicit admin
 *    step (`createRunsForDesignOrder`), which ignores the flag on purpose.
 *  - Line items remain TITLE-ONLY (no product_id/variant_id); that is now a
 *    consequence of the cart's shape, not the thing suppressing production.
 *  - The cartless draft has no order↔cart link, so the subscriber's cart-based
 *    linkDesignsToOrder finds nothing; we link the design(s) EXPLICITLY below.
 *  - `no_notification: true` suppresses the customer order-confirmation email on
 *    an admin-initiated convert.
 */

/**
 * prepaid — the full total arrived; deposit — only the deposit arrived (bank
 * transfer etc., #2570): capture it, leave the balance owed, email the buyer;
 * cod — nothing arrived yet.
 */
export type ConvertDesignOrderPaymentMode = "prepaid" | "cod" | "deposit"

export type ConvertDesignOrderResult = {
  order_id: string
  display_id?: number
  status?: string
  payment_status?: string
  payment_mode: ConvertDesignOrderPaymentMode
  linked_design_ids: string[]
  /** Set in deposit mode only. */
  deposit?: {
    deposit_amount: number
    balance_amount: number
    total: number
    email_sent: boolean
    email_reason: string | null
  } | null
}

/** Cart/order address fields we carry over; strip ids/timestamps from the source row. */
const ADDRESS_FIELDS = [
  "first_name",
  "last_name",
  "company",
  "address_1",
  "address_2",
  "city",
  "province",
  "postal_code",
  "country_code",
  "phone",
] as const

const cleanAddress = (
  addr: Record<string, any> | null | undefined
): Record<string, any> | undefined => {
  if (!addr) return undefined
  const out: Record<string, any> = {}
  for (const f of ADDRESS_FIELDS) {
    if (addr[f] !== undefined && addr[f] !== null) out[f] = addr[f]
  }
  return Object.keys(out).length ? out : undefined
}

export async function convertDesignOrderToOrder(
  container: MedusaContainer,
  input: {
    lineItemId: string
    paymentMode?: ConvertDesignOrderPaymentMode
    capturedBy?: string
    /** Deposit mode: what actually arrived. Defaults to the schedule's deposit. */
    amountReceived?: number
  }
): Promise<ConvertDesignOrderResult> {
  const paymentMode: ConvertDesignOrderPaymentMode = input.paymentMode ?? "prepaid"
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const cartService: any = container.resolve(Modules.CART)
  const remoteLink = container.resolve(ContainerRegistrationKeys.LINK) as Link

  // 1. Resolve the line item → its cart.
  const liRows = await cartService.listLineItems(
    { id: input.lineItemId },
    { select: ["id", "cart_id"] }
  )
  const cartId: string | undefined = liRows?.[0]?.cart_id
  if (!cartId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Design order line item ${input.lineItemId} not found`
    )
  }

  // 2. Load the cart (region/currency/customer/addresses) + all its line items.
  const { data: carts } = await query.graph({
    entity: "cart",
    fields: [
      "id",
      "region_id",
      "currency_code",
      "sales_channel_id",
      "customer_id",
      "email",
      "completed_at",
      "metadata",
      "total",
      "shipping_address.*",
      "billing_address.*",
      "items.id",
      "items.title",
      "items.quantity",
      "items.unit_price",
      "items.metadata",
      // #2595 — a from-stock product line keeps its variant (stock reserved)
      // and every product line keeps its photo.
      "items.variant_id",
      "items.thumbnail",
    ],
    filters: { id: cartId },
  })
  const cart = carts?.[0]
  if (!cart) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Cart ${cartId} not found for design order`
    )
  }

  // Idempotency: a completed cart already has a real order; and a previous
  // convert stamps `converted_order_id` on the cart metadata.
  const alreadyConverted = (cart.metadata as any)?.converted_order_id as
    | string
    | undefined
  if (cart.completed_at || alreadyConverted) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Design order (cart ${cartId}) has already been converted${
        alreadyConverted ? ` to order ${alreadyConverted}` : ""
      }`
    )
  }

  // A cancelled design order is retired: converting it would create a real
  // (and, prepaid, paid) order for something we told the buyer is off.
  const cancelledAt = (cart.metadata as any)?.cancelled_at
  if (typeof cancelledAt === "string" && cancelledAt.trim()) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Design order (cart ${cartId}) was cancelled on ${cancelledAt} and cannot be converted`
    )
  }

  /**
   * #2570 — deposit mode is checked BEFORE anything is created, against the
   * cart's taxed total, so a refusal never leaves a half-made order behind.
   * The final figures are re-planned on the converted order's own total.
   */
  const schedules: any =
    paymentMode === "deposit" ? container.resolve(PAYMENT_SCHEDULE_MODULE) : null
  const schedule = schedules ? await schedules.findByCartId(cart.id) : null
  if (paymentMode === "deposit") {
    const pre = planManualDeposit({
      schedule,
      taxedTotal: Number(cart.total),
      amountReceived: input.amountReceived,
    })
    if (!pre.ok) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, pre.message)
    }
  }

  const lineItems: any[] = cart.items || []
  if (!lineItems.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Cart ${cartId} has no line items to convert`
    )
  }
  if (!cart.region_id || !cart.currency_code) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Cart ${cartId} is missing a region or currency; cannot convert`
    )
  }

  // 3. Build TITLE-ONLY order items, each carrying the EXPLICIT no-auto-produce
  // veto (#1920). The title-only shape is still what the cart gives us, but it
  // is no longer what STOPS the production run: the flag is, and it says so.
  //
  // #2595 — a from-stock PRODUCT line is the exception: it keeps `variant_id`,
  // so `createOrderWorkflow` checks the stock (refusing the convert if the
  // piece is gone) and the draft-order convert reserves it.
  const orderItems = lineItems.map((li) =>
    orderItemFromDesignCartLine(li, {
      key: NO_AUTO_PRODUCE_METADATA_KEY,
      reason: "design-order-convert",
    })
  )

  // 4. Resolve the design(s) linked to this cart's line items (for explicit
  // linking after the order exists).
  const lineItemIds = lineItems.map((li) => li.id)
  const { data: dliRows } = await query.graph({
    entity: designLineItemLink.entryPoint,
    fields: ["design_id", "line_item_id"],
    filters: { line_item_id: lineItemIds },
  })
  const designIds: string[] = Array.from(
    new Set((dliRows || []).map((r: any) => r.design_id).filter(Boolean))
  )

  // 5. Create the draft order from the cart contents.
  const { result: order }: any = await createOrderWorkflow(container).run({
    input: {
      is_draft_order: true,
      status: "draft",
      no_notification: true,
      region_id: cart.region_id,
      currency_code: cart.currency_code,
      sales_channel_id: cart.sales_channel_id ?? undefined,
      customer_id: cart.customer_id ?? undefined,
      email: cart.email ?? undefined,
      shipping_address: cleanAddress(cart.shipping_address),
      billing_address: cleanAddress(cart.billing_address),
      items: orderItems,
      metadata: {
        // #2732 — keep what a completed checkout would have kept: the buyer's
        // first-touch tracking and the made-to-order tick. Spread FIRST so the
        // convert's own keys below always win.
        ...carriedCartMetadata(cart.metadata as any),
        source: "design-order-convert",
        source_cart_id: cart.id,
        source_line_item_id: input.lineItemId,
        payment_mode: paymentMode,
      },
    } as any,
  })

  // 6. Link the design(s) → order (the cartless draft won't auto-link).
  for (const designId of designIds) {
    await remoteLink
      .create([
        {
          [DESIGN_MODULE]: { design_id: designId },
          [Modules.ORDER]: { order_id: order.id },
        },
      ])
      .catch((e: any) =>
        logger.warn(
          `[convert-design-order] design link failed for design ${designId} → order ${order.id}: ${e?.message}`
        )
      )
  }

  // 7. Convert draft → pending order (emits PLACED; side-effects are safe, see
  // header). This MUST run before the payment below: convertDraftOrderWorkflow
  // recomputes the order's tax lines, so only after it does `order.total`
  // include GST. #2328 — capturing first captured the pre-tax amount, and
  // every prepaid conversion showed its GST as still owed.
  await convertDraftOrderWorkflow(container).run({ input: { id: order.id } })

  // 8. Payment treatment. Always create a payment collection so the order
  // tracks the amount owed (and so COD has a record for the P4 Shiprocket-
  // remittance reconciliation). prepaid → mark it paid via the system provider
  // (payment_status=captured); cod → leave it not_paid. The amount is the
  // order's total read back AFTER conversion — tax included.
  const { data: taxedRows } = await query.graph({
    entity: "order",
    fields: ["id", "total"],
    filters: { id: order.id },
  })
  const taxedTotal = Number((taxedRows?.[0] as any)?.total)
  const total =
    taxedTotal ||
    orderItems.reduce(
      (s, i) => s + (Number(i.unit_price) || 0) * (Number(i.quantity) || 0),
      0
    )
  /**
   * Deposit mode collects only the deposit — the same shape a PayU deposit
   * checkout leaves (a collection for the deposit; the order reports the rest
   * outstanding), so `request_order_balance` raises the balance later.
   */
  const depositPlan =
    paymentMode === "deposit"
      ? planManualDeposit({ schedule, taxedTotal: total, amountReceived: input.amountReceived })
      : null
  if (depositPlan && !depositPlan.ok) {
    // Passed the pre-check on the cart's total; the order's differs. The order
    // exists unpaid — say so loudly rather than capture a wrong figure.
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Order ${order.id} was created but the deposit was NOT recorded: ${depositPlan.message}`
    )
  }
  const collectAmount = depositPlan?.ok ? depositPlan.deposit : total

  const { result: pcRes }: any = await createOrderPaymentCollectionWorkflow(
    container
  ).run({
    input: { order_id: order.id, amount: collectAmount },
  })
  const paymentCollectionId = Array.isArray(pcRes) ? pcRes[0]?.id : pcRes?.id
  if ((paymentMode === "prepaid" || paymentMode === "deposit") && paymentCollectionId) {
    await markPaymentCollectionAsPaid(container).run({
      input: {
        payment_collection_id: paymentCollectionId,
        order_id: order.id,
        captured_by: input.capturedBy,
      },
    })
  }

  // 8b. Deposit mode: advance the schedule exactly as order-placed-mark-deposit
  // does for a gateway deposit (that subscriber cannot see this order — a
  // cartless draft has no order↔cart link), then tell the buyer.
  let depositResult: ConvertDesignOrderResult["deposit"] = null
  if (depositPlan?.ok) {
    let emailed = { sent: false, reason: "no deposit schedule to advance" as string | null }
    if (schedule) {
      await schedules.attachOrder(schedule.id, order.id)
      await schedules.updatePaymentSchedules({
        id: schedule.id,
        total_due: depositPlan.total,
        deposit_amount: depositPlan.deposit,
        balance_amount: depositPlan.balance,
      })
      await schedules.markDepositPaid(schedule.id, order.id)
    }
    emailed = await deliverDepositReceivedEmail(container, {
      orderId: order.id,
      depositAmount: depositPlan.deposit,
      total: depositPlan.total,
      balanceAmount: depositPlan.balance,
    })
    depositResult = {
      deposit_amount: depositPlan.deposit,
      balance_amount: depositPlan.balance,
      total: depositPlan.total,
      email_sent: emailed.sent,
      email_reason: emailed.reason,
    }
    logger.info(
      `[convert-design-order] deposit recorded on order ${order.id}: ${depositPlan.deposit} of ${depositPlan.total}, balance ${depositPlan.balance}`
    )
  }

  // 9. Stamp the idempotency marker on the cart (last, so a mid-failure retry
  // isn't blocked). Also set `completed_at`: this cart has become a real order,
  // so it's "done". This is the canonical Medusa "cart was converted" signal —
  // it removes the cart from the abandoned-cart recovery flow (which filters
  // `completed_at: null`) and the admin abandoned-carts view, so we never email
  // a customer who has already purchased. #443.
  await cartService
    .updateCarts(cart.id, {
      completed_at: new Date(),
      metadata: { ...(cart.metadata || {}), converted_order_id: order.id },
    })
    .catch((e: any) =>
      logger.warn(
        `[convert-design-order] failed to stamp converted_order_id on cart ${cart.id}: ${e?.message}`
      )
    )

  // 10. Read back the final state. The order's aggregate `payment_status` is a
  // computed field that query.graph doesn't reliably populate right after the
  // payment-collection link is created, so derive it from the collection
  // status (authoritative for our paid/unpaid signal).
  const { data: finalRows } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "status",
      "payment_status",
      "payment_collections.status",
    ],
    filters: { id: order.id },
  })
  const final: any = finalRows?.[0] || {}
  const collectionStatus: string | undefined =
    final.payment_collections?.[0]?.status
  const paymentStatus: string | undefined =
    final.payment_status ?? collectionStatus

  return {
    order_id: order.id,
    display_id: final.display_id,
    status: final.status,
    payment_status: paymentStatus,
    payment_mode: paymentMode,
    linked_design_ids: designIds,
    deposit: depositResult,
  }
}
