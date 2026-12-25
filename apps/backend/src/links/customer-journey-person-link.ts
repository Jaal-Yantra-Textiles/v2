import { defineLink } from "@medusajs/framework/utils"
import AdPlanningModule from "../modules/ad-planning"
import PersonModule from "../modules/person"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * Read-only link from CustomerJourney to Person
 *
 * Enables graph queries like:
 * - Get journey event with person details
 * - Get person with all their journey events
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("ad-planning") ? OFF_LINK : defineLink(
  {
    linkable: PersonModule.linkable.person,
    field: "id",
    isList: true,
  },
  {
    ...AdPlanningModule.linkable.customerJourney.id,
    primaryKey: "person_id",
  },
  {
    readOnly: true,
  }
)
