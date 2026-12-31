import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { sendNotificationEmailWorkflow } from "../../email/workflows/send-notification-email"

/**
 * Email the team when a manual-carrier (India Post) booking moves:
 *   requested → a partner asked for a booking; someone must book it by hand
 *   booked    → staff filled in the AWB + label
 *   cancelled → the request or the booking was cancelled
 *
 * One DB email template per event (the codebase's pattern: one key per email,
 * e.g. `region-request-admin`). Templates live in the `email_templates` table,
 * not the repo; a missing row makes `fetchEmailTemplateStep` throw, which is
 * caught here like any other mail failure.
 *
 * Best-effort by contract: never throws. The booking, request or cancel has
 * already happened by the time this runs.
 */

export type ManualBookingAlertEvent = "requested" | "booked" | "cancelled"

export const MANUAL_BOOKING_ALERT_TEMPLATES: Record<ManualBookingAlertEvent, string> = {
  requested: "manual-booking-requested-admin",
  booked: "manual-booking-booked-admin",
  cancelled: "manual-booking-cancelled-admin",
}

export const DEFAULT_OPS_ALERT_EMAIL = "admin@jaalyantra.com"
const DEFAULT_ADMIN_BASE_URL = "https://v3.jaalyantra.com"

/** OPS_ALERT_EMAIL when it looks like an address, else admin@jaalyantra.com. */
export function resolveOpsAlertEmail(env: Record<string, string | undefined> = process.env): string {
  const raw = String(env.OPS_ALERT_EMAIL ?? "").trim()
  return raw && raw.includes("@") ? raw : DEFAULT_OPS_ALERT_EMAIL
}

/** Deep link to the admin inventory-order page (`/app/orders/inventory/:id`). */
export function adminInventoryOrderUrl(
  orderId: string,
  env: Record<string, string | undefined> = process.env
): string {
  return `${adminBaseUrl(env)}/app/orders/inventory/${orderId}`
}

/** Deep link to the admin production-run page. */
export const adminProductionRunUrl = (
  runId: string,
  env: Record<string, string | undefined> = process.env
): string => `${adminBaseUrl(env)}/app/production-runs/${runId}`

/** JYT's fabric on its way to makers. */
export const adminMaterialsUrl = (env: Record<string, string | undefined> = process.env): string => `${adminBaseUrl(env)}/app/jyt-materials`

const adminBaseUrl = (env: Record<string, string | undefined>): string =>
  (env.ADMIN_BASE_URL || env.MEDUSA_ADMIN_BACKEND_URL || env.BACKEND_URL || DEFAULT_ADMIN_BASE_URL).replace(/\/+$/, "")

export type ManualBookingAlertInput = {
  orderId: string
  /** Where staff open it; the inventory order's page unless given. */
  adminUrl?: string
  shipmentId: string
  carrier: string
  partnerId?: string | null
  partnerName?: string | null
  weightGrams?: number | null
  dimensionsCm?: Record<string, number | undefined | null> | null
  pickupDate?: string | null
  notes?: string | null
  requestedAt?: string | null
  requestedBy?: string | null
  // booked
  awb?: string | null
  trackingUrl?: string | null
  labelUrl?: string | null
  bookedBy?: string | null
  bookedAt?: string | null
  bookingNotes?: string | null
  // cancelled
  reason?: string | null
  cancelledBy?: string | null
  cancelledAt?: string | null
  previousStatus?: string | null
}

const carrierLabel = (carrier: string): string => {
  const c = String(carrier || "").toLowerCase()
  if (c === "india_post") return "India Post"
  if (c === "dtdc") return "DTDC"
  return c.charAt(0).toUpperCase() + c.slice(1)
}

const text = (v: unknown): string | null => {
  const s = v == null ? "" : String(v).trim()
  return s ? s : null
}

export function formatDimensions(d?: ManualBookingAlertInput["dimensionsCm"]): string | null {
  if (!d) return null
  const parts = [d.length, d.breadth, d.height]
  if (parts.every((n) => n == null)) return null
  return `${parts.map((n) => (n == null ? "?" : String(n))).join(" × ")} cm`
}

