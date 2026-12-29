import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sweepEnquiryDeposits } from "../lib/buying-requests/deposit"
import { networkOnly } from "../lib/instance-profile"

/**
 * Hourly: return buying request deposits nobody quoted on in time, retry
 * refunds that failed, and catch a payment whose event was missed (#2984).
 */
async function reviewEnquiryDeposits(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const c = await sweepEnquiryDeposits(container)
    if (c.confirmed || c.refunded || c.retried || c.errors) {
      logger.info(`[buying-request] confirmed=${c.confirmed} refunded=${c.refunded} retried=${c.retried} errors=${c.errors}`)
    }
  } catch (e: any) {
    logger.error(`[buying-request] deposit review failed: ${e?.message ?? e}`)
  }
}

export default networkOnly(reviewEnquiryDeposits)

export const config = { name: "review-enquiry-deposits", schedule: "17 * * * *" }
