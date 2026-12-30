import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOnly } from "../lib/instance-profile"
import { repairHalfSentSamples } from "../lib/sample-first"
import { tellMakersOfRequest } from "../workflows/design-inquiries/create-estimate-request"

/** "Ask for a sample first" that stopped half way is put right: see lib/sample-first.ts. */
async function sampleFirstRepair(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const out = await repairHalfSentSamples(container, (id) => tellMakersOfRequest(container, id))
    if (out.removed.length || out.sent.length || out.for_staff.length) {
      logger.info(`[sample-first] removed ${out.removed.length}, sent ${out.sent.length}, for staff ${out.for_staff.length}`)
    }
  } catch (e: any) {
    logger.warn(`[sample-first] repair failed: ${e?.message ?? e}`)
  }
}

export const config = {
  name: "sample-first-repair",
  schedule: "*/15 * * * *",
}

// JYT network work, off on a partner's store instance.
export default networkOnly(sampleFirstRepair)
