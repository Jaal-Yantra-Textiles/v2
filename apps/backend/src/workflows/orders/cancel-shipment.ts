import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import type { INotificationModuleService } from "@medusajs/types"
import {
  isSupportedCarrier,
  shipmentRefFromFulfillment,
} from "../../modules/shipping-providers/resolver"
import { resolveShippingProviderForShipment } from "../../lib/partner-courier-account"
import { prepareEmail } from "../../lib/partner-email-templates/prepare-email"
import { PARTNER_BILLING_MODULE } from "../../modules/partner_billing"
import type { ShippingReversal } from "../../modules/partner_billing/shipping-ledger"

/**
 * Cancel a carrier waybill for a fulfillment, end to end.
 *
 * Every carrier client has implemented `cancelShipment` since the #31 provider
 * spike, and until now NOTHING reached it — no route, no workflow, no UI. The
 * only callers were a dev script and #1233's internal "a failed AWB assign must
 * cancel the order it just created". So an operator whose parcel hit a problem
 * (a pickup that never happens, a partner change, a wrong address caught late)
 * had a live waybill they could only kill on the carrier's own dashboard, while
 * our fulfillment went on claiming it.
 *
 * The ordering here is the whole design:
 *
 *   1. cancel at the CARRIER first,
 *   2. only then clear the refs from `fulfillment.data`.
 *
 * Never the reverse. Clearing first and failing at the carrier would leave a
 * live, billable waybill that nothing in our system points at any more — which
 * is precisely the orphan class #1225 was filed for. If the carrier refuses,
 * this throws and the fulfillment is left exactly as it was.
 */

/** What a cancellation records about the shipment it retired. */
export type CancelledShipmentRecord = {
  carrier?: string
  awb?: string
  /** ISO timestamp of the cancellation. */
  cancelled_at: string
  /** Admin email that performed it, when known. */
  cancelled_by?: string
  reason?: string
  /** Carrier-side ids, kept so the cancellation can be reconciled later. */
  provider_refs?: Record<string, any>
  /**
   * The platform-shipping deduction this cancellation gave back to the partner,
   * when there was one. Absent for a retail order, a partner on their own
   * carrier account, or a carrier that never quoted a rate.
   */
  shipping_reversed?: { amount: number; currency_code: string } | null
  /**
   * 🔴 What the voided waybill actually DID, kept with it.
   *
   * The carrier refs are nulled on cancellation, but the scan history lived in
   * `data.last_webhook` / `data.tracking_events` — separate keys, left behind,
   * describing a waybill nothing points at any more. Any reader showing
   * tracking off the fulfillment then showed the DEAD parcel's journey; and the
   * obvious tidy-up (clearing those two keys) threw away the only evidence of
   * why the shipment failed.
   *
   * Order #3 is the case: AWB 8327967800746 was scanned "Out for Pickup" and
   * then "Not Picked - Shipment not received from client" after ONE attempt.
   * That is the whole story of the failure — and clearing the residue deleted
   * it, leaving an audit entry that said a waybill was cancelled but not that a
   * driver had come and gone empty-handed.
   *
   * So the history moves INTO the cancellation record rather than being
   * stranded beside it or dropped: one place that says what was booked, what
   * happened to it, and why it was voided.
   */
  tracking_history?: {
    /** Normalized scan events as we stored them. */
    events?: unknown[]
    /** The carrier's last raw push, which carries its own status vocabulary. */
    last_webhook?: unknown
    /** The carrier's final status string, for a reader that wants one line. */
    final_status?: string
  }
}

/** The carrier keys `createShiprocketShipmentForFulfillment` writes and this clears. */
const CARRIER_DATA_KEYS = [
  "carrier",
  "waybill",
  "tracking_number",
  "tracking_url",
  "label_url",
  // Our own label (Jaal Yantra style) carries the same dead AWB.
  "branded_label_url",
  "shipment_id",
  "sr_order_id",
  "provider_refs",
  // Booked by JYT over the link: gone with the label, so a rebook starts clean.
  "via",
  "jyt_link_shipment_id",
  // The dead waybill's telemetry. Nulled here ONLY because
  // `captureTrackingHistory` has already folded it into the cancellation
  // record — never drop these without preserving them first, or the reason a
  // shipment failed dies with the refs.
  "last_webhook",
  "tracking_events",
  // "India Post said delivered, not confirmed" is about the dead waybill: left
  // behind, it would ring staff about the next one (lib/india-post/reported-delivery).
  "india_post_reported_delivery",
] as const

/**
 * Lift the outgoing waybill's scan history out of `data` so it survives the
 * nulling above, inside the cancellation record it belongs to.
 *
 * Pure, and exported for unit testing: this is the half that decides what is
 * remembered about a shipment that failed.
 */
