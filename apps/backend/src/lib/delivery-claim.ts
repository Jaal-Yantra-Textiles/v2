import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { uploadFilesWorkflow } from "@medusajs/medusa/core-flows"

import { ORDER_APPROVAL_MODULE } from "../modules/order-approval"
import { ORDER_DESK_EMAIL } from "./order-approval/order-approval"
import { DEFAULT_REPLY_TO, UPDATES_FROM_EMAIL } from "./email-senders"
import { isStoreInstance } from "./instance-profile"
import { storeEmailSendContext } from "./store-email-templates/send-context"

/**
 * #2732 — the buyer's 7-day claim: damage in transit, or a piece that does not
 * match the approved photos, reported with photos within 7 days of delivery.
 *
 * Recording only. We are alerted (feed + order desk email); whether to
 * replace, credit or refund is decided by a person (refunds are manual).
 */

export const CLAIM_WINDOW_DAYS = 7
export const CLAIM_MAX_PHOTOS = 5
export const CLAIM_KINDS = ["transit_damage", "not_as_approved"] as const
export type ClaimKind = (typeof CLAIM_KINDS)[number]

export const CLAIM_KIND_LABEL: Record<ClaimKind, string> = {
  transit_damage: "Damaged in transit",
  not_as_approved: "Does not match the approved photos",
}

const DAY_MS = 24 * 60 * 60 * 1000

export type ClaimWindow = {
  open: boolean
  delivered_at: string | null
  closes_at: string | null
  /** Why a claim cannot be made now, in words for the buyer. */
  reason: string | null
}

/**
 * PURE — the claim window. It opens when a (non-cancelled) parcel of the order
 * is delivered and closes 7 days after the LATEST delivery, so a second parcel
 * gets its own 7 days.
 */
export function claimWindow(order: any, now: Date): ClaimWindow {
  const live = (order?.fulfillments || []).filter((f: any) => f && !f.canceled_at)
  const times = live
    .map((f: any) => f.delivered_at)
    .filter(Boolean)
    .map((d: any) => new Date(d).getTime())
    .filter((t: number) => Number.isFinite(t))
  if (!times.length) {
    return { open: false, delivered_at: null, closes_at: null, reason: "This order has not been delivered yet." }
  }
  const delivered = Math.max(...times)
  const closes = delivered + CLAIM_WINDOW_DAYS * DAY_MS
  const open = now.getTime() <= closes
  return {
    open,
    delivered_at: new Date(delivered).toISOString(),
    closes_at: new Date(closes).toISOString(),
    reason: open ? null : `Problems can be reported within ${CLAIM_WINDOW_DAYS} days of delivery. That time has passed.`,
  }
}

export type ClaimInput = {
  kind: unknown
  description: unknown
  email: unknown
  photoCount: number
}

/** PURE — validate what the buyer sent. Returns the cleaned values or a message. */
export function validateClaimInput(
  input: ClaimInput,
  orderEmail: string | null | undefined
): { ok: true; kind: ClaimKind; description: string; email: string } | { ok: false; message: string } {
  const kind = String(input.kind ?? "") as ClaimKind
  if (!CLAIM_KINDS.includes(kind)) {
    return { ok: false, message: "Choose what went wrong: damaged in transit, or not matching the approved photos." }
  }
  const description = String(input.description ?? "").trim()
  if (description.length < 10) {
    return { ok: false, message: "Tell us what is wrong in a sentence or two." }
  }
  if (description.length > 2000) {
    return { ok: false, message: "Please keep the description under 2,000 characters." }
  }
  const email = String(input.email ?? "").trim().toLowerCase()
  if (!email || !orderEmail || email !== String(orderEmail).trim().toLowerCase()) {
    return { ok: false, message: "Enter the email address you placed the order with." }
  }
  if (input.photoCount < 1) {
    return { ok: false, message: "Add at least one photo of the problem." }
  }
  if (input.photoCount > CLAIM_MAX_PHOTOS) {
    return { ok: false, message: `Add up to ${CLAIM_MAX_PHOTOS} photos.` }
  }
  return { ok: true, kind, description, email }
}

