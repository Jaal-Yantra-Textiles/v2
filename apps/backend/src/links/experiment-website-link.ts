import { defineLink } from "@medusajs/framework/utils"
import AdPlanningModule from "../modules/ad-planning"
import WebsiteModule from "../modules/website"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * Read-only link from ABExperiment to Website
 *
 * Enables graph queries like:
 * - Get experiment with website details
 * - Get website with all its A/B experiments
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("ad-planning") ? OFF_LINK : defineLink(
  {
    linkable: WebsiteModule.linkable.website,
    field: "id",
    isList: true,
  },
  {
    ...AdPlanningModule.linkable.aBExperiment.id,
    primaryKey: "website_id",
  },
  {
    readOnly: true,
  }
)
