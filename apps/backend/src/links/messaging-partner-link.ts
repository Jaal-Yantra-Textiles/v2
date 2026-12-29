import { defineLink } from "@medusajs/framework/utils"
import PartnerModule from "../modules/partner"
import MessagingModule from "../modules/messaging"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("messaging") ? OFF_LINK : defineLink(
    { linkable: PartnerModule.linkable.partner, isList: true, filterable: ["id", "name", "handle", "status"] },
    { linkable: MessagingModule.linkable.messagingConversation, isList: true, filterable: ["id", "status", "phone_number"] }
)