export function captureTrackingHistory(
  data: Record<string, any> | null | undefined
): CancelledShipmentRecord["tracking_history"] | undefined {
  const events = Array.isArray(data?.tracking_events)
    ? data!.tracking_events
    : undefined
  const lastWebhook = data?.last_webhook ?? undefined
  if (!events?.length && !lastWebhook) return undefined
  const finalStatus =
    (typeof lastWebhook?.current_status === "string" && lastWebhook.current_status) ||
    (typeof lastWebhook?.shipment_status === "string" && lastWebhook.shipment_status) ||
    (events?.length
      ? (events[events.length - 1] as any)?.status
      : undefined) ||
    undefined
  return {
    ...(events?.length ? { events } : {}),
    ...(lastWebhook ? { last_webhook: lastWebhook } : {}),
    ...(typeof finalStatus === "string" ? { final_status: finalStatus } : {}),
  }
}

/**
 * Pure: the `fulfillment.data` a cancelled shipment leaves behind.
 *
 * Strips every carrier ref so the fulfillment reads as un-labelled and the
 * existing "generate label" path can run again against a different carrier —
 * and appends an audit entry, because the AWB we just voided is the only handle
 * anyone has for reconciling a carrier invoice against it later. Losing that on
 * the way out would make the cancellation itself untraceable.
 *
 * ⚠️ The refs are NULLED, not deleted, and that is load-bearing.
 * `updateFulfillment` MERGES the `data` jsonb (unlike `labels`, which it
 * replaces wholesale), so a key removed from the object we hand it is simply
 * re-supplied from the stored row. The first real cancellation on prod — order
 * 83, Delhivery AWB 41712510000092 — proved it: the audit entry appeared, the
 * label rows went, and `waybill` / `carrier` / `tracking_number` all survived a
 * function whose unit tests correctly showed them deleted. Every reader treats
 * these as truthy-or-absent, so an explicit null reads as "gone" while actually
 * surviving the merge.
 *
 * Exported for unit testing: this is the half that decides what survives.
 */
export function planCancelledFulfillmentData(
  data: Record<string, any> | null | undefined,
  record: CancelledShipmentRecord
): Record<string, any> {
  const next: Record<string, any> = { ...(data || {}) }
  for (const key of CARRIER_DATA_KEYS) {
    next[key] = null
  }
  const history = Array.isArray(next.cancelled_shipments)
    ? next.cancelled_shipments
    : []
  next.cancelled_shipments = [...history, record]
  return next
}

/**
 * Assemble what gets written about a cancelled shipment.
 *
 * Pure and exported so the WIRING is testable, not just the parts. The first
 * version of this file built the record inline and captured the tracking
 * history in one of its fields — and a mutation that replaced that field with
 * `undefined` left every unit test green, because they all called the capture
 * helper directly. The tests proved the helper worked and said nothing about
 * whether anything used it.
 *
 * 🔴 `tracking_history` is read from `data` HERE, before
 * `planCancelledFulfillmentData` nulls those keys. Read it out, then clear it —
 * never the reverse.
 */
export function buildCancellationRecord(input: {
  carrier?: string
  awb?: string
  cancelledAt: string
  actingEmail?: string
  reason?: string
  providerRefs?: Record<string, any>
  shippingReversed?: { amount: number; currency_code: string } | null
  data?: Record<string, any> | null
}): CancelledShipmentRecord {
  return {
    carrier: input.carrier,
    awb: input.awb,
    cancelled_at: input.cancelledAt,
    cancelled_by: input.actingEmail,
    reason: input.reason,
    provider_refs: input.providerRefs,
    shipping_reversed: input.shippingReversed
      ? {
          amount: input.shippingReversed.amount,
          currency_code: input.shippingReversed.currency_code,
        }
      : null,
    tracking_history: captureTrackingHistory(input.data),
  }
}

export type CancelShipmentInput = {
  orderId: string
  fulfillmentId: string
  /** Free-text operator reason; surfaced in the audit entry and the email. */
  reason?: string
  /** Acting admin's email, recorded on the audit entry. */
  actingEmail?: string
  /**
   * Cancel even though the fulfillment is already marked shipped. Off by
   * default: a shipped parcel is physically in the carrier's network, and
   * voiding its waybill strands a box nobody can route.
   */
  force?: boolean
  /**
   * Email the customer that we hit a problem and are moving them to another
   * courier. Defaults to true — the customer is the one person guaranteed to
   * notice the tracking link going dead.
   */
  notifyCustomer?: boolean
}

export type CancelShipmentResult = {
  fulfillment_id: string
  carrier?: string
  awb?: string
  cancelled_at: string
  /** True when a customer email actually went out. */
  customer_notified: boolean
  /** The freight deduction handed back to the partner, when there was one. */
  shipping_reversed?: ShippingReversal | null
  raw?: any
}

