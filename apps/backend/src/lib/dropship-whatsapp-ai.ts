/**
 * A drop-ship maker books a courier by TYPING (#3096 follow-up), e.g.
 * "order 1043 ready, 900 g, ship it" or "1043 pack ho gaya 1.2 kg courier bhej
 * do". The WhatsApp intent planner (one model call, `whatsapp-intent.ts`) reads
 * the message and returns `ds_book_label` with an `order_ref` and a weight;
 * this file turns that into an action.
 *
 * 🔒 The model is never trusted for WHO or WHICH:
 *   - the partner is the SENDER's number (resolved by the message handler);
 *   - the order is looked up ONLY among that partner's own open shipments
 *     (`loadSupplierShipments(partnerId)`), by its number or id suffix. A ref
 *     the model invents, or another maker's order number, resolves to nothing.
 *
 * 🔒 Nothing that spends money or drops an order happens on a model's reading:
 *   booking a label (courier money) and declining (the order goes back to the
 *   seller) are ASKED first — "Book a courier for order #1043, 900 g…? Yes /
 *   No" — and only the maker's "Yes" tap (or typing "YES 1043") acts. The ask
 *   is stored in the conversation, expires in 30 minutes, and is cleared
 *   before the courier is called, so one "Yes" books once.
 *
 * Accept goes straight through: it moves no money and is idempotent — the same
 * code as the "Accept" button (`handleDropshipButton`).
 */
import { dropshipOrderLink } from "./dropship-maker-alerts"
import { declineDropship, whyCannotDecline } from "./dropship-maker-actions"
import { loadSupplierShipments, type SupplierShipment } from "./dropship-supplier"
import {
  bookLabelAndReply,
  carrierFor,
  claimAsk,
  DS_PREFIX,
  dropshipButtonId,
  handleDropshipButton,
  type DsCtx,
} from "./dropship-whatsapp-actions"

export type DsIntentAction = "ds_accept" | "ds_book_label" | "ds_decline" | "ds_status"
export const DS_INTENT_ACTIONS: DsIntentAction[] = ["ds_accept", "ds_book_label", "ds_decline", "ds_status"]

export type DsIntent = {
  action: DsIntentAction
  order_ref: string | null
  weight_grams: number | null
  dimensions_cm?: { length?: number | null; width?: number | null; height?: number | null } | null
  reason: string | null
}

export const isDsIntentAction = (a: unknown): a is DsIntentAction =>
  typeof a === "string" && (DS_INTENT_ACTIONS as string[]).includes(a)

/** What the planner is shown about each open drop-ship order (no prices, no buyer details). */
export type ShipmentForIntent = {
  order_ref: string
  items: string
  status: string
  has_label: boolean
}

/** Statuses a maker can still act on. */
const OPEN = new Set(["new", "accepted", "label_booked"])

/** PURE — the compact list given to the planner. */
export function shipmentsForIntent(shipments: SupplierShipment[]): ShipmentForIntent[] {
  return shipments
    .filter((s) => OPEN.has(s.status))
    .slice(0, 15)
    .map((s) => ({
      order_ref: s.display_id != null ? String(s.display_id) : s.order_id,
      items: s.items.map((i) => `${i.quantity} × ${i.title}`).join(", ").slice(0, 120),
      status: s.status,
      has_label: !!s.shipment?.awb,
    }))
}

/** The maker's open shipments for the planner. Empty (cheaply) for a partner who ships for nobody. */
export async function openShipmentsForIntent(scope: any, partnerId: string): Promise<ShipmentForIntent[]> {
  const all = await loadSupplierShipments(scope, partnerId).catch(() => [] as SupplierShipment[])
  return shipmentsForIntent(all)
}

/**
 * PURE — a parcel weight in grams found ANYWHERE in a message: "900 g",
 * "900gm", "1.2 kg", "1.2 kilo", "2 kilos", "800 grams". A bare number is NOT
 * a weight here (it is far more often an order number). Null when absent or
 * absurd (under 10 g or over 50 kg).
 */
