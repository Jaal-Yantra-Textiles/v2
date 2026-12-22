import { defineLink } from "@medusajs/framework/utils"
import PromotionModule from "@medusajs/medusa/promotion"

import PartnerModule from "../modules/partner"

/**
 * A coupon belongs to the partner who made it. This link is the tenant
 * boundary: a partner lists, opens and edits only promotions linked to them.
 */
export default defineLink(
  {
    linkable: PartnerModule.linkable.partner,
    isList: true,
  },
  {
    linkable: PromotionModule.linkable.promotion,
    isList: true,
  }
)
