import { defineLink } from "@medusajs/framework/utils"
import AdPlanningModule from "../modules/ad-planning"
import SocialsModule from "../modules/socials"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * Read-only link from CampaignAttribution to AdCampaign
 *
 * Enables graph queries like:
 * - Get attribution with campaign details
 * - Get campaign with all its attributions
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("ad-planning") ? OFF_LINK : defineLink(
  {
    linkable: SocialsModule.linkable.adCampaign,
    field: "id",
    isList: true,
  },
  {
    ...AdPlanningModule.linkable.campaignAttribution.id,
    primaryKey: "ad_campaign_id",
  },
  {
    readOnly: true,
  }
)