export function formatWeight(grams?: number | null): string | null {
  if (grams == null || !Number.isFinite(Number(grams))) return null
  const g = Number(grams)
  return g >= 1000 ? `${(g / 1000).toFixed(g % 1000 === 0 ? 0 : 2)} kg (${g} g)` : `${g} g`
}

/** Handlebars data for the template. Every optional field is null, never undefined. */
export function buildManualBookingAlertData(
  event: ManualBookingAlertEvent,
  input: ManualBookingAlertInput,
  env: Record<string, string | undefined> = process.env
): Record<string, any> {
  const carrier = carrierLabel(input.carrier)
  const partner = text(input.partnerName) || text(input.partnerId) || "Unknown partner"
  const subjectLine: Record<ManualBookingAlertEvent, string> = {
    requested: `${carrier} booking requested by ${partner}`,
    booked: `${carrier} booked for ${partner}: AWB ${text(input.awb) ?? "(none)"}`,
    cancelled: `${carrier} booking cancelled for ${partner}`,
  }
  return {
    event,
    title: subjectLine[event],
    partner_name: partner,
    partner_id: text(input.partnerId),
    order_id: input.orderId,
    admin_url: input.adminUrl ?? adminInventoryOrderUrl(input.orderId, env),
    shipment_id: input.shipmentId,
    carrier,
    carrier_code: String(input.carrier || "").toLowerCase(),
    weight_grams: input.weightGrams ?? null,
    weight: formatWeight(input.weightGrams),
    dimensions: formatDimensions(input.dimensionsCm),
    pickup_date: text(input.pickupDate),
    notes: text(input.notes),
    requested_at: text(input.requestedAt),
    requested_by: text(input.requestedBy),
    awb: text(input.awb),
    tracking_url: text(input.trackingUrl),
    label_url: text(input.labelUrl),
    booked_by: text(input.bookedBy),
    booked_at: text(input.bookedAt),
    booking_notes: text(input.bookingNotes),
    reason: text(input.reason),
    cancelled_by: text(input.cancelledBy),
    cancelled_at: text(input.cancelledAt),
    previous_status: text(input.previousStatus),
    was_booked: event === "cancelled" ? input.previousStatus !== "booking_pending" : null,
    current_year: `${new Date().getFullYear()}`,
  }
}

/** The order's partner name via the partner↔inventory-order link; null when unknown. */
async function lookupPartner(
  container: { resolve: (k: string) => any },
  orderId: string
): Promise<{ id: string | null; name: string | null }> {
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "inventory_orders",
      fields: ["id", "partner.id", "partner.name"],
      filters: { id: orderId },
    })
    const p = data?.[0]?.partner
    const partner = Array.isArray(p) ? p[0] : p
    return { id: partner?.id ?? null, name: partner?.name ?? null }
  } catch {
    return { id: null, name: null }
  }
}

export async function sendManualBookingAlert(
  container: MedusaContainer | { resolve: (k: string) => any },
  event: ManualBookingAlertEvent,
  input: ManualBookingAlertInput
): Promise<{ sent: boolean; to: string; reason: string | null }> {
  const to = resolveOpsAlertEmail()
  let logger: any = null
  try {
    logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  } catch {
    /* no logger */
  }
  try {
    let { partnerId, partnerName } = input
    if (!partnerName) {
      const found = await lookupPartner(container, input.orderId)
      partnerName = found.name
      partnerId = partnerId ?? found.id
    }
    const template = MANUAL_BOOKING_ALERT_TEMPLATES[event]
    const data = buildManualBookingAlertData(event, { ...input, partnerId, partnerName })
    await sendNotificationEmailWorkflow(container as any).run({
      input: { to, template, data },
    })
    logger?.info?.(`[manual-booking-alert] ${event} email sent to ${to} for ${input.orderId}`)
    return { sent: true, to, reason: null }
  } catch (e: any) {
    const reason = e?.message ? String(e.message) : String(e)
    logger?.warn?.(
      `[manual-booking-alert] ${event} email for ${input.orderId} (shipment ${input.shipmentId}) NOT sent to ${to}: ${reason}`
    )
    return { sent: false, to, reason }
  }
}
