/**
 * The order email to a partner, and the private link in it (founder,
 * 2026-12-31 and 2027-01-01).
 *
 * Every inventory order SENT to a partner also goes to them by email: the
 * lines, the total, where to deliver, and three buttons (Confirm, Cancel,
 * Ship). The buttons open one page for that one order, with no sign-in.
 *
 * - The email is sent by the visual flow "Partner order email" through its
 *   node `partner_order_email`. The flow's Active switch is the on/off.
 * - It goes ONCE per order and partner: the link row is unique per pair and is
 *   created before the email, so a second run finds it and sends nothing.
 * - The link is 32 random bytes; only its sha256 is stored. It dies after
 *   30 days, or when revoked, or when the order is no longer this partner's.
 * - Opening the link (a GET) never changes anything: mail scanners open every
 *   link. Each button only chooses what the page shows first; the partner
 *   then presses the button on the page, which is a POST.
 * - Confirm is the portal's Start, Cancel is the admin's cancel, Ship is the
 *   portal's Ship (a courier booked on JYT's account): the same code as those
 *   doors, with the same limits.
 * - Ship spends money, from a page with no sign-in. So on top of the portal's
 *   rules: the order must be confirmed first, the link books ONCE (the moment
 *   is taken in the database before anything is booked), Ship is closed on the
 *   link as soon as the order has any booking, the partner must have seen the
 *   summary (`confirmed: true`), and the POST is rate-limited.
 */
import crypto from "crypto"

import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { cancelInventoryOrderWorkflow } from "../workflows/inventory_orders/cancel-inventory-order"
import { getShiprocketRatesForInventoryOrder } from "../workflows/inventory_orders/shiprocket-rates"
import { resolveInventoryOrderDestination } from "../workflows/inventory_orders/lib/order-destination"
import { formatLineAmount, formatMoney } from "../workflows/inventory_orders/lib/order-whatsapp-text"
import { recordInventoryOrderActivity } from "../workflows/inventory_orders/lib/record-inventory-order-activity"
import { isShipmentAllowed } from "../workflows/inventory_orders/lib/shipment-guard"
import { UPDATES_FROM_EMAIL, partnerOrderReplyTo } from "./email-senders"
import { emailPartner } from "./estimate-emails"
import { orderParcelEnds } from "./courier-booking/book"
import { carrierDisplayName, PUBLIC_STATUS_LABELS, publicStatusFromStored } from "./public-tracking"
import { safeTrackingLink } from "../modules/fullfilled_orders/lib/parcel"
import { priceParcel, priceView, readPriceQuery } from "./courier-booking/price"
import { clientIpOf, createFixedWindowLimiter, tooManyRequestsMessage } from "./design-access/rate-limits"
import {
  PartnerInventoryShipmentBody,
  bookInventoryOrderShipmentAsPartner,
  partnerShipmentCarriers,
} from "./inventory-order-partner-shipment"
import { startInventoryOrderAsPartner } from "./inventory-order-partner-start"

const DAY = 24 * 60 * 60 * 1000
/** How long the link in the email works. */
export const PARTNER_ORDER_LINK_DAYS = 30
export const PARTNER_ORDER_LINK_ACTIONS = ["confirm", "cancel", "ship"] as const
export type PartnerOrderLinkAction = (typeof PARTNER_ORDER_LINK_ACTIONS)[number]

export const hashPartnerOrderToken = (raw: string): string => crypto.createHash("sha256").update(raw).digest("hex")

/** `raw` goes in the email and nowhere else; `hash` is what is stored. */
export function mintPartnerOrderToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(32).toString("base64url")
  return { raw, hash: hashPartnerOrderToken(raw) }
}

/** The order number a partner reads: the same one the WhatsApp message carries. */
export const partnerOrderRef = (orderId: string): string => String(orderId).slice(-6).toUpperCase()

const portal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/+$/, "")

/** PURE. The page of the link; with `action`, the page opens on that choice. Nothing happens until its button is pressed. */
export const partnerOrderLinkUrl = (rawToken: string, action?: PartnerOrderLinkAction): string =>
  `${portal()}/order-link/${encodeURIComponent(rawToken)}${action ? `?action=${action}` : ""}`

