import { model } from "@medusajs/framework/utils"

/**
 * #2949 — a carrier's contracted price list, one row per carrier service
 * (e.g. DTDC Priority, DTDC Ground Express). The prices live in `zones`
 * (see `lib/carrier-rates.ts` for the shape and the calculator).
 *
 * 🔒 Negotiated rates are private and the repo is public: rows are loaded
 * from a local file (scripts/load-carrier-rate-card.ts) or the admin API,
 * never from code or migrations.
 */
const CarrierRateCard = model.define("carrier_rate_card", {
  id: model.id({ prefix: "crc" }).primaryKey(),
  carrier: model.text().searchable(),
  service: model.text(),
  name: model.text(),
  /** b2c = parcels; b2b = heavy / surface (above the B2B weight). */
  lane: model.enum(["b2c", "b2b"]).default("b2c"),
  currency: model.text().default("inr"),
  /** cm³ per kg: L×B×H / divisor = volumetric kg. */
  volumetric_divisor: model.number(),
  /** % of freight, e.g. 20. */
  fuel_surcharge_percent: model.float().default(0),
  /** zone → slabs, see CarrierZoneRate in lib/carrier-rates.ts */
  zones: model.json(),
  /** owner's risk etc.: { percent, min_amount } */
  risk_surcharge: model.json().nullable(),
  valid_from: model.dateTime(),
  valid_to: model.dateTime().nullable(),
  is_active: model.boolean().default(true),
  source: model.text().nullable(),
  notes: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default CarrierRateCard
