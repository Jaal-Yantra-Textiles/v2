/**
 * A drop-ship maker acts on an order from WhatsApp (#3096 follow-up): Accept,
 * Decline (with a reason), Book the label (by replying with the parcel's
 * weight), Open the order.
 *
 * 🔒 Who may act: the partner is resolved from the SENDER'S number by the
 * message handler (`resolvePartnerByPhone`), and every action below loads the
 * order through `loadSupplierShipments(partnerId, orderId)` — the same
 * ownership check the app's routes use. A button carrying another maker's
 * order id, or tapped from another partner's phone, finds nothing and is
 * answered "not yours", with nothing written. The button id only NAMES the
 * order; it never grants anything.
 *
 * 🔁 A double tap is one action: accept and decline are no-ops on an order
 * already in that state, and a label is refused once one is booked.
 *
 * The actions themselves are the app's (`lib/dropship-maker-actions`), so the
 * two can never drift.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { MESSAGING_MODULE } from "../modules/messaging"

import { dropshipOrderLink } from "./dropship-maker-alerts"
import {
  acceptDropship,
  bookDropshipLabel,
  buyerChosenCarrier,
  declineDropship,
  whyCannotDecline,
} from "./dropship-maker-actions"
import { loadSupplierShipments } from "./dropship-supplier"
import { confirmDropship } from "./dropship-whatsapp-ai"

export const DS_PREFIX = "ds_"

/** `cy` / `cn` = Yes / No to a typed request that was asked back (`dropship-whatsapp-ai`). */
export type DropshipButtonAction = "acc" | "dec" | "lbl" | "open" | "dr" | "cy" | "cn"

/** Decline reasons offered on WhatsApp → the words the seller reads. */
export const DS_DECLINE_REASONS: Record<string, { title: string; text: string }> = {
  stock: { title: "Out of stock", text: "Out of stock" },
  time: { title: "Can't make it in time", text: "Cannot make it in time" },
  other: { title: "Other reason", text: "Cannot take this order (other reason)" },
}

/** PURE — a button id: `ds_acc_<orderId>`, or `ds_dr_<reason>_<orderId>` for a decline reason. */
export function dropshipButtonId(action: DropshipButtonAction, orderId: string, reason?: string): string {
  return action === "dr" ? `${DS_PREFIX}dr_${reason}_${orderId}` : `${DS_PREFIX}${action}_${orderId}`
}

/** PURE — read a button id back. Null when it is not one of ours. */
export function parseDropshipButtonId(
  id: string | null | undefined
): { action: DropshipButtonAction; order_id: string; reason?: string } | null {
  const s = String(id || "")
  if (!s.startsWith(DS_PREFIX)) return null
  const rest = s.slice(DS_PREFIX.length)
  const m = rest.match(/^(acc|dec|lbl|open|cy|cn)_(.+)$/)
  if (m) return { action: m[1] as DropshipButtonAction, order_id: m[2] }
  const r = rest.match(/^dr_([a-z]+)_(.+)$/)
  if (r && DS_DECLINE_REASONS[r[1]]) return { action: "dr", reason: r[1], order_id: r[2] }
  return null
}

/** PURE — the buttons under a NEW order message (max 3, titles ≤ 20 chars). */
export function newOrderButtons(orderId: string) {
  return [
    { id: dropshipButtonId("acc", orderId), title: "Accept" },
    { id: dropshipButtonId("dec", orderId), title: "Decline" },
    { id: dropshipButtonId("open", orderId), title: "Open order" },
  ]
}

/** PURE — the buttons once accepted. */
export function acceptedButtons(orderId: string) {
  return [
    { id: dropshipButtonId("lbl", orderId), title: "Book label" },
    { id: dropshipButtonId("open", orderId), title: "Open order" },
  ]
}

/** How long a "reply with the weight" ask stays live. */
export const LABEL_ASK_TTL_MS = 30 * 60 * 1000
export const PENDING_LABEL_KEY = "pending_dropship_label"

