import { describe, expect, it } from "vitest"

import {
  buildCheckoutRedirect,
  hasDeliveryFields,
  isBuyNotice,
  isLinkPreviewBot,
  parseBuyLinkParams,
  pickPickupOption,
} from "../buy-link"

const qs = (s: string) => new URLSearchParams(s)
const VARIANT = "variant_01JZWKFPZJK7WVS4RSS62RNACH"

describe("parseBuyLinkParams", () => {
  it("defaults qty to 1, no promo, no pickup", () => {
    expect(parseBuyLinkParams(qs(`variant=${VARIANT}`))).toEqual({
      ok: true,
      params: { variantId: VARIANT, quantity: 1, promo: null, pickup: false },
    })
  })

  it("reads qty, upper-cases promo, reads pickup=1", () => {
    expect(
      parseBuyLinkParams(qs(`variant=${VARIANT}&qty=3&promo=shop10&pickup=1`))
    ).toEqual({
      ok: true,
      params: { variantId: VARIANT, quantity: 3, promo: "SHOP10", pickup: true },
    })
  })

  it.each([
    ["", "missing variant"],
    ["variant=prod_123", "not a variant id"],
    [`variant=${VARIANT}&qty=0`, "qty 0"],
    [`variant=${VARIANT}&qty=2.5`, "fractional qty"],
    [`variant=${VARIANT}&qty=51`, "qty over the cap"],
    [`variant=${VARIANT}&promo=<script>`, "promo outside the code alphabet"],
  ])("rejects %s (%s)", (query) => {
    expect(parseBuyLinkParams(qs(query)).ok).toBe(false)
  })

  it("treats pickup=0 as no pickup", () => {
    const r = parseBuyLinkParams(qs(`variant=${VARIANT}&pickup=0`))
    expect(r.ok && r.params.pickup).toBe(false)
  })
})

describe("pickPickupOption", () => {
  const courier = {
    id: "so_courier",
    service_zone: { fulfillment_set: { type: "shipping" } },
  } as any
  const pickupA = {
    id: "so_pickup_a",
    service_zone: { fulfillment_set: { type: "pickup" } },
  } as any
  const pickupB = { ...pickupA, id: "so_pickup_b" }

  it("picks by fulfillment set type, first one wins", () => {
    expect(pickPickupOption([courier, pickupA, pickupB])?.id).toBe("so_pickup_a")
  })

  it("returns null when no pickup is offered", () => {
    expect(pickPickupOption([courier])).toBeNull()
    expect(pickPickupOption(null)).toBeNull()
  })
})

describe("buildCheckoutRedirect", () => {
  it("lands on the payment step and carries notice codes", () => {
    expect(buildCheckoutRedirect("in", [])).toBe("/in/checkout?step=payment")
    expect(buildCheckoutRedirect("in", ["pickup_unavailable", "promo_failed"])).toBe(
      "/in/checkout?step=payment&buy_notice=pickup_unavailable&buy_notice=promo_failed"
    )
  })
})

describe("guards", () => {
  it("only known notice codes render", () => {
    expect(isBuyNotice("promo_failed")).toBe(true)
    expect(isBuyNotice("<b>hi</b>")).toBe(false)
    expect(isBuyNotice("toString")).toBe(false)
  })

  it("spots link-preview fetchers, not phones", () => {
    expect(isLinkPreviewBot("WhatsApp/2.23.20.0 A")).toBe(true)
    expect(isLinkPreviewBot("facebookexternalhit/1.1")).toBe(true)
    expect(
      isLinkPreviewBot(
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"
      )
    ).toBe(false)
    expect(
      isLinkPreviewBot("Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 WhatsApp/24.1")
    ).toBe(false)
    expect(isLinkPreviewBot(null)).toBe(false)
  })

  it("detects delivery fields on an address", () => {
    expect(hasDeliveryFields({ country_code: "in", first_name: "A" })).toBe(false)
    expect(hasDeliveryFields({ country_code: "in", city: "Dharamshala" })).toBe(true)
    expect(hasDeliveryFields(null)).toBe(false)
  })
})