export async function cancelShipmentForFulfillment(
  container: MedusaContainer,
  input: CancelShipmentInput
): Promise<CancelShipmentResult> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const fulfillmentModule: any = container.resolve(Modules.FULFILLMENT)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)

  const { data: orders } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "email",
      "currency_code",
      "shipping_address.first_name",
      "shipping_address.last_name",
      "customer.first_name",
      "customer.last_name",
      "customer.email",
      "fulfillments.id",
      "fulfillments.data",
      "fulfillments.shipped_at",
      "fulfillments.canceled_at",
    ],
    filters: { id: input.orderId },
  })
  const order = orders?.[0]
  if (!order) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order ${input.orderId} not found`
    )
  }
  const fulfillment = (order.fulfillments || []).find(
    (f: any) => f.id === input.fulfillmentId
  )
  if (!fulfillment) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Fulfillment ${input.fulfillmentId} not found on order ${input.orderId}`
    )
  }

  const data = (fulfillment.data || {}) as Record<string, any>
  const ref = shipmentRefFromFulfillment(data)
  const carrier = data.carrier as string | undefined
  const awb = ref.awb

  if (!awb && !ref.provider_refs?.sr_order_id) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Fulfillment ${input.fulfillmentId} carries no carrier shipment to cancel.`
    )
  }
  if (!isSupportedCarrier(carrier)) {
    // An AWB attached by hand (#1267's attach flow) or a manual fulfillment has
    // no carrier API behind it. Say so rather than throwing a resolver error
    // the operator can do nothing about.
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Fulfillment ${input.fulfillmentId} has no cancellable carrier${
        carrier ? ` (carrier "${carrier}")` : ""
      }. Cancel it directly with the carrier, then detach it here: DELETE /admin/orders/${input.orderId}/fulfillments/${input.fulfillmentId}/external-awb`
    )
  }
  if (fulfillment.shipped_at && !input.force) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Fulfillment ${input.fulfillmentId} is already marked shipped — the parcel is in ${carrier}'s network. Cancelling its waybill strands the box. Re-send with force if the handover never actually happened.`
    )
  }

  // The account that booked it: a waybill can only be cancelled there.
  const provider = await resolveShippingProviderForShipment(container, carrier, data)
  if (!provider.cancelShipment) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${carrier} provider does not support cancelling a shipment`
    )
  }

  // Carrier FIRST. A throw here leaves the fulfillment untouched, which is the
  // correct end state: the waybill is still live and still ours.
  const outcome = await provider.cancelShipment(ref)
  if (!outcome?.success) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `${carrier} refused to cancel ${awb || "the shipment"}. The waybill is still live; nothing was changed here.`
    )
  }

  const cancelledAt = new Date().toISOString()

  // Give the freight back BEFORE the fulfillment write, so the audit entry we
  // are about to persist records what the cancellation was actually worth. The
  // waybill is already dead at this point either way.
  const shippingReversed = await reversePlatformShippingCost(container, {
    orderId: input.orderId,
    fulfillmentId: input.fulfillmentId,
    awb,
    reason: input.reason,
    actingEmail: input.actingEmail,
    reversedAt: cancelledAt,
  })

  const record = buildCancellationRecord({
    carrier,
    awb,
    cancelledAt,
    actingEmail: input.actingEmail,
    reason: input.reason,
    providerRefs: ref.provider_refs,
    shippingReversed,
    data,
  })

  await fulfillmentModule.updateFulfillment(input.fulfillmentId, {
    data: planCancelledFulfillmentData(data, record),
    // Drop the label row too. It isn't cosmetic: the AWB is stamped as a
    // `fulfillment_label` tracking number precisely because that is the
    // queryable key the tracking webhook matches carrier pushes on (`data` is
    // JSONB and can't be filtered). Leaving a dead label behind lets a late
    // scan for a voided waybill land back on this order.
    labels: [],
  })

  logger.info(
    `[cancel-shipment] cancelled ${carrier} ${awb} on fulfillment ${input.fulfillmentId} (order ${input.orderId})${
      input.reason ? `: ${input.reason}` : ""
    }`
  )

  const customerNotified =
    input.notifyCustomer === false
      ? false
      : await notifyCustomerOfCarrierChange(container, {
          order,
          carrier,
          reason: input.reason,
        })

  return {
    fulfillment_id: input.fulfillmentId,
    carrier,
    awb,
    cancelled_at: cancelledAt,
    customer_notified: customerNotified,
    shipping_reversed: shippingReversed,
    raw: outcome.raw,
  }
}

/**
 * Hand back the platform-shipping deduction the cancelled label booked.
 *
 * `recordPlatformShippingCost` stamps the carrier's quoted rate onto the order's
 * `partner_fee` at label generation, and the payout view subtracts it. Without
 * this, cancelling the waybill left that deduction standing — the partner went
 * on paying freight for an AWB that no longer existed — and the replacement
 * label silently inherited it whenever the new carrier quoted no rate of its own
 * (Delhivery never does), so the charge would even keep the dead carrier's name.
 *
 * Scoped to THIS fulfillment. An order shipped in two boxes that loses one
 * waybill must keep paying for the box still travelling, so the reversal takes
 * only the cancelled box's line off the ledger.
 *
 * Best-effort, for the same reason the customer email is: the waybill is already
 * cancelled at the carrier and that cannot be undone. Failing the operation over
 * a bookkeeping write would report "cancel failed" for a cancel that succeeded.
 * A miss leaves a stale deduction, which is visible and correctable; a false
 * failure sends an operator to re-cancel a waybill that is already dead.
 */
async function reversePlatformShippingCost(
  container: MedusaContainer,
  args: {
    orderId: string
    fulfillmentId: string
    awb?: string
    reason?: string
    actingEmail?: string
    reversedAt: string
  }
): Promise<ShippingReversal | null> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const billing: any = container.resolve(PARTNER_BILLING_MODULE)
    const reversal = await billing.reverseShippingForOrder(args.orderId, {
      awb: args.awb,
      fulfillment_id: args.fulfillmentId,
      reason: args.reason,
      reversed_by: args.actingEmail,
      reversed_at: args.reversedAt,
    })
    if (reversal) {
      logger?.info?.(
        `[cancel-shipment] reversed platform shipping ${reversal.amount} ${reversal.currency_code} (${reversal.carrier}) on order ${args.orderId}`
      )
    }
    return reversal
  } catch (e: any) {
    logger?.warn?.(
      `[cancel-shipment] could not reverse the platform shipping cost on order ${args.orderId}: ${e?.message}. The waybill IS cancelled; the payout still shows the old freight deduction.`
    )
    return null
  }
}

/** Template key seeded by `seed-shipment-cancelled-email.ts`. */
export const CARRIER_CHANGED_TEMPLATE_KEY = "order-courier-changed"

/**
 * Tell the customer their courier changed. Best-effort by design.
 *
 * The waybill is already cancelled at the carrier by the time this runs, and
 * that is not undoable. Failing the whole operation because a template row is
 * missing (this key is seeded separately, so it will not exist on an
 * un-seeded environment) would report "cancel failed" for a cancel that
 * definitively succeeded — the worst possible lie to tell an operator who now
 * has to decide whether to retry.
 */
export async function notifyCustomerOfCarrierChange(
  container: MedusaContainer,
  args: { order: any; carrier?: string; reason?: string }
): Promise<boolean> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const { order } = args
  const to = order?.email || order?.customer?.email
  if (!to) {
    logger?.warn?.(
      `[cancel-shipment] order ${order?.id} has no email — customer not notified of the courier change`
    )
    return false
  }

  try {
    const name =
      [order?.shipping_address?.first_name, order?.shipping_address?.last_name]
        .filter(Boolean)
        .join(" ")
        .trim() ||
      [order?.customer?.first_name, order?.customer?.last_name]
        .filter(Boolean)
        .join(" ")
        .trim() ||
      "there"

    const templateData = {
      customer_name: name,
      order_display_id: order?.display_id ? `#${order.display_id}` : order?.id,
      order_id: order?.id || "",
      // Deliberately NOT the operator's free-text reason: it is written for an
      // internal audit trail ("partner swap", "pickup no-show") and can name
      // partners, costs or blame. The customer gets the fact and the promise.
      previous_carrier: args.carrier || "",
      current_year: String(new Date().getFullYear()),
    }

    // The one render path: a dedicated store's own name and reply address,
    // a shared partner's own wording, the fallback when that does not render.
    const prepared = await prepareEmail(container, {
      templateKey: CARRIER_CHANGED_TEMPLATE_KEY,
      data: templateData,
    })

    const notifications = container.resolve(
      Modules.NOTIFICATION
    ) as INotificationModuleService
    await notifications.createNotifications({
      to,
      channel: "email",
      template: CARRIER_CHANGED_TEMPLATE_KEY,
      data: {
        ...templateData,
        _template_subject: prepared.subject,
        _template_html_content: prepared.html_content,
        _template_from: prepared.from,
        _template_processed: true,
        ...(prepared.reply_to ? { _template_reply_to: prepared.reply_to } : {}),
        ...(prepared.sender_partner_id ? { _sender_partner_id: prepared.sender_partner_id } : {}),
      },
    })
    return true
  } catch (e: any) {
    logger?.warn?.(
      `[cancel-shipment] could not email the courier change to ${to} for order ${order?.id}: ${e?.message}. The waybill IS cancelled.`
    )
    return false
  }
}