const IMAGE_MIME = /^image\/(jpeg|png|webp|heic|heif|gif|avif)$/i

export const CLAIM_ORDER_FIELDS = [
  "id",
  "display_id",
  "email",
  "status",
  "shipping_address.first_name",
  "fulfillments.id",
  "fulfillments.delivered_at",
  "fulfillments.canceled_at",
]

async function loadOrder(container: any, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: CLAIM_ORDER_FIELDS, filters: { id: orderId } })
  return data?.[0] ?? null
}

/** What the buyer's order page shows: the window and their claims so far. */
export async function getClaimsForBuyer(container: any, orderId: string, now = new Date()) {
  const order = await loadOrder(container, orderId)
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
  const claims = await container.resolve(ORDER_APPROVAL_MODULE).listClaimsForOrder(orderId)
  return {
    window: claimWindow(order, now),
    claims: (claims || []).map((c: any) => ({
      id: c.id,
      kind: c.kind,
      status: c.status,
      created_at: c.created_at,
    })),
  }
}

type UploadedFile = { originalname: string; mimetype: string; buffer: Buffer; size: number }

export async function fileDeliveryClaim(
  container: any,
  input: { order_id: string; kind: unknown; description: unknown; email: unknown; files: UploadedFile[]; now?: Date }
) {
  const now = input.now ?? new Date()
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const order = await loadOrder(container, input.order_id)
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")

  const window = claimWindow(order, now)
  if (!window.open) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, window.reason || "Claims are closed.")

  const files = (input.files || []).filter(Boolean)
  const checked = validateClaimInput(
    { kind: input.kind, description: input.description, email: input.email, photoCount: files.length },
    order.email
  )
  if (!checked.ok) throw new MedusaError(MedusaError.Types.INVALID_DATA, checked.message)
  const notImage = files.find((f) => !IMAGE_MIME.test(f.mimetype || ""))
  if (notImage) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `"${notImage.originalname}" is not a photo. Add JPG, PNG or WebP images.`)
  }

  const { result: uploaded } = await uploadFilesWorkflow(container).run({
    input: {
      files: files.map((f) => ({
        filename: `claim-${order.display_id ?? order.id}-${f.originalname}`,
        mimeType: f.mimetype,
        content: f.buffer.toString("base64"),
        access: "public" as const,
      })),
    },
  })
  const photos = (uploaded || []).map((u: any, i: number) => ({ url: u.url, filename: files[i]?.originalname ?? null }))

  const svc: any = container.resolve(ORDER_APPROVAL_MODULE)
  const claim = await svc.createDeliveryClaims({
    order_id: order.id,
    kind: checked.kind,
    description: checked.description,
    photos,
    contact_email: checked.email,
    status: "open",
    delivered_at: window.delivered_at ? new Date(window.delivered_at) : null,
  })

  await alertDesk(container, order, claim, logger, now)
  logger?.info?.(`[delivery-claim] ${claim.id} order=${order.id} kind=${claim.kind} photos=${photos.length}`)
  return claim
}