export type PartnerOrderLinkState = "live" | "expired" | "revoked"

/** PURE. */
export function partnerOrderLinkState(
  link: { expires_at?: Date | string | null; revoked_at?: Date | string | null },
  now: Date
): PartnerOrderLinkState {
  if (link.revoked_at) return "revoked"
  if (!link.expires_at || new Date(link.expires_at).getTime() <= now.getTime()) return "expired"
  return "live"
}

const btn = (href: string, label: string, dark = false) =>
  `<a href="${href}" style="display:inline-block;margin:0 8px 8px 0;background:${dark ? "#18181b" : "#ffffff"};color:${dark ? "#ffffff" : "#18181b"};border:1px solid #18181b;text-decoration:none;font-size:13px;padding:10px 16px;border-radius:8px">${label}</a>`
const para = (t: string) => `<p style="font-size:14px;line-height:1.6;color:#3f3f46">${t}</p>`

/**
 * The words are the founder's (2026-12-31), sentence for sentence. The three
 * button names are his too (2027-01-01). Staff can change the copy in admin
 * under this key; the built-in is what goes when there is no admin row.
 */
export const PARTNER_ORDER_EMAIL_TEMPLATE = {
  template_key: "partner-inventory-order",
  name: "Partner — A new order from us",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject: "New order from Jaal Yantra Textiles: {{{order_ref}}}",
  variables: {
    partner_name: "The partner",
    order_ref: "Order number",
    lines: "List of { title, amount }: the item, then quantity and price",
    total: "Total, may be empty (a sample has none)",
    place: "Where to deliver, may be empty",
    order_url: "The private page of this order (no sign-in)",
    confirm_url: "The same page, opened on Confirm",
    cancel_url: "The same page, opened on Cancel",
    ship_url: "The same page, opened on Ship",
    current_year: "Year",
  },
  html_content:
    `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b">` +
    para(`Hello {{partner_name}},`) +
    para(`We would like to order these from you:`) +
    `<table style="font-size:14px;line-height:1.6;color:#3f3f46;border-collapse:collapse">{{#each lines}}<tr><td style="padding:2px 16px 2px 0;vertical-align:top">{{title}}</td><td style="padding:2px 0;white-space:nowrap;vertical-align:top">{{amount}}</td></tr>{{/each}}</table>` +
    `{{#if total}}${para(`Total: {{total}}.`)}{{/if}}` +
    `{{#if place}}${para(`Deliver to: {{place}}.`)}{{/if}}` +
    `<p style="margin:20px 0 4px">${btn("{{order_url}}", "Open this order", true)}</p>` +
    `<p style="margin:0 0 12px">${btn("{{confirm_url}}", "Confirm")}${btn("{{cancel_url}}", "Cancel")}${btn("{{ship_url}}", "Ship")}</p>` +
    // Founder, 2027-01-01: "and send us your bill" is out until a bill can be
    // sent from the page. "add the courier and tracking number" became "book
    // the courier" when Ship became a booking: THAT ONE PHRASE IS NOT YET
    // APPROVED (see the PR text).
    para(`On that page you can confirm the order, tell us what you cannot supply, and book the courier. You do not need to sign in.`) +
    para(`You can also just reply to this email. Your reply reaches us and is saved with this order.`) +
    para(`You can use the Jaal Yantra app or the partner website for the same things, but it is fine to coordinate here.`) +
    `<p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · {{current_year}}</p></div>`,
}

const oneLine = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim()

type OrderForPartner = {
  id: string
  ref: string
  status: string
  is_sample: boolean
  partner_ids: string[]
  lines: { title: string; amount: string }[]
  total: string | null
  place: string | null
  /** Bookings that are not cancelled. No tracking number yet while our team is still booking it. */
  shipments: {
    carrier: string
    /** "India Post", never the stored id. */
    carrier_name: string
    tracking_number: string | null
    tracking_url: string | null
    status: string
    /** Where the parcel is, in words. */
    status_label: string
  }[]
  cancellation_reason: string | null
}

