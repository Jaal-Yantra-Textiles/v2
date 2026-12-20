import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import InGstTaxProvider from "./service"

/** Registered as `tp_in-gst_in-gst`; set it on the IN tax region (#2973). */
export default ModuleProvider(Modules.TAX, {
  services: [InGstTaxProvider],
})
