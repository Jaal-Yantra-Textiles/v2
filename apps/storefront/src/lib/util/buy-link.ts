import type { HttpTypes } from "@medusajs/types"

import { isPickupShippingOption } from "./fulfillment"

/**
 * The in-shop "buy link" (`/{countryCode}/buy?variant=…&qty=…&promo=…&pickup=1`).
 *
 * Selling in person (Melbourne handover, Dharamshala shop), staff send ONE
 * link; opening it fills the buyer's
 * cart, applies the code, selects In Person Pickup and lands on checkout with
 * only contact and payment left. The route lives in
 * `app/[countryCode]/(checkout)/buy/route.ts`; the pure parts are here so they
 * can be tested without Next or Medusa.
 */

export const BUY_LINK_MAX_QTY = 50

export type BuyLinkParams = {
  variantId: string
  quantity: number
  promo: string | null
  pickup: boolean
}

export type BuyLinkParseResult =
  | { ok: true; params: BuyLinkParams }
  | { ok: false; error: string }

const VARIANT_ID = /^variant_[A-Za-z0-9]{10,40}$/
// Promotion codes are stored upper-case and the discount box normalises the
// same way. Anything outside this alphabet is not a code we issue.
const PROMO_CODE = /^[A-Z0-9][A-Z0-9_-]{0,63}$/

export function parseBuyLinkParams(
  searchParams: URLSearchParams
): BuyLinkParseResult {
  const variantId = (searchParams.get("variant") ?? "").trim()
  if (!VARIANT_ID.test(variantId)) {
    return { ok: false, error: "This link is missing a valid product." }
  }

  const rawQty = (searchParams.get("qty") ?? "").trim()
  let quantity = 1
  if (rawQty) {
    // Whole numbers only: "2.5" or "2abc" are typos, not a quantity.
    if (!/^\d+$/.test(rawQty)) {
      return { ok: false, error: "This link has an invalid quantity." }
    }
    quantity = Number(rawQty)
    if (quantity < 1 || quantity > BUY_LINK_MAX_QTY) {
      return { ok: false, error: "This link has an invalid quantity." }
    }
  }

  const rawPromo = (searchParams.get("promo") ?? "").trim().toUpperCase()
  let promo: string | null = null
  if (rawPromo) {
    if (!PROMO_CODE.test(rawPromo)) {
      return { ok: false, error: "This link has an invalid discount code." }
    }
    promo = rawPromo
  }

  const pickup = ["1", "true", "yes"].includes(
    (searchParams.get("pickup") ?? "").trim().toLowerCase()
  )

  return { ok: true, params: { variantId, quantity, promo, pickup } }
}

/**
 * The cart's pickup option, chosen by what it IS (its fulfillment set is of
 * type `pickup`), never by a hardcoded id. First one wins when there are
 * several. `null` when the cart is offered none — e.g. a currency the pickup
 * option has no price in.
 */
export function pickPickupOption(
  options: HttpTypes.StoreCartShippingOptionWithServiceZone[] | null | undefined
): HttpTypes.StoreCartShippingOptionWithServiceZone | null {
  return (options ?? []).find((o) => isPickupShippingOption(o)) ?? null
}

/** Codes the checkout page knows how to explain (see `BUY_NOTICE_MESSAGES`). */
export type BuyNotice = "pickup_unavailable" | "promo_failed"

export const BUY_NOTICE_MESSAGES: Record<BuyNotice, string> = {
  pickup_unavailable:
    "In-store pickup isn't available for this cart, so please choose a delivery option below.",
  promo_failed:
    "We couldn't apply the discount code from your link. You can try entering it in the promotion code box below.",
}

export const isBuyNotice = (value: unknown): value is BuyNotice =>
  typeof value === "string" &&
  Object.prototype.hasOwnProperty.call(BUY_NOTICE_MESSAGES, value)

/**
 * Where the link lands. The checkout is a single page; `step=payment` is kept
 * for the legacy step components that read it.
 */
export function buildCheckoutRedirect(
  countryCode: string,
  notices: BuyNotice[]
): string {
  const query = new URLSearchParams({ step: "payment" })
  for (const n of notices) {
    query.append("buy_notice", n)
  }
  return `/${countryCode}/checkout?${query.toString()}`
}

/**
 * Link-preview fetchers (WhatsApp, Facebook, Slack, Telegram, …) GET the URL
 * the moment staff paste it. This route WRITES (creates a cart), so a preview
 * must not run it: every pasted link would mint an orphan cart.
 */
const PREVIEW_BOT =
  /facebookexternalhit|facebot|slackbot|telegrambot|twitterbot|linkedinbot|discordbot|skypeuripreview|googlebot|bingbot|applebot|embedly|pinterestbot|vkshare|redditbot/i
/**
 * WhatsApp's preview fetcher sends a bare `WhatsApp/2.x.x A|i` UA. Matched
 * only at the START, so an in-app browser that merely mentions WhatsApp
 * further along a normal `Mozilla/…` UA is still treated as the buyer.
 */
const WHATSAPP_PREVIEW = /^WhatsApp\//i

export const isLinkPreviewBot = (userAgent: string | null | undefined) =>
  !!userAgent &&
  (WHATSAPP_PREVIEW.test(userAgent) || PREVIEW_BOT.test(userAgent))

/** Delivery fields a pickup cart must not carry (mirrors the shipping section). */
export function hasDeliveryFields(
  address: Partial<HttpTypes.StoreCartAddress> | null | undefined
) {
  return !!(
    address?.address_1 ||
    address?.address_2 ||
    address?.city ||
    address?.postal_code ||
    address?.province ||
    address?.company
  )
}