/** The order as the partner may read it. Null when it is gone. */
export async function readOrderForPartner(container: any, orderId: string): Promise<OrderForPartner | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "status",
      "is_sample",
      "total_price",
      "currency_code",
      "cancellation_reason",
      "partner.id",
      "orderlines.quantity",
      "orderlines.price",
      "orderlines.material_name",
      "orderlines.inventory_items.title",
      "orderlines.inventory_items.unit_of_measure",
      "inventory_shipments.carrier",
      "inventory_shipments.awb",
      "inventory_shipments.status",
      "inventory_shipments.tracking_url",
    ],
    filters: { id: orderId },
  })
  const o = data?.[0]
  if (!o) return null
  const facts = { is_sample: !!o.is_sample, currency_code: o.currency_code }
  const lines = ((o.orderlines ?? []) as any[])
    .filter((l) => l && Number(l.quantity) > 0)
    .map((l) => {
      const item = (l.inventory_items ?? [])[0] ?? {}
      return {
        title: oneLine(item.title || l.material_name) || "Item",
        amount: formatLineAmount({ title: "", quantity: Number(l.quantity) || 0, unit: item.unit_of_measure ?? null, price: Number(l.price) || 0 }, facts),
      }
    })
  const total = !o.is_sample && Number(o.total_price) > 0 ? formatMoney(Number(o.total_price), o.currency_code) : null

  let place: string | null = null
  try {
    const locationId = await resolveInventoryOrderDestination(container, orderId)
    if (locationId) {
      const { data: locations } = await query.graph({
        entity: "stock_location",
        fields: ["id", "name", "address.address_1", "address.city", "address.postal_code"],
        filters: { id: locationId },
      })
      const l = locations?.[0]
      place = [l?.name, l?.address?.address_1, [l?.address?.city, l?.address?.postal_code].map(oneLine).filter(Boolean).join(" ")]
        .map(oneLine)
        .filter(Boolean)
        .join(", ") || null
    }
  } catch {
    // The place is a courtesy line: the order is readable without it.
  }

  const partners = !o.partner ? [] : Array.isArray(o.partner) ? o.partner : [o.partner]
  const shipments = !o.inventory_shipments ? [] : Array.isArray(o.inventory_shipments) ? o.inventory_shipments : [o.inventory_shipments]
  return {
    id: o.id,
    ref: partnerOrderRef(o.id),
    status: String(o.status),
    is_sample: !!o.is_sample,
    partner_ids: partners.map((p: any) => p?.id).filter(Boolean),
    lines,
    total,
    place,
    shipments: shipments
      .filter((s: any) => s && String(s.status ?? "").toLowerCase() !== "cancelled")
      .map((s: any) => ({
        carrier: String(s.carrier ?? ""),
        carrier_name: carrierDisplayName(s.carrier),
        tracking_number: s.awb ? String(s.awb) : null,
        // https only: this page is read without a sign-in.
        tracking_url: s.awb ? safeTrackingLink(s.tracking_url) : null,
        status: String(s.status ?? ""),
        status_label: partnerOrderParcelStatus(s.status),
      })),
    cancellation_reason: o.cancellation_reason ?? null,
  }
}

/** PURE: a parcel's stored status in the words the order page shows. A parcel not booked yet is never "Booked". */
export const partnerOrderParcelStatus = (status: unknown): string =>
  String(status ?? "").toLowerCase() === "booking_pending" ? "Being booked" : PUBLIC_STATUS_LABELS[publicStatusFromStored(status)]

export type PartnerOrderEmailOutcome =
  | { sent: true; link_id: string; to: string[] }
  | { sent: false; reason: "already_sent" | "order_not_found" | "not_this_partners_order" | "no_lines" | "no_email_address" | "not_sent" }

const isUniqueViolation = (e: any) =>
  e?.code === "23505" || /unique|duplicate|already exists/i.test(String(e?.message ?? ""))

/**
 * Email one order to the partner it was sent to. Once: a second call for the
 * same order and partner answers `already_sent` and sends nothing.
 */
