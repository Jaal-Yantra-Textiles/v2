import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOnly } from "../lib/instance-profile"
import { runSampleFaultTimeouts } from "../workflows/design-inquiries/sample-fault"

/**
 * A maker has two days to say whether a failed sample is their mistake; then
 * JYT decides (founder, 2026-12-31). Also tries again to reach a maker whose
 * email did not go out: their two days have not started.
 */
async function sampleFaultTimeouts(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const { told, with_jyt } = await runSampleFaultTimeouts(container)
    if (told.length || with_jyt.length) logger.info(`[sample-fault] told ${told.length}, for JYT to decide ${with_jyt.length}`)
  } catch (e: any) {
    logger.warn(`[sample-fault] sweep failed: ${e?.message ?? e}`)
  }
}

export const config = {
  name: "sample-fault-timeouts",
  schedule: "35 * * * *",
}

// JYT network work, off on a partner's store instance.
export default networkOnly(sampleFaultTimeouts)
