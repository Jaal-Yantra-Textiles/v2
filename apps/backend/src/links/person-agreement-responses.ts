import PersonModule from "../modules/person"
import AgreementResponseModule from "../modules/agreement-responses"
import { defineLink } from "@medusajs/framework/utils"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("agreement-responses") ? OFF_LINK : defineLink(
  { linkable: PersonModule.linkable.person, isList: true, filterable: ["id", "name"] },
  { linkable: AgreementResponseModule.linkable.agreementResponse, isList: true, filterable: ["id", "agreement_id", "status", "agreed"] }
)
