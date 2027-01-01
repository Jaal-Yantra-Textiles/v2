import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { LOCATION_OWNERSHIP_MODULE } from "../../apps/backend/src/modules/location_ownership"
import { PARTNER_MODULE } from "../../apps/backend/src/modules/partner"
import { PARTNER_CAPABILITY_MODULE } from "../../apps/backend/src/modules/partner_capability"
import { createCapabilityRateWorkflow } from "../../apps/backend/src/workflows/partner/capability-rates"
import { createPartnerLogin, giveProducerPlan } from "./partner-login"

/** What the maker's card says. Invented figures; the specs read them from here. */
export const SHIRT_RATE = 560
export const JACKET_RATE = 3900
const JYT_SHELF_CITY = "Dharamshala"

/**
 * A producer and a tailor for `partner-sample-journey.spec.ts`: only what no
 * route can set (logins, the producer plan, each one's own store, the tailor's
 * prices). The spec does the rest over HTTP and in the browser.
 *
 * The tailor has two stitching prices, each said of a different product: a
 * shirt and a jacket. A producer asking about a shirt must see the shirt's.
 */
export async function seedSampleJourney(container: any) {
  const producer = await createPartnerLogin(container, "Riverbend Studio", "e2e-sample-producer")
  const maker = await createPartnerLogin(container, "Loomside Tailors", "e2e-sample-maker")
  await giveProducerPlan(container, producer.id)

  const capability: any = container.resolve(PARTNER_CAPABILITY_MODULE)
  const priced = async (product_type: string, price: number) => {
    const sample = await capability.createPartnerCapabilitySamples({
      partner_id: maker.id, title: `A ${product_type.toLowerCase()}`, product_type, source: "admin", captured_at: new Date(),
    })
    await createCapabilityRateWorkflow(container).run({
      input: {
        partner_id: maker.id, technique: "stitching", unit: "piece", price_low: price, setup_fee: 0, lead_days: 10,
        source: "partner_quoted", status: "confirmed", sample_id: sample.id,
      } as any,
    })
  }
  await priced("Shirt", SHIRT_RATE)
  await priced("Jacket", JACKET_RATE)

  // One store each, with a pincode: a courier price is asked from one to the other.
  const store = async (partnerId: string, name: string, city: string, postal_code: string, province: string) => {
    const location = await container.resolve(Modules.STOCK_LOCATION).createStockLocations({
      name,
      address: { address_1: "1 Sample Road", city, country_code: "in", postal_code, province, phone: "9000000001" },
    })
    await container
      .resolve(ContainerRegistrationKeys.LINK)
      .create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: location.id } }])
    return location.id as string
  }
  await store(producer.id, "E2E Riverbend store", "Jaipur", "302001", "Rajasthan")
  await store(maker.id, "E2E Loomside workshop", "Delhi", "110001", "Delhi")

  // JYT's own shelf, with an address: the spec puts cloth on it, and pieces sent for a paid
  // inspection go here. The e2e step that checks the inspection names it in
  // JYT_INSPECTION_LOCATION_ID, because other specs add JYT shelves of their own.
  const shelf = await container.resolve(Modules.STOCK_LOCATION).createStockLocations({
    name: "E2E JYT sample shelf",
    address: { address_1: "2 Sample Road", city: JYT_SHELF_CITY, country_code: "in", postal_code: "176215", province: "Himachal Pradesh", phone: "9000000002" },
  })
  await container.resolve(LOCATION_OWNERSHIP_MODULE).createLocationOwnerships({ stock_location_id: shelf.id, is_core: true })
  return { producer, maker, shirtRate: SHIRT_RATE, jacketRate: JACKET_RATE, jytShelf: shelf.id as string, jytShelfCity: JYT_SHELF_CITY }
}
