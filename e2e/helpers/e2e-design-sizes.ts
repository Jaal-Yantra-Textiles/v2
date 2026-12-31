import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { createCapabilityRateWorkflow } from "../../apps/backend/src/workflows/partner/capability-rates"
import { createPartnerLogin, giveProducerPlan } from "./partner-login"

/** A producer's designs, and a maker who was given one of them. For `partner-design-sizes.spec.ts`. */
export async function seedDesignSizes(container: any) {
  const designs: any = container.resolve("design")
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  const producer = await createPartnerLogin(container, "Sampleton Studio", "e2e-sizes-producer")
  const maker = await createPartnerLogin(container, "Testwell Stitching", "e2e-sizes-maker")
  await giveProducerPlan(container, producer.id)
  await createCapabilityRateWorkflow(container).run({
    input: {
      partner_id: maker.id, technique: "stitching", unit: "piece", price_low: 100, price_high: 100, setup_fee: 0,
      lead_days: 10, source: "partner_quoted", status: "confirmed",
    } as any,
  })
  const design = async (name: string, over: Record<string, unknown> = {}) =>
    [
      await designs.createDesigns({
        name, description: "Made up for a test", design_type: "Original", status: "Conceptual", priority: "Medium",
        owner_partner_id: producer.id, ...over,
      }),
    ].flat()[0].id as string
  // Sizes the old way: a map, with a measurement no form knows and one in words.
  const olderId = await design("Older sizes shirt", { custom_sizes: { M: { chest: 96, "collar band": 4, length: "38 in" } } })
  const emptyId = await design("No sizes shirt")
  // Making a design links it to its owner too; without that link the owner cannot open it.
  await link.create([
    { design: { design_id: olderId }, partner: { partner_id: producer.id } },
    { design: { design_id: emptyId }, partner: { partner_id: producer.id } },
    { design: { design_id: olderId }, partner: { partner_id: maker.id } },
  ])
  return { producer, maker, olderId, emptyId }
}
