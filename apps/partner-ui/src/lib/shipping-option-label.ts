/**
 * What a shipping option actually does, for the partner choosing how to ship.
 *
 * Option names are written for buyers ("Standard Shipping", "Domestic
 * Shipping · YP63ZDXB") and say nothing about who books the parcel. On GOF's
 * store "Standard Shipping" was Delhivery booked on our account, and the
 * partner could not tell it from self-ship (order #189, 2026-12-13).
 */
type OptionLike = {
  name?: string | null
  provider_id?: string | null
  rules?: { attribute?: string | null; value?: string | null }[] | null
}

const CARRIERS: Record<string, string> = {
  delhivery: "Delhivery, booked for you",
  shiprocket: "Shiprocket, cheapest courier booked for you",
  bluedart: "Blue Dart, booked for you",
  dtdc: "DTDC, booked for you",
  "dhl-express": "DHL Express, booked for you",
  dhl: "DHL, booked for you",
  ups: "UPS, booked for you",
  fedex: "FedEx, booked for you",
  auspost: "Australia Post, booked for you",
  shipglobal: "ShipGlobal, booked for you",
  manual: "Self-ship: you book the courier",
}

export const isReturnOption = (o: OptionLike) =>
  (o.rules ?? []).some((r) => r?.attribute === "is_return" && String(r?.value) === "true")

/** "Delhivery, booked for you", from the option's provider id. */
export const shippingOptionCarrier = (o: OptionLike): string => {
  const id = String(o.provider_id ?? "").split("_")[0].toLowerCase()
  return CARRIERS[id] ?? (o.name || "Shipping")
}
