import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { PARTNER_MODULE } from "../../apps/backend/src/modules/partner"
import { createCapabilityRateWorkflow } from "../../apps/backend/src/workflows/partner/capability-rates"
import { createPartnerLogin, giveProducerPlan } from "./partner-login"

/**
 * A producer, a stitching maker and the maker's store: only what no route can
 * set. `partner-design-activities-live.spec.ts` does the rest over HTTP, the
 * way people do it.
 */
export async function seedDesignActivities(container: any) {
  const producer = await createPartnerLogin(container, "Collarline Studio", "e2e-plan-producer")
  const maker = await createPartnerLogin(container, "Neemstitch Tailors", "e2e-plan-maker")
  await giveProducerPlan(container, producer.id)
  await createCapabilityRateWorkflow(container).run({
    input: {
      partner_id: maker.id, technique: "stitching", unit: "piece", price_low: 100, price_high: 100, setup_fee: 0,
      lead_days: 10, source: "partner_quoted", status: "confirmed",
    } as any,
  })
  const store = async (partnerId: string, name: string) => {
    const location = await container.resolve(Modules.STOCK_LOCATION).createStockLocations({
      name,
      address: { address_1: "1 Sample Road", city: "Jaipur", country_code: "in", postal_code: "302001", province: "Rajasthan" },
    })
    await container
      .resolve(ContainerRegistrationKeys.LINK)
      .create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: location.id } }])
    return location.id as string
  }
  await store(producer.id, "E2E studio store")
  return { producer, maker, makerStoreId: await store(maker.id, "E2E workshop") }
}
