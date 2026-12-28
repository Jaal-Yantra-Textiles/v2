import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { resolvePartnerWebsiteWorkflow } from "../../../../../../workflows/partners/resolve-partner-website"
import { getPartnerInspectionRecord } from "../../lib/partner-inspection"

/**
 * The partner and website a staff shell route acts on (#3033).
 *
 * 404 on an unknown partner, and 404 on a partner whose storefront has no
 * website yet, so staff never edit a store that does not exist.
 */
export async function adminPartnerWebsite(
  partnerId: string,
  container: MedusaContainer
): Promise<{ partner: any; website: any }> {
  const partner = await getPartnerInspectionRecord(partnerId, container)
  const { result } = await resolvePartnerWebsiteWorkflow(container).run({ input: { partner } })
  if (!result.website) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      result.message || `Partner ${partnerId} has no storefront website`
    )
  }
  return { partner, website: result.website }
}
