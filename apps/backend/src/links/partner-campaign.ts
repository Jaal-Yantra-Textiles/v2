import { defineLink } from "@medusajs/framework/utils"
import PromotionModule from "@medusajs/medusa/promotion"

import PartnerModule from "../modules/partner"

/**
 * A campaign belongs to the partner who made it. This link is the tenant
 * boundary, as `partner-promotion` is for coupons: a partner lists, opens,
 * edits and fills only campaigns linked to them.
 */
export default defineLink(
  {
    linkable: PartnerModule.linkable.partner,
    isList: true,
  },
  {
    linkable: PromotionModule.linkable.campaign,
    isList: true,
  }
)
