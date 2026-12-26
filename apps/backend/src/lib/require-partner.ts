import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_MODULE } from "../modules/partner"

/** The partner, or a NOT_FOUND: money must never be recorded against an id nobody has. */
export async function requirePartner(container: MedusaContainer, partnerId: string): Promise<any> {
  const partners: any = container.resolve(PARTNER_MODULE)
  const partner = await partners.retrievePartner(partnerId).catch(() => null)
  if (!partner) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Partner not found")
  return partner
}
