/**
 * What a shipping option actually does, for the partner choosing how to ship.
 *
 * Option names are written for buyers ("Standard Shipping", "Domestic
 * Shipping · YP63ZDXB") and say nothing about who books the parcel. On Neelkala's
 * store "Standard Shipping" was Delhivery booked on our account, and the
 * partner could not tell it from self-ship (order #5026, 2026-12-13).
 */
type OptionLike = {
  name?: string | null
  provider_id?: string | null
  rules?: { attribute?: string | null; value?: string | null }[] | null
}

const CARRIERS: Record<string, string> = {
  delhivery: "Delhivery",
  shiprocket: "Shiprocket",
  bluedart: "Blue Dart",
  dtdc: "DTDC",
  "dhl-express": "DHL Express",
  dhl: "DHL",
  ups: "UPS",
  fedex: "FedEx",
  auspost: "Australia Post",
  shipglobal: "ShipGlobal",
  manual: "Self-ship",
}

const carrierKey = (o: OptionLike) =>
  String(o.provider_id ?? "").split("_")[0].toLowerCase()

export const isReturnOption = (o: OptionLike) =>
  (o.rules ?? []).some((r) => r?.attribute === "is_return" && String(r?.value) === "true")

export const isSelfShipOption = (o: OptionLike) => carrierKey(o) === "manual"

/** Short name for the dropdown: "Delhivery", "Self-ship". */
export const shippingOptionCarrier = (o: OptionLike): string =>
  CARRIERS[carrierKey(o)] ?? (o.name || "Shipping")

/** The longer explanation, shown in the tooltip beside the dropdown. */
export const shippingOptionDetail = (o: OptionLike): string => {
  const key = carrierKey(o)
  const store = o.name ? ` Store option: "${o.name}".` : ""
  if (key === "manual") {
    return (
      "You book any courier yourself. After you create the fulfillment, open it on the order " +
      "and choose Mark as shipped to add the courier's tracking number." +
      store
    )
  }
  if (key === "shiprocket") {
    return (
      "We book the cheapest Shiprocket courier for you and print the label. " +
      "The courier charge comes off your payout." +
      store
    )
  }
  if (CARRIERS[key]) {
    return (
      `We book ${CARRIERS[key]} for you, print the label and add the tracking number. ` +
      "The courier charge comes off your payout." +
      store
    )
  }
  return o.name ? `Store option: "${o.name}".` : ""
}
