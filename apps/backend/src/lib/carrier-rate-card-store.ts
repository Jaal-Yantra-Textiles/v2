import { MedusaContainer } from "@medusajs/framework/types"

import { CARRIER_RATE_CARD_MODULE } from "../modules/carrier_rate_card"
import CarrierRateCardService from "../modules/carrier_rate_card/service"
import { CarrierQuote, quoteFromRateCard, shipmentLane, ZoneAddress, ParcelBox, chargeableKg } from "./carrier-rates"
import type { RateCardInput } from "./dtdc-contract-cards"

/**
 * #2949 — save rate cards. A new card for the same carrier + service
 * replaces the active one: the old row is kept (valid_to set, inactive) so a
 * past booking can still be checked against the card it was priced on.
 */
export const saveRateCards = async (container: MedusaContainer, cards: RateCardInput[]) => {
  const svc = container.resolve<CarrierRateCardService>(CARRIER_RATE_CARD_MODULE)
  const now = new Date()
  const saved: any[] = []
  for (const c of cards) {
    const current = await svc.listCarrierRateCards({ carrier: c.carrier, service: c.service, is_active: true })
    if (current.length) {
      await svc.updateCarrierRateCards(current.map((r: any) => ({ id: r.id, is_active: false, valid_to: now })))
    }
    const row = await svc.createCarrierRateCards({
      carrier: c.carrier,
      service: c.service,
      name: c.name,
      lane: c.lane,
      currency: c.currency,
      volumetric_divisor: c.volumetric_divisor,
      fuel_surcharge_percent: c.fuel_surcharge_percent,
      zones: c.zones as any,
      risk_surcharge: (c.risk_surcharge ?? null) as any,
      valid_from: new Date(c.valid_from),
      source: c.source ?? null,
      notes: c.notes ?? null,
      is_active: true,
    } as any)
    saved.push(row)
  }
  return saved
}

export type QuoteRequest = {
  from: ZoneAddress
  to: ZoneAddress
  actual_kg: number
  boxes?: ParcelBox[]
  declared_value?: number
  /** Default: from the weight (above the B2B threshold → b2b cards). */
  lane?: "b2c" | "b2b" | "any"
  carrier?: string
}

/** Estimate from every active card that fits the shipment's lane, cheapest first. */
export const quoteFromActiveCards = async (
  container: MedusaContainer,
  req: QuoteRequest
): Promise<{ lane: "b2c" | "b2b"; quotes: CarrierQuote[]; errors: { card: string; error: string }[] }> => {
  const svc = container.resolve<CarrierRateCardService>(CARRIER_RATE_CARD_MODULE)
  const cards: any[] = await svc.listCarrierRateCards({
    is_active: true,
    ...(req.carrier ? { carrier: req.carrier } : {}),
  })
  // The lane is decided on actual weight first; each card then charges on
  // its own volumetric divisor.
  const roughKg = Math.max(
    ...[req.actual_kg, ...cards.map((c) => chargeableKg(req.actual_kg, req.boxes ?? [], c.volumetric_divisor))]
  )
  const lane = req.lane && req.lane !== "any" ? req.lane : shipmentLane(roughKg)
  const quotes: CarrierQuote[] = []
  const errors: { card: string; error: string }[] = []
  for (const c of cards) {
    if (req.lane !== "any" && c.lane !== lane) continue
    try {
      quotes.push(quoteFromRateCard(c, req))
    } catch (e: any) {
      errors.push({ card: `${c.carrier}/${c.service}`, error: e.message })
    }
  }
  quotes.sort((a, b) => a.total - b.total)
  return { lane, quotes, errors }
}