export async function emailOrderToPartner(
  container: any,
  input: { inventory_order_id: string; partner_id: string },
  now = new Date()
): Promise<PartnerOrderEmailOutcome> {
  const orders: any = container.resolve(ORDER_INVENTORY_MODULE)
  const order = await readOrderForPartner(container, input.inventory_order_id)
  if (!order) return { sent: false, reason: "order_not_found" }
  if (!order.partner_ids.includes(input.partner_id)) return { sent: false, reason: "not_this_partners_order" }
  if (!order.lines.length) return { sent: false, reason: "no_lines" }

  const pair = { inventory_order_id: order.id, partner_id: input.partner_id, revoked_at: null }
  const [before] = await orders.listPartnerOrderLinks(pair, { take: 1 })
  if (before) return { sent: false, reason: "already_sent" }

  // The claim. Two runs at once: the unique index lets one in.
  const token = mintPartnerOrderToken()
  let link: any
  try {
    link = await orders.createPartnerOrderLinks({
      inventory_order_id: order.id,
      partner_id: input.partner_id,
      token_hash: token.hash,
      order_ref: order.ref,
      expires_at: new Date(now.getTime() + PARTNER_ORDER_LINK_DAYS * DAY),
    })
  } catch (e: any) {
    if (isUniqueViolation(e)) return { sent: false, reason: "already_sent" }
    throw e
  }

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({ entity: "partner", fields: ["id", "name"], filters: { id: input.partner_id } })
  const partnerName = oneLine(partners?.[0]?.name)
  // A reply must reach the mailbox that is read, not the general one: see lib/partner-order-reply.ts.
  const replyTo = partnerOrderReplyTo(order.ref)

  const to = await emailPartner(container, {
    partner_id: input.partner_id,
    template: PARTNER_ORDER_EMAIL_TEMPLATE as any,
    data: (firstName) => ({
      partner_name: partnerName || oneLine(firstName) || "there",
      order_ref: order.ref,
      lines: order.lines,
      total: order.total ?? "",
      place: order.place ?? "",
      order_url: partnerOrderLinkUrl(token.raw),
      confirm_url: partnerOrderLinkUrl(token.raw, "confirm"),
      cancel_url: partnerOrderLinkUrl(token.raw, "cancel"),
      ship_url: partnerOrderLinkUrl(token.raw, "ship"),
      current_year: String(now.getFullYear()),
      _template_reply_to: replyTo,
    }),
    trigger_type: "partner_order_email",
    inquiry_id: order.id,
    resource_type: "inventory_order",
    key: `partner-order-email:${link.id}`,
  })
  if (!to.length) {
    // Nothing went (no address, or the send failed). The raw link is lost with
    // this call, so the claim is given back: a later run can send it.
    await orders.deletePartnerOrderLinks(link.id)
    const { data: admins } = await query.graph({ entity: "partners", fields: ["id", "admins.email", "admins.is_active"], filters: { id: input.partner_id } })
    const anyAddress = ((admins?.[0]?.admins ?? []) as any[]).some((a) => a?.email && a?.is_active !== false)
    return { sent: false, reason: anyAddress ? "not_sent" : "no_email_address" }
  }
  await orders.updatePartnerOrderLinks({ id: link.id, emailed_to: to, emailed_at: now })
  await recordInventoryOrderActivity(container, {
    inventory_order_id: order.id,
    activity_type: "system",
    kind: "partner_order_email_sent",
    actor_type: "scheduled_flow",
    partner_id: input.partner_id,
    summary: `Order emailed to the partner (${to.length} address${to.length === 1 ? "" : "es"}), with a private link that works until ${new Date(now.getTime() + PARTNER_ORDER_LINK_DAYS * DAY).toISOString().slice(0, 10)}`,
    payload: { link_id: link.id },
  })
  return { sent: true, link_id: link.id, to }
}

const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "This link does not exist.")

/** The link row of a raw token. A token nobody minted: NOT_FOUND, the same answer for every wrong one. */
export async function findPartnerOrderLink(container: any, rawToken: string): Promise<any> {
  const raw = String(rawToken ?? "")
  if (raw.length < 20 || raw.length > 200) throw notFound()
  const [link] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPartnerOrderLinks({ token_hash: hashPartnerOrderToken(raw) }, { take: 1 })
  if (!link) throw notFound()
  return link
}

export type PartnerOrderLinkView = {
  /** `gone`: the order is no longer this partner's (or was deleted). */
  state: PartnerOrderLinkState | "gone"
  expires_at: string | null
  order: null | (Omit<OrderForPartner, "id" | "partner_ids"> & { can: Record<PartnerOrderLinkAction, boolean> })
}

