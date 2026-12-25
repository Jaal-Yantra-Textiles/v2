import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import JytLinkFulfillmentService from "./service"

export default ModuleProvider(Modules.FULFILLMENT, {
  services: [JytLinkFulfillmentService],
})