/**
 * PURE — a parcel weight in grams from a reply: "900", "900 g", "900gm",
 * "0.9 kg", "1.2kg". Null if it does not read as one (or is absurd).
 */
export function parseWeightGrams(text: string | null | undefined): number | null {
  const t = String(text || "").trim().toLowerCase().replace(/,/g, "")
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|kilogram|kilograms|g|gm|gms|gram|grams)?$/)
  if (!m) return null
  const n = Number(m[1])
  const grams = m[2]?.startsWith("k") ? n * 1000 : n
  if (!Number.isFinite(grams) || grams < 10 || grams > 50000) return null
  return Math.round(grams)
}

/** The sending side the handler gives us (already bound to the partner's thread). */
export type DsSender = {
  sendTextMessage: (to: string, text: string) => Promise<any>
  sendInteractiveMessage: (to: string, interactive: any) => Promise<any>
}

export type DsCtx = {
  scope: any
  wa: DsSender
  phone: string
  partnerId: string
  meta: Record<string, any>
  saveMeta: (meta: Record<string, any>) => Promise<void>
  /**
   * Take a pending ask out of the conversation ONLY if it is still the one this
   * message saw (same `asked_at`). True for exactly one of several racing
   * messages. The handler supplies the locked version (`claimConversationAsk`);
   * without it, the ask is cleared unconditionally (tests, old callers).
   */
  claimMeta?: (key: string, askedAt: string) => Promise<boolean>
}

/** Clear a pending ask; false when another message already took it. */
export async function claimAsk(ctx: DsCtx, key: string, askedAt: string): Promise<boolean> {
  if (ctx.claimMeta) return ctx.claimMeta(key, askedAt)
  const { [key]: _drop, ...rest } = ctx.meta
  await ctx.saveMeta({ ...rest, [key]: null })
  return true
}

/**
 * 🔴 Two WhatsApp messages answering the same ask (two "Yes" taps, two weight
 * replies) arrive as two webhook calls with different message ids, and a
 * read-then-write of the metadata lets BOTH see the ask (#3104 review). Under
 * a per-conversation advisory lock, re-read the conversation and clear the
 * ask only when it is still the one the caller saw. The second caller finds
 * it gone and does nothing.
 */
export async function claimConversationAsk(
  scope: any,
  conversationId: string | null,
  key: string,
  askedAt: string
): Promise<boolean> {
  if (!conversationId) return false
  const pg: any = scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const messaging: any = scope.resolve(MESSAGING_MODULE)
  return pg.transaction(async (trx: any) => {
    await trx.raw(`select pg_advisory_xact_lock(hashtext(?))`, [`wa-ask:${conversationId}`])
    const conv = await messaging.retrieveMessagingConversation(conversationId)
    const meta = (conv?.metadata || {}) as Record<string, any>
    if (!meta[key] || meta[key].asked_at !== askedAt) return false
    await messaging.updateMessagingConversations({ id: conversationId, metadata: { ...meta, [key]: null } })
    return true
  })
}

const errText = (e: any) => String(e?.message || e || "Something went wrong").slice(0, 300)
const isNotFound = (e: any) => e?.type === "not_found" || /not found/i.test(String(e?.message || ""))

const ref = (s: { display_id?: number | null; order_id: string }) =>
  s.display_id != null ? `#${s.display_id}` : s.order_id