/** PURE. Why Ship is closed on this link, or null when it is open. */
export function partnerOrderLinkShipClosed(
  status: string,
  link: { ship_claimed_at?: Date | string | null },
  bookings: number
): "confirm_first" | "booked" | "not_now" | null {
  if (status === "Pending") return "confirm_first"
  if (!isShipmentAllowed(status)) return "not_now"
  // One booking from a link, ever; and none once the order has a booking at all.
  if (link.ship_claimed_at || bookings > 0) return "booked"
  return null
}

const SHIP_CLOSED_WORDS = {
  confirm_first: "Please confirm the order first.",
  booked: "A courier is already booked for this order.",
  not_now: "This order can no longer be shipped here.",
} as const

/** PURE. What the partner may do now. The actions check again themselves. */
export const partnerOrderLinkCan = (
  status: string,
  link: { ship_claimed_at?: Date | string | null } = {},
  bookings = 0
): Record<PartnerOrderLinkAction, boolean> => ({
  confirm: status === "Pending",
  // Before work starts only: after that it is a talk with our team.
  cancel: status === "Pending",
  ship: partnerOrderLinkShipClosed(status, link, bookings) === null,
})

/** What the page shows. Reads only. A dead link shows no order. */
export async function viewPartnerOrderLink(container: any, link: any, now = new Date()): Promise<PartnerOrderLinkView> {
  const state = partnerOrderLinkState(link, now)
  const expires_at = link.expires_at ? new Date(link.expires_at).toISOString() : null
  if (state !== "live") return { state, expires_at, order: null }
  const order = await readOrderForPartner(container, link.inventory_order_id)
  if (!order || !order.partner_ids.includes(link.partner_id)) return { state: "gone", expires_at, order: null }
  const { id: _id, partner_ids: _p, ...shown } = order
  return { state, expires_at, order: { ...shown, can: partnerOrderLinkCan(order.status, link, order.shipments.length) } }
}

/** A live link on an order that is still this partner's, or the error the page shows. */
async function liveOrder(container: any, link: any, now: Date): Promise<OrderForPartner> {
  const state = partnerOrderLinkState(link, now)
  if (state !== "live") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, state === "expired" ? "This link has expired." : "This link no longer works.")
  }
  const order = await readOrderForPartner(container, link.inventory_order_id)
  if (!order || !order.partner_ids.includes(link.partner_id)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This link no longer works.")
  }
  return order
}

const viaLink = (container: any, link: any, kind: string, summary: string, payload: Record<string, any> = {}) =>
  recordInventoryOrderActivity(container, {
    inventory_order_id: link.inventory_order_id,
    activity_type: "lifecycle_event",
    kind,
    actor_type: "partner",
    actor_id: link.partner_id,
    partner_id: link.partner_id,
    summary,
    payload: { link_id: link.id, ...payload },
  })

/**
 * One action at a time per order. Confirm and Cancel each read the order
 * ("is it still Pending?") and then change it. Pressed at the very same
 * moment, both read Pending and both went through: the partner was told
 * "confirmed" on an order that ended up cancelled. A database lock named
 * after the order is held while one of them runs, on whichever server it
 * lands. The second does not wait for it (a queue of waiting presses would
 * each hold a database connection): it is told to try again, and by then the
 * order says what happened.
 */
export const ORDER_BUSY_WORDS = "This order is being updated. Please try again in a moment."
async function oneAtATime<T>(container: any, orderId: string, work: () => Promise<T>): Promise<T> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  return pg.transaction(async (trx: any) => {
    const got = await trx.raw("select pg_try_advisory_xact_lock(hashtext(?)) as got", [`partner-order-link:${orderId}`])
    if (!got?.rows?.[0]?.got) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, ORDER_BUSY_WORDS)
    return work()
  })
}

/** Confirm = the portal's Start. */
export async function confirmOrderViaLink(container: any, link: any, now = new Date()): Promise<void> {
  return oneAtATime(container, link.inventory_order_id, () => confirmOrder(container, link, now))
}

async function confirmOrder(container: any, link: any, now: Date): Promise<void> {
  const order = await liveOrder(container, link, now)
  if (order.status !== "Pending") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order is already confirmed.")
  }
  const started = await startInventoryOrderAsPartner(container, order.id)
  if (!started.ok) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, String(started.body?.error || "This order cannot be confirmed."))
  }
  await viaLink(container, link, "partner_link_confirmed", "The partner confirmed the order from the email link")
}

