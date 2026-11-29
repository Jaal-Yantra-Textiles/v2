/**
 * Which DTDC service an inventory shipment books when nobody chose one.
 *
 * The account default is `B2C PRIORITY`, which is AIR (label "Mode: AR") and
 * the expensive way to move supplier fabric. Founder's call, 2026-11-29, after
 * the live DTDC test booked 5 kg by air: use `B2C SMART EXPRESS`, the cheapest
 * of the four services the live account lists (B2C SMART EXPRESS, B2C
 * PRIORITY, B2C PREMIUM, B2C GROUND ECONOMY), for every DTDC inventory
 * shipment. An explicit choice still wins. Override with env
 * DTDC_INVENTORY_SERVICE_TYPE.
 */
export const DTDC_INVENTORY_DEFAULT_SERVICE = "B2C SMART EXPRESS"

export const dtdcInventoryService = (
  raw: string | undefined = process.env.DTDC_INVENTORY_SERVICE_TYPE
): string => (raw && raw.trim() ? raw.trim() : DTDC_INVENTORY_DEFAULT_SERVICE)

export function pickDtdcService(input: {
  carrier?: string | null
  preferred?: string | number | null
  service?: string
}): string | number | undefined {
  const preferred = input.preferred
  if (preferred !== undefined && preferred !== null && String(preferred).trim() !== "") return preferred
  if (String(input.carrier || "").trim().toLowerCase() !== "dtdc") return undefined
  return input.service ?? dtdcInventoryService()
}