export function weightFromText(text: string | null | undefined): number | null {
  const t = String(text || "").toLowerCase().replace(/,/g, "")
  const m = t.match(/(\d+(?:\.\d+)?)\s*(kilograms?|kilos?|kgs?|grams?|gms?|gm|g)\b/)
  if (!m) return null
  const n = Number(m[1])
  const grams = m[2].startsWith("k") ? n * 1000 : n
  if (!Number.isFinite(grams) || grams < 10 || grams > 50000) return null
  return Math.round(grams)
}

const validGrams = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n >= 10 && n <= 50000 ? Math.round(n) : null
}

export type RefResolution =
  | { kind: "one"; shipment: SupplierShipment }
  | { kind: "many"; candidates: SupplierShipment[] }
  | { kind: "none"; candidates: SupplierShipment[] }

const LAST_WORDS = /\b(last|latest|recent|newest|pichla|pichhla|wala)\b/i

/**
 * PURE — which of THIS maker's shipments a ref means.
 *
 * - "1043" / "#1043" / "order 1043" → that display number exactly;
 * - an id or its last 4+ characters → that order (several → ambiguous);
 * - empty or "last order" → the one eligible order, only when there is exactly
 *   one; several → ambiguous, so the maker is asked, never guessed for.
 *
 * `eligible` narrows the candidates offered for "last order" / ambiguity (e.g.
 * only orders a label can still be booked for). A named order that exists but
 * is not eligible still resolves, so the caller can say WHY it cannot act.
 */
