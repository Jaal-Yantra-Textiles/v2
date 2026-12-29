import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import IndiaPostFulfillmentService from "./service"

export default ModuleProvider(Modules.FULFILLMENT, {
  services: [IndiaPostFulfillmentService],
})
