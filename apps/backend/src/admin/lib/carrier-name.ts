/**
 * A courier's name as staff read it. The one place admin screens ask: the run
 * page, the order's shipment widget and the inventory order's shipments all
 * showed the stored id (`india_post`) before.
 *
 * A name we do not know is shown as it was typed (an operator's "Bluedart" on
 * a hand-attached parcel stays "Bluedart").
 */
const NAMES: Record<string, string> = {
  india_post: "India Post",
  shiprocket: "Shiprocket",
  delhivery: "Delhivery",
  dtdc: "DTDC",
  shipglobal: "ShipGlobal",
  starfleet: "StarFleet",
}

export const carrierName = (carrier?: string | null): string => {
  const typed = String(carrier ?? "").trim()
  const key = typed.toLowerCase()
  if (/^india[\s_-]*post$/.test(key)) return NAMES.india_post
  return NAMES[key] ?? typed
}