export function resolveOrderRef(
  shipments: SupplierShipment[],
  ref: string | null | undefined,
  eligible: (s: SupplierShipment) => boolean = () => true
): RefResolution {
  const pool = shipments.filter((s) => eligible(s))
  const raw = String(ref || "").trim()
  const cleaned = raw.toLowerCase().replace(/^order\s*/, "").replace(/^#/, "").trim()

  if (!cleaned || LAST_WORDS.test(raw)) {
    if (pool.length === 1) return { kind: "one", shipment: pool[0] }
    return pool.length ? { kind: "many", candidates: pool } : { kind: "none", candidates: [] }
  }

  if (/^\d+$/.test(cleaned)) {
    const hit = shipments.find((s) => s.display_id != null && String(s.display_id) === cleaned)
    return hit ? { kind: "one", shipment: hit } : { kind: "none", candidates: pool }
  }

  if (cleaned.length >= 4) {
    const hits = shipments.filter((s) => {
      const id = s.order_id.toLowerCase()
      return id === cleaned || id.endsWith(cleaned)
    })
    if (hits.length === 1) return { kind: "one", shipment: hits[0] }
    if (hits.length > 1) return { kind: "many", candidates: hits }
  }
  return { kind: "none", candidates: pool }
}

/** How long a "Yes / No" ask stays live. */
export const CONFIRM_TTL_MS = 30 * 60 * 1000
export const PENDING_CONFIRM_KEY = "pending_dropship_confirm"

export type PendingConfirm = {
  kind: "label" | "decline"
  order_id: string
  display_id: number | null
  carrier?: string
  weight_grams?: number
  dimensions_cm?: { length: number; width: number; height: number }
  reason?: string
  asked_at: string
}

/** PURE — the live Yes/No ask in this conversation, or null (none, or expired). */
export function pendingConfirm(meta: Record<string, any> | null | undefined, now = Date.now()): PendingConfirm | null {
  const p = (meta as any)?.[PENDING_CONFIRM_KEY]
  if (!p?.order_id || !p?.kind || !p?.asked_at) return null
  const at = Date.parse(p.asked_at)
  if (!Number.isFinite(at) || now - at > CONFIRM_TTL_MS || now < at - 60_000) return null
  return p as PendingConfirm
}

/**
 * PURE — a typed answer to a Yes/No ask: "YES 1043", "yes #1043", "haan 1043",
 * "no", "nahi". A YES must name the order (a bare "yes" is too often a plain
 * acknowledgment to spend courier money on); a NO need not.
 */
export function parseConfirmText(text: string | null | undefined): { yes: boolean; ref: string | null } | null {
  const t = String(text || "").trim().toLowerCase().replace(/[.!]+$/, "")
  const yes = t.match(/^(yes|haan|han|ha|confirm|ok)\s*(?:order\s*)?#?\s*([a-z0-9_]+)$/)
  if (yes) return { yes: true, ref: yes[2] }
  if (/^(no|nahi|nahin|cancel|mat karo)\b/.test(t)) return { yes: false, ref: null }
  return null
}

const ref = (s: { display_id?: number | null; order_id: string }) =>
  s.display_id != null ? `#${s.display_id}` : s.order_id

const refMatches = (p: PendingConfirm, r: string | null) => {
  if (!r) return false
  const x = r.toLowerCase().replace(/^#/, "")
  if (p.display_id != null && String(p.display_id) === x) return true
  return x.length >= 4 && p.order_id.toLowerCase().endsWith(x)
}

const dimsOf = (d: DsIntent["dimensions_cm"]) => {
  const l = Number(d?.length), w = Number(d?.width), h = Number(d?.height)
  return [l, w, h].every((n) => Number.isFinite(n) && n > 0 && n < 500) ? { length: l, width: w, height: h } : undefined
}

/** Offer up to 3 of the maker's orders as buttons (action = what each tap does). */
async function askWhichOrder(ctx: DsCtx, candidates: SupplierShipment[], action: "acc" | "lbl" | "dec", what: string) {
  const top = candidates.slice(0, 3)
  if (!top.length) {
    await ctx.wa.sendTextMessage(ctx.phone, `You have no orders you can ${what} right now. Nothing was changed.`)
    return "ds_no_orders"
  }
  await ctx.wa.sendInteractiveMessage(ctx.phone, {
    type: "button",
    body: {
      text:
        `Which order do you want to ${what}?\n` +
        top.map((s) => `${ref(s)}: ${s.items.map((i) => `${i.quantity} × ${i.title}`).join(", ")}`).join("\n"),
    },
    action: {
      buttons: top.map((s) => ({ type: "reply", reply: { id: dropshipButtonId(action, s.order_id), title: ref(s).slice(0, 20) } })),
    },
  })
  return "ds_which_order"
}

/**
 * The planner read a drop-ship action in a typed message. Returns the action
 * name for the handler's result. Never books or declines here: those ask first.
 */
export async function handleDropshipIntent(ctx: DsCtx, intent: DsIntent, text: string): Promise<string> {
  const shipments = (await loadSupplierShipments(ctx.scope, ctx.partnerId).catch((): SupplierShipment[] => [])).filter((s) => OPEN.has(s.status))

  if (intent.action === "ds_status") {
    const r = resolveOrderRef(shipments, intent.order_ref)
    const list = r.kind === "one" ? [r.shipment] : r.kind === "many" ? r.candidates : shipments
    if (!list.length) {
      await ctx.wa.sendTextMessage(ctx.phone, "You have no open orders to ship right now.")
      return "ds_status_none"
    }
    const line = (s: SupplierShipment) =>
      `${ref(s)}: ${s.status.replace("_", " ")}` + (s.shipment?.awb ? `, AWB ${s.shipment.awb}` : "")
    await ctx.wa.sendTextMessage(ctx.phone, list.slice(0, 5).map(line).join("\n"))
    return "ds_status"
  }

  if (intent.action === "ds_accept") {
    const r = resolveOrderRef(shipments, intent.order_ref, (s) => s.can_accept)
    if (r.kind === "many") return askWhichOrder(ctx, r.candidates, "acc", "accept")
    if (r.kind === "none") return notOnList(ctx, intent.order_ref, r.candidates, "acc", "accept")
    // Same code as the "Accept" button: ownership re-checked, idempotent.
    return handleDropshipButton(ctx, dropshipButtonId("acc", r.shipment.order_id))
  }

  if (intent.action === "ds_decline") {
    const r = resolveOrderRef(shipments, intent.order_ref, (s) => !whyCannotDecline(s))
    if (r.kind === "many") return askWhichOrder(ctx, r.candidates, "dec", "decline")
    if (r.kind === "none") return notOnList(ctx, intent.order_ref, r.candidates, "dec", "decline")
    const s = r.shipment
    const why = whyCannotDecline(s)
    if (why) {
      await ctx.wa.sendTextMessage(ctx.phone, why)
      return "ds_decline_refused"
    }
    const reason = String(intent.reason || "").trim().slice(0, 200)
    if (reason.length < 3) {
      // No reason given: the button flow asks for one (the seller reads it).
      return handleDropshipButton(ctx, dropshipButtonId("dec", s.order_id))
    }
    await ctx.saveMeta({
      ...ctx.meta,
      [PENDING_CONFIRM_KEY]: { kind: "decline", order_id: s.order_id, display_id: s.display_id, reason, asked_at: new Date().toISOString() },
    })
    await askYesNo(ctx, s, `Decline order ${ref(s)}? The seller gets it back and reads: "${reason}".`)
    return "ds_decline_confirm_asked"
  }

  // ds_book_label
  const r = resolveOrderRef(shipments, intent.order_ref, (s) => s.can_book)
  if (r.kind === "many") return askWhichOrder(ctx, r.candidates, "lbl", "book a courier for")
  if (r.kind === "none") return notOnList(ctx, intent.order_ref, r.candidates, "lbl", "book a courier for")
  const s = r.shipment
  if (!s.can_book) {
    await ctx.wa.sendTextMessage(
      ctx.phone,
      s.shipment?.awb
        ? `A label is already booked for order ${ref(s)}: AWB ${s.shipment.awb}.`
        : s.blocked_reason || `Order ${ref(s)} cannot be booked from here: ${dropshipOrderLink(s.order_id)}`
    )
    return "ds_label_refused"
  }
  // The weight as WRITTEN wins over the model's reading of it.
  const grams = weightFromText(text) ?? validGrams(intent.weight_grams)
  if (grams == null) {
    // Same as tapping "Book label": asks for the weight, which then books.
    return handleDropshipButton(ctx, dropshipButtonId("lbl", s.order_id))
  }
  const carrier = await carrierFor(ctx.scope, s.order_id)
  if (!carrier) {
    await ctx.wa.sendTextMessage(ctx.phone, `Please book the label for order ${ref(s)} in the app: ${dropshipOrderLink(s.order_id)}`)
    return "ds_label_in_app"
  }
  const dims = dimsOf(intent.dimensions_cm)
  await ctx.saveMeta({
    ...ctx.meta,
    [PENDING_CONFIRM_KEY]: {
      kind: "label",
      order_id: s.order_id,
      display_id: s.display_id,
      carrier,
      weight_grams: grams,
      ...(dims ? { dimensions_cm: dims } : {}),
      asked_at: new Date().toISOString(),
    },
  })
  await askYesNo(
    ctx,
    s,
    `Book a ${carrier} courier for order ${ref(s)}, ${grams} g` +
      (dims ? `, ${dims.length}×${dims.width}×${dims.height} cm` : "") +
      `, pickup from ${s.ship_from.name}?`
  )
  return "ds_label_confirm_asked"
}

async function notOnList(
  ctx: DsCtx,
  asked: string | null,
  candidates: SupplierShipment[],
  action: "acc" | "lbl" | "dec",
  what: string
) {
  if (candidates.length) {
    await ctx.wa.sendTextMessage(
      ctx.phone,
      asked ? `Order ${String(asked).replace(/^#?/, "#")} is not on your list. Nothing was changed.` : `I could not tell which order you mean.`
    )
    return askWhichOrder(ctx, candidates, action, what)
  }
  await ctx.wa.sendTextMessage(
    ctx.phone,
    asked
      ? `Order ${String(asked).replace(/^#?/, "#")} is not on your list (it may be cancelled, or not yours). Nothing was changed.`
      : `You have no orders you can ${what} right now. Nothing was changed.`
  )
  return "ds_not_found"
}

async function askYesNo(ctx: DsCtx, s: SupplierShipment, question: string) {
  await ctx.wa.sendInteractiveMessage(ctx.phone, {
    type: "button",
    body: { text: `${question}\nTap Yes to confirm, or type YES ${s.display_id ?? s.order_id.slice(-6)}.` },
    action: {
      buttons: [
        { type: "reply", reply: { id: `${DS_PREFIX}cy_${s.order_id}`, title: "Yes" } },
        { type: "reply", reply: { id: `${DS_PREFIX}cn_${s.order_id}`, title: "No" } },
      ],
    },
  })
}

/**
 * The maker's answer to a Yes/No ask — a "Yes"/"No" tap (`ds_cy_<orderId>` /
 * `ds_cn_<orderId>`) or typed "YES 1043". `shipment` is already loaded through
 * the maker's own list by the caller.
 */
export async function confirmDropship(
  ctx: DsCtx,
  shipment: SupplierShipment,
  yes: boolean
): Promise<string> {
  const p = pendingConfirm(ctx.meta)
  const forThis = p && p.order_id === shipment.order_id ? p : null

  if (!yes) {
    if (p) {
      const { [PENDING_CONFIRM_KEY]: _drop, ...rest } = ctx.meta
      await ctx.saveMeta({ ...rest, [PENDING_CONFIRM_KEY]: null })
    }
    await ctx.wa.sendTextMessage(ctx.phone, `Okay, nothing was done for order ${ref(shipment)}.`)
    return "ds_confirm_no"
  }

  if (!forThis) {
    // Already done by an earlier "Yes", or the ask expired / names another order.
    if (shipment.shipment?.awb) {
      await ctx.wa.sendTextMessage(ctx.phone, `A label is already booked for order ${ref(shipment)}: AWB ${shipment.shipment.awb}.`)
      return "ds_label_already"
    }
    await ctx.wa.sendTextMessage(
      ctx.phone,
      `That confirmation has expired or is for another order. Nothing was booked. Send the order again (for example: "${shipment.display_id ?? "order"} ready 900 g").`
    )
    return "ds_confirm_expired"
  }

  // One "Yes" acts once: the ask is taken BEFORE anything is called, and only
  // one of two racing "Yes" messages can take it (the other says so).
  if (!(await claimAsk(ctx, PENDING_CONFIRM_KEY, forThis.asked_at))) {
    await ctx.wa.sendTextMessage(ctx.phone, `Already working on order ${ref(shipment)}. You will get the result in a moment.`)
    return "ds_confirm_taken"
  }

  if (forThis.kind === "decline") {
    try {
      await declineDropship(ctx.scope, ctx.partnerId, shipment.order_id, forThis.reason || "Cannot take this order")
      await ctx.wa.sendTextMessage(ctx.phone, `Declined order ${ref(shipment)}. The seller has been told; it is off your list.`)
      return "ds_declined"
    } catch (e: any) {
      await ctx.wa.sendTextMessage(ctx.phone, `Could not decline order ${ref(shipment)}: ${String(e?.message || e).slice(0, 300)}`)
      return "ds_decline_refused"
    }
  }

  return bookLabelAndReply(ctx, shipment.order_id, forThis.carrier!, forThis.weight_grams!, forThis.dimensions_cm)
}

/**
 * A typed "YES 1043" / "no" while an ask is live. Null when the text is not an
 * answer to it (the handler carries on as normal).
 */
export async function handleDropshipConfirmText(ctx: DsCtx, text: string): Promise<string | null> {
  const p = pendingConfirm(ctx.meta)
  const ans = parseConfirmText(text)
  if (!p || !ans) return null
  if (ans.yes && !refMatches(p, ans.ref)) return null
  const [shipment] = await loadSupplierShipments(ctx.scope, ctx.partnerId, { orderId: p.order_id }).catch((): SupplierShipment[] => [])
  if (!shipment) {
    const { [PENDING_CONFIRM_KEY]: _drop, ...rest } = ctx.meta
    await ctx.saveMeta({ ...rest, [PENDING_CONFIRM_KEY]: null })
    await ctx.wa.sendTextMessage(ctx.phone, "This order is not on your list any more (it may be cancelled). Nothing was changed.")
    return "ds_not_found"
  }
  return confirmDropship(ctx, shipment, ans.yes)
}