/** Cancel = the admin's cancel, and only before the order is confirmed. The reason is required. */
export async function cancelOrderViaLink(container: any, link: any, input: { reason: string }, now = new Date()): Promise<void> {
  const reason = oneLine(input.reason)
  if (!reason) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Please tell us why.")
  return oneAtATime(container, link.inventory_order_id, () => cancelOrder(container, link, reason, now))
}

async function cancelOrder(container: any, link: any, reason: string, now: Date): Promise<void> {
  const order = await liveOrder(container, link, now)
  if (order.status !== "Pending") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order can no longer be cancelled here. Reply to the email and we will help.")
  }
  const { errors } = await cancelInventoryOrderWorkflow(container).run({
    input: { orderId: order.id, reason: reason.slice(0, 1000), cancelledBy: link.partner_id },
    throwOnError: false,
  })
  if (errors?.length) throw errors[0].error
  await viaLink(container, link, "partner_link_cancelled", `The partner cancelled the order from the email link: ${reason.slice(0, 300)}`)
}

/**
 * What the Ship form of the link may send: the fields the portal's own Ship
 * form sends, checked by the portal's own rules, and nothing else. Left out on
 * purpose (a stranger holding the link must not choose them): another pickup
 * place, delivered quantities, cash on delivery, who pays the freight,
 * insurance. `.strict()`: an extra field is refused, not ignored.
 */
export const PARTNER_LINK_SHIP_FIELDS = [
  "carrier",
  "weight_grams",
  "dimensions_cm",
  "preferred_courier_id",
  "pickup_date",
  "pickup_time",
  "declared_value",
  "eway_bill",
  "notes",
] as const
export type PartnerLinkShipBody = Pick<PartnerInventoryShipmentBody, (typeof PARTNER_LINK_SHIP_FIELDS)[number]> & { confirmed: true }

/** Ship from one link: 5 tries in 10 minutes. Courier prices from one link: 30 in 10 minutes. Per address: 30 and 120. */
const MINUTES_10 = 10 * 60 * 1000
export const linkShipLimiter = createFixedWindowLimiter({ windowMs: MINUTES_10, max: 5 })
export const linkShipIpLimiter = createFixedWindowLimiter({ windowMs: MINUTES_10, max: 30 })
export const linkPriceLimiter = createFixedWindowLimiter({ windowMs: MINUTES_10, max: 30 })
export const linkPriceIpLimiter = createFixedWindowLimiter({ windowMs: MINUTES_10, max: 120 })

const limited = (perLink: typeof linkShipLimiter, perIp: typeof linkShipLimiter) => (req: any, res: any, next: () => void) => {
  // Counted on the token as it came, before it is looked up: guessing tokens is slowed too.
  const answers = [perLink.hit(hashPartnerOrderToken(String(req.params?.token ?? ""))), perIp.hit(clientIpOf(req))]
  const refused = answers.find((a) => !a.allowed)
  if (!refused) return next()
  res.setHeader("Retry-After", String(Math.ceil(refused.retryAfterMs / 1000)))
  res.status(429).json({ message: tooManyRequestsMessage(refused.retryAfterMs) })
}
export const partnerOrderLinkShipRateLimit = limited(linkShipLimiter, linkShipIpLimiter)
export const partnerOrderLinkPriceRateLimit = limited(linkPriceLimiter, linkPriceIpLimiter)

/** A live link whose order may be shipped from it now, or the sentence why not. */
async function shippableOrder(container: any, link: any, now: Date): Promise<OrderForPartner> {
  const order = await liveOrder(container, link, now)
  const closed = partnerOrderLinkShipClosed(order.status, link, order.shipments.length)
  if (closed) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, SHIP_CLOSED_WORDS[closed])
  return order
}

/** The couriers the Ship form offers: the portal's list. Reads only. */
export async function shipCarriersViaLink(container: any, link: any, now = new Date()) {
  const order = await shippableOrder(container, link, now)
  return partnerShipmentCarriers(container, order.id)
}

