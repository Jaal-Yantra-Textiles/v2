import { NextRequest, NextResponse } from "next/server"

import {
  addToCart,
  applyPromotions,
  retrieveCart,
  setShippingMethod,
  updateCart,
} from "@lib/data/cart"
import { getCartId } from "@lib/data/cookies"
import { listCartShippingMethods } from "@lib/data/fulfillment"
import { getRegion } from "@lib/data/regions"
import {
  buildCheckoutRedirect,
  hasDeliveryFields,
  isLinkPreviewBot,
  parseBuyLinkParams,
  pickPickupOption,
  type BuyNotice,
} from "@lib/util/buy-link"
import type { HttpTypes } from "@medusajs/types"

/**
 * In-shop buy link: `/{countryCode}/buy?variant=…&qty=…&promo=…&pickup=1`.
 *
 * Selling in person (the Melbourne handover, the Dharamshala shop), staff send
 * the buyer ONE link. The pickup option is whichever pickup the buyer's
 * country is offered, e.g. an /au/ link gets "In Person Pickup (Melbourne)".
 * Opening it adds the item to the buyer's cart, applies the code, selects the
 * pickup option, and lands on checkout with only contact + payment left.
 *
 * Every Medusa call goes through the existing cart server actions; nothing
 * here talks to the store API directly.
 *
 * 🔴 This GET WRITES (it creates/changes a cart). Never cached, and link
 * previews (WhatsApp fetches the URL as soon as staff paste it) are answered
 * without touching any cart — see `isLinkPreviewBot`.
 */
export const dynamic = "force-dynamic"

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" }

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;"
  )

const page = (title: string, body: string, status = 200, head = "") =>
  new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<meta name="robots" content="noindex,nofollow">` +
      `<title>${escapeHtml(title)}</title>${head}</head>` +
      `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5">` +
      `${body}</body></html>`,
    {
      status,
      headers: { ...NO_STORE, "Content-Type": "text/html; charset=utf-8" },
    }
  )

const errorPage = (countryCode: string, message: string, status = 400) =>
  page(
    "We couldn't open this link",
    `<h1 style="font-size:1.25rem">We couldn't open this link</h1>` +
      `<p>${escapeHtml(message)}</p>` +
      `<p>Please ask the shop for a new link, or <a href="/${encodeURIComponent(countryCode)}/store">browse the store</a>.</p>`,
    status
  )

/**
 * Hand the browser to checkout with a page of our own rather than a 30x.
 *
 * The cart cookie is `SameSite=Strict` (`setCartId`). The link is opened from
 * WhatsApp/SMS/mail — a cross-site navigation — and a redirect keeps that
 * cross-site initiator, so browsers can withhold the brand-new Strict cookie
 * from the checkout request and the buyer would land on "not found". A
 * navigation started by THIS page is same-site, so the cookie goes with it.
 */
const continueTo = (path: string) => {
  const safe = escapeHtml(path)
  return page(
    "Opening checkout…",
    `<p>Opening checkout… <a href="${safe}">Continue</a></p>` +
      `<script>location.replace(${JSON.stringify(path).replace(/</g, "\\u003c")})</script>`,
    200,
    `<meta http-equiv="refresh" content="0;url=${safe}">`
  )
}

const messageOf = (e: unknown) =>
  e instanceof Error && e.message ? e.message : "Something went wrong."

export async function HEAD() {
  // Next answers HEAD with GET when HEAD is not defined — which would write.
  return new NextResponse(null, { status: 200, headers: NO_STORE })
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ countryCode: string }> }
) {
  const { countryCode: rawCountry } = await params
  const countryCode = String(rawCountry ?? "").trim().toLowerCase()

  if (isLinkPreviewBot(request.headers.get("user-agent"))) {
    return page(
      "Your order is ready to pay",
      `<p>Open this link to pay for your order. It is handed over in person.</p>`
    )
  }

  const parsed = parseBuyLinkParams(request.nextUrl.searchParams)
  if (!parsed.ok) {
    return errorPage(countryCode, parsed.error)
  }
  const { variantId, quantity, promo, pickup } = parsed.params

  const region = await getRegion(countryCode).catch(() => null)
  if (!region) {
    return errorPage(countryCode, "This store region isn't available.", 404)
  }

  // 1. Cart + item. `addToCart` is the product page's own path: it gets or
  //    creates the cart for this region and sets the cart cookie.
  try {
    await addToCart({ variantId, quantity, countryCode })
  } catch (e) {
    return errorPage(
      countryCode,
      `This item couldn't be added to your bag: ${messageOf(e)}`
    )
  }

  const cartId = await getCartId()
  if (!cartId) {
    return errorPage(countryCode, "Your bag couldn't be created.", 500)
  }

  const notices: BuyNotice[] = []

  // 2. Pickup.
  if (pickup) {
    try {
      const cart = await retrieveCart(cartId, "id,*shipping_address")
      const addr = cart?.shipping_address

      /**
       * A country, and nothing else. Medusa lists options by matching the
       * address country against each service zone's geo zones (with NO
       * country it returns the unfiltered set — see `listCartShippingMethods`),
       * and tax lines and the order-confirmed redirect (`placeOrder` reads
       * `order.shipping_address.country_code`) need it too. No street, city or
       * postcode is invented. Delivery fields left over from an earlier
       * courier checkout are cleared, as the shipping section does when a
       * buyer picks pickup by hand.
       */
      const countryMismatch =
        String(addr?.country_code ?? "").toLowerCase() !== countryCode
      if (countryMismatch || hasDeliveryFields(addr)) {
        await updateCart({
          shipping_address: {
            first_name: addr?.first_name || "",
            last_name: addr?.last_name || "",
            phone: addr?.phone || "",
            country_code: countryCode,
            company: "",
            address_1: "",
            address_2: "",
            city: "",
            postal_code: "",
            province: "",
          },
        } as HttpTypes.StoreUpdateCart)
      }

      const option = pickPickupOption(
        (await listCartShippingMethods(
          cartId
        )) as HttpTypes.StoreCartShippingOptionWithServiceZone[] | null
      )

      if (option) {
        await setShippingMethod({ cartId, shippingMethodId: option.id })
      } else {
        notices.push("pickup_unavailable")
      }
    } catch (e) {
      console.warn("[buy-link] pickup setup failed", messageOf(e))
      notices.push("pickup_unavailable")
    }
  }

  // 3. Discount code — after delivery, so a code that depends on the shipping
  //    method is evaluated against the final cart. Added to any codes already
  //    on the cart (the discount box does the same), never replacing them.
  if (promo) {
    try {
      const cart = await retrieveCart(cartId, "id,*promotions")
      const codes = (cart?.promotions ?? [])
        .map((p) => p.code)
        .filter((c): c is string => !!c)
      if (!codes.includes(promo)) {
        codes.push(promo)
      }
      await applyPromotions(codes)
    } catch (e) {
      console.warn("[buy-link] promo failed", messageOf(e))
      notices.push("promo_failed")
    }
  }

  return continueTo(buildCheckoutRedirect(countryCode, notices))
}