/** Exported for the unit test. */
export async function alertDesk(container: any, order: any, claim: any, logger: any, now: Date) {
  const label = CLAIM_KIND_LABEL[claim.kind as ClaimKind] || claim.kind
  const name = order?.shipping_address?.first_name || order?.email || "A buyer"
  const title = `${name} reported a problem with order #${order.display_id ?? ""}: ${label}`
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      data: {
        title,
        description: `"${claim.description}" — ${(claim.photos || []).length} photo(s). Decide: replace, credit or refund (by hand).`,
        metadata: {
          kind: "delivery_claim_filed",
          order_id: order.id,
          delivery_claim_id: claim.id,
          claim_kind: claim.kind,
          severity: "warning",
          action_required: true,
        },
      },
    })
  } catch (e: any) {
    logger?.warn?.(`[delivery-claim] feed alert failed for ${claim.id}: ${e?.message ?? e}`)
  }

  const storeContext = await storeEmailSendContext(container)
  const envelope = deliveryClaimDeskEnvelope({
    storeInstance: isStoreInstance(),
    shopEmail: storeContext?.store?.support_email ?? null,
    buyerEmail: claim.contact_email || order.email || null,
  })
  const to = envelope.to
  const backendUrl = process.env.MEDUSA_ADMIN_BACKEND_URL || process.env.BACKEND_URL || ""
  const orderUrl = backendUrl ? `${backendUrl.replace(/\/$/, "")}/app/orders/${order.id}` : ""
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)
  const photosHtml = (claim.photos || [])
    .map((p: any) => `<a href="${esc(p.url)}"><img src="${esc(p.url)}" width="160" style="margin:4px;border-radius:6px"/></a>`)
    .join("")
  const html =
    `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:600px;color:#18181b">` +
    `<p><strong>${esc(title)}</strong></p>` +
    `<p>Buyer: ${esc(String(claim.contact_email || order.email || ""))}<br/>Delivered: ${esc(String(claim.delivered_at ? new Date(claim.delivered_at).toISOString().slice(0, 10) : "?"))}</p>` +
    `<p style="white-space:pre-wrap">${esc(claim.description)}</p><div>${photosHtml}</div>` +
    (orderUrl ? `<p><a href="${esc(orderUrl)}">Open the order</a></p>` : "") +
    `<p style="font-size:12px;color:#71717a">Claim ${esc(claim.id)} · ${now.getFullYear()}</p></div>`
  if (!to) {
    logger?.warn?.(`[delivery-claim] no shop address to email claim ${claim.id} to (set STORE_SUPPORT_EMAIL)`)
    return
  }
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to,
      channel: "email",
      template: "delivery-claim-filed",
      idempotency_key: `delivery-claim:${claim.id}`,
      data: {
        _template_subject: title,
        _template_html_content: html,
        _template_from: envelope.from,
        _template_reply_to: envelope.reply_to,
        _template_processed: true,
      },
    } as any)
  } catch (e: any) {
    logger?.warn?.(`[delivery-claim] desk email failed for ${claim.id}: ${e?.message ?? e}`)
  }
}

/**
 * PURE: who the "a buyer filed a delivery claim" email goes to and from.
 *
 * On JYT: to the order desk, from the updates address. On a dedicated store
 * the claim is the shop's to decide, so it goes to the shop's own address and
 * from the instance's own sender (an empty template sender makes the provider
 * use RESEND_FROM_EMAIL / MAILJET_FROM_EMAIL, as #3105's shop emails do). It
 * used to go to JYT's desk from JYT's address on every store.
 * Replies go to the buyer either way.
 */
export function deliveryClaimDeskEnvelope(input: {
  storeInstance: boolean
  shopEmail: string | null
  buyerEmail: string | null
  env?: Record<string, string | undefined>
}): { to: string; from: string; reply_to: string } {
  const env = input.env ?? process.env
  if (input.storeInstance) {
    const to = (env.ADMIN_NOTIFY_EMAIL || "").trim() || input.shopEmail || ""
    return { to, from: "", reply_to: input.buyerEmail || input.shopEmail || "" }
  }
  return {
    to: env.ADMIN_NOTIFY_EMAIL || ORDER_DESK_EMAIL,
    from: UPDATES_FROM_EMAIL,
    reply_to: input.buyerEmail || DEFAULT_REPLY_TO,
  }
}

/** Admin: accept or decline a claim with a note. Money stays a separate, manual step. */
export async function resolveDeliveryClaim(
  container: any,
  input: { claim_id: string; status: unknown; note?: unknown; actor?: string | null; now?: Date }
) {
  const status = String(input.status ?? "")
  if (status !== "accepted" && status !== "declined") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "status must be 'accepted' or 'declined'")
  }
  const note = String(input.note ?? "").trim()
  if (status === "declined" && !note) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say why the claim is declined.")
  }
  const svc: any = container.resolve(ORDER_APPROVAL_MODULE)
  const [claim] = await svc.listDeliveryClaims({ id: input.claim_id })
  if (!claim) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Claim not found")
  if (claim.status !== "open") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This claim is already ${claim.status}.`)
  }
  return await svc.updateDeliveryClaims({
    id: claim.id,
    status,
    resolution_note: note || null,
    resolved_at: input.now ?? new Date(),
    resolved_by: input.actor ?? null,
  })
}