/** Courier prices for the parcel: the portal's "Get rates". Reads only; books nothing. */
export async function shipRatesViaLink(
  container: any,
  link: any,
  input: { carrier?: string; weightGrams?: number; dimensionsCm?: { length?: number; breadth?: number; height?: number } },
  now = new Date()
) {
  const order = await shippableOrder(container, link, now)
  return getShiprocketRatesForInventoryOrder(container, { orderId: order.id, ...input })
}

/** India Post's price for the parcel: the portal's price line. Reads only. */
export async function indiaPostPriceViaLink(container: any, link: any, query: unknown, now = new Date()) {
  const order = await shippableOrder(container, link, now)
  // From the partner's usual place only: a link does not choose another one.
  const { fromLocationId: _from, toLocationId: _to, ...parcel } = readPriceQuery(query)
  return priceView(await priceParcel(orderParcelEnds(container, order.id, undefined), parcel))
}

const TYPE_OF_STATUS: Record<number, string> = {
  400: MedusaError.Types.INVALID_DATA,
  403: MedusaError.Types.NOT_ALLOWED,
  404: MedusaError.Types.NOT_ALLOWED,
  409: MedusaError.Types.NOT_ALLOWED,
}

/**
 * Ship = the portal's Ship: a courier booked on JYT's account. ONCE per link.
 *
 * The order of things is the point:
 *   1. the link is live, the order is this partner's and confirmed, and it
 *      has no booking yet;
 *   2. the link's one Ship is TAKEN (a single conditional UPDATE: of two
 *      presses at the same moment, one gets it);
 *   3. only then is the courier booked, by the portal's own function;
 *   4. a clean refusal (a missing weight, a courier that does not serve the
 *      pincode) gives the Ship back, so the partner can correct and retry;
 *      anything else (a crash, a timeout) KEEPS it taken: the courier may
 *      have booked, and a second booking is the one thing this must not do.
 */
export async function shipOrderViaLink(container: any, link: any, input: PartnerLinkShipBody, now = new Date()): Promise<{ shipment: any }> {
  if (input?.confirmed !== true) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Please check the summary and confirm the booking.")
  }
  const order = await shippableOrder(container, link, now)

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const mine = () => pg("inventory_order_partner_link").where({ id: link.id })
  const taken = await mine().whereNull("ship_claimed_at").whereNull("deleted_at").update({ ship_claimed_at: now, updated_at: now })
  if (!taken) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, SHIP_CLOSED_WORDS.booked)

  const body: Record<string, any> = {}
  for (const k of PARTNER_LINK_SHIP_FIELDS) if ((input as any)[k] !== undefined) body[k] = (input as any)[k]

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({ entity: "partners", fields: ["id", "admins.email"], filters: { id: link.partner_id } })

  let answer: Awaited<ReturnType<typeof bookInventoryOrderShipmentAsPartner>>
  try {
    answer = await bookInventoryOrderShipmentAsPartner(container, {
      orderId: order.id,
      partnerId: link.partner_id,
      actingEmail: partners?.[0]?.admins?.[0]?.email || undefined,
      body,
    })
  } catch (e: any) {
    // The status guard refuses before anything is booked: give the Ship back.
    if (e?.type === MedusaError.Types.NOT_ALLOWED || e?.type === MedusaError.Types.INVALID_DATA) await mine().update({ ship_claimed_at: null })
    else {
      await viaLink(container, link, "partner_link_ship_unclear", "A courier booking from the email link did not answer. Check with the courier before booking again; the link books nothing more.").catch(() => undefined)
    }
    throw e
  }
  if (answer.status !== 200) {
    await mine().update({ ship_claimed_at: null })
    throw new MedusaError(TYPE_OF_STATUS[answer.status] ?? MedusaError.Types.NOT_ALLOWED, String(answer.body?.message || "The courier could not be booked."))
  }
  const shipment = answer.body.shipment ?? {}
  await mine().update({ shipment_id: shipment.id ?? shipment.shipment_id ?? null })
  await viaLink(container, link, "partner_link_shipped", `The partner booked ${oneLine(shipment.carrier || body.carrier) || "a courier"} from the email link`, {
    shipment_id: shipment.id ?? shipment.shipment_id ?? null,
  })
  return { shipment }
}
