import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import JytLinkPayuProviderService from "./service"

export default ModuleProvider(Modules.PAYMENT, {
  services: [JytLinkPayuProviderService],
})