/** A button tap with a `ds_` id. Returns the action name for the handler's result. */
export async function handleDropshipButton(ctx: DsCtx, buttonId: string): Promise<string> {
  const parsed = parseDropshipButtonId(buttonId)
  if (!parsed) return "ds_unknown"
  const { action, order_id } = parsed
  const link = dropshipOrderLink(order_id)

  const [shipment] = await loadSupplierShipments(ctx.scope, ctx.partnerId, { orderId: order_id }).catch(() => [])
  if (!shipment) {
    // Not theirs, cancelled, or another maker's: nothing is written.
    await ctx.wa.sendTextMessage(ctx.phone, "This order is not on your list (it may be cancelled, or not yours). Nothing was changed.")
    return "ds_not_found"
  }

  if (action === "cy" || action === "cn") {
    return confirmDropship(ctx, shipment, action === "cy")
  }

  if (action === "open") {
    await ctx.wa.sendTextMessage(ctx.phone, `Order ${ref(shipment)}: ${link}`)
    return "ds_open"
  }

  if (action === "acc") {
    if (shipment.status !== "new") {
      await ctx.wa.sendTextMessage(ctx.phone, `Order ${ref(shipment)} is already accepted. Nothing more to do here.`)
      return "ds_accept_already"
    }
    try {
      const out = await acceptDropship(ctx.scope, ctx.partnerId, order_id)
      const pay = out.supplier_pay?.amount
      await ctx.wa.sendInteractiveMessage(ctx.phone, {
        type: "button",
        body: {
          text:
            `Accepted order ${ref(shipment)}.` +
            (pay ? ` You will be paid ₹${pay.toLocaleString("en-IN")} once the courier has it.` : "") +
            ` When it is packed, tap "Book label" and reply with the parcel's weight.`,
        },
        action: { buttons: acceptedButtons(order_id).map((b) => ({ type: "reply", reply: b })) },
      })
      return "ds_accepted"
    } catch (e: any) {
      await ctx.wa.sendTextMessage(ctx.phone, `Could not accept order ${ref(shipment)}: ${errText(e)}`)
      return "ds_accept_failed"
    }
  }

  if (action === "dec") {
    const why = whyCannotDecline(shipment)
    if (why) {
      await ctx.wa.sendTextMessage(ctx.phone, why)
      return "ds_decline_refused"
    }
    await ctx.wa.sendInteractiveMessage(ctx.phone, {
      type: "list",
      header: { type: "text", text: "Why can't you take it?" },
      body: { text: `Order ${ref(shipment)}. The seller reads your reason and gets the order back.` },
      action: {
        button: "Choose reason",
        sections: [
          {
            title: "Reasons",
            rows: Object.entries(DS_DECLINE_REASONS).map(([k, v]) => ({
              id: dropshipButtonId("dr", order_id, k),
              title: v.title,
            })),
          },
        ],
      },
    })
    return "ds_decline_prompt"
  }

  if (action === "dr") {
    try {
      await declineDropship(ctx.scope, ctx.partnerId, order_id, DS_DECLINE_REASONS[parsed.reason!].text)
      await ctx.wa.sendTextMessage(ctx.phone, `Declined order ${ref(shipment)}. The seller has been told; it is off your list.`)
      return "ds_declined"
    } catch (e: any) {
      await ctx.wa.sendTextMessage(ctx.phone, `Could not decline order ${ref(shipment)}: ${errText(e)}`)
      return isNotFound(e) ? "ds_not_found" : "ds_decline_refused"
    }
  }

  // action === "lbl"
  if (!shipment.can_book) {
    await ctx.wa.sendTextMessage(
      ctx.phone,
      shipment.shipment?.awb
        ? `A label is already booked for order ${ref(shipment)}: AWB ${shipment.shipment.awb}.`
        : shipment.blocked_reason || `Order ${ref(shipment)} cannot be booked from here: ${link}`
    )
    return "ds_label_refused"
  }
  const carrier = await carrierFor(ctx.scope, order_id)
  if (!carrier) {
    // The buyer's courier is not one a maker can book: pick one in the app.
    await ctx.wa.sendTextMessage(ctx.phone, `Please book the label for order ${ref(shipment)} in the app: ${link}`)
    return "ds_label_in_app"
  }
  await ctx.saveMeta({
    ...ctx.meta,
    [PENDING_LABEL_KEY]: { order_id, carrier, asked_at: new Date().toISOString() },
  })
  await ctx.wa.sendTextMessage(
    ctx.phone,
    `Reply with the packed parcel's weight in grams (for example: 900) and I will book the ${carrier} label for order ${ref(shipment)}.`
  )
  return "ds_label_ask_weight"
}

