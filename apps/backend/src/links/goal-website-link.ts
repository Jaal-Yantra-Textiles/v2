import { defineLink } from "@medusajs/framework/utils"
import AdPlanningModule from "../modules/ad-planning"
import WebsiteModule from "../modules/website"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * Read-only link from ConversionGoal to Website
 *
 * Enables graph queries like:
 * - Get conversion goal with website details
 * - Get website with all its conversion goals
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("ad-planning") ? OFF_LINK : defineLink(
  {
    linkable: WebsiteModule.linkable.website,
    field: "id",
    isList: true,
  },
  {
    ...AdPlanningModule.linkable.conversionGoal.id,
    primaryKey: "website_id",
  },
  {
    readOnly: true,
  }
)