/** PURE — is there a live "reply with the weight" ask in this conversation? */
export function pendingLabelAsk(meta: Record<string, any> | null | undefined, now = Date.now()) {
  const p = (meta as any)?.[PENDING_LABEL_KEY]
  if (!p?.order_id || !p?.carrier || !p?.asked_at) return null
  if (now - Date.parse(p.asked_at) > LABEL_ASK_TTL_MS) return null
  return p as { order_id: string; carrier: string; asked_at: string }
}

/**
 * A text reply while a weight ask is live. Returns null when the text is not
 * a weight (the handler then carries on as normal); otherwise the action.
 */
export async function handleDropshipWeightReply(ctx: DsCtx, text: string): Promise<string | null> {
  const ask = pendingLabelAsk(ctx.meta)
  if (!ask) return null
  const grams = parseWeightGrams(text)
  if (grams == null) return null
  // One reply books once: the ask is taken BEFORE the courier is called, and
  // only one of two racing replies can take it.
  if (!(await claimAsk(ctx, PENDING_LABEL_KEY, ask.asked_at))) return "ds_label_ask_taken"
  return bookLabelAndReply(ctx, ask.order_id, ask.carrier, grams)
}

/**
 * Book the label and tell the maker the result — the ONE booking path for every
 * WhatsApp route (the weight reply after "Book label", and "Yes" to a typed
 * request). The booking itself is the app's (`bookDropshipLabel`).
 */
export async function bookLabelAndReply(
  ctx: DsCtx,
  orderId: string,
  carrier: string,
  grams: number,
  dimensionsCm?: { length: number; width: number; height: number }
): Promise<string> {
  try {
    const out = await bookDropshipLabel(ctx.scope, ctx.partnerId, orderId, {
      carrier,
      weight_grams: grams,
      ...(dimensionsCm ? { dimensions_cm: dimensionsCm } : {}),
    })
    const awb = out.shipment?.shipment?.awb
    const tracking = out.shipment?.shipment?.tracking_url
    await ctx.wa.sendTextMessage(
      ctx.phone,
      `Label booked for order ${ref(out.shipment)} (${grams} g, ${carrier}). AWB: ${awb ?? "—"}. ` +
        (tracking ? `Track: ${tracking} ` : "") +
        `Print it here: ${dropshipOrderLink(orderId)}`
    )
    return "ds_label_booked"
  } catch (e: any) {
    await ctx.wa.sendTextMessage(ctx.phone, `Could not book the label: ${errText(e)}`)
    return isNotFound(e) ? "ds_not_found" : "ds_label_failed"
  }
}

export async function carrierFor(scope: any, orderId: string): Promise<string | null> {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query
    .graph({
      entity: "order",
      fields: ["id", "shipping_methods.data", "shipping_methods.shipping_option_id"],
      filters: { id: orderId },
    })
    .catch(() => ({ data: [] }))
  const methods = (data?.[0]?.shipping_methods || []) as any[]
  const optionIds = methods.map((m) => m?.shipping_option_id).filter(Boolean)
  let options: any[] = []
  if (optionIds.length) {
    const r = await query
      .graph({ entity: "shipping_option", fields: ["id", "provider_id"], filters: { id: optionIds } })
      .catch(() => ({ data: [] }))
    options = r.data || []
  }
  const byId = new Map(options.map((o: any) => [o.id, o]))
  return buyerChosenCarrier(methods.map((m) => ({ data: m?.data, shipping_option: byId.get(m?.shipping_option_id) ?? null })))
}
