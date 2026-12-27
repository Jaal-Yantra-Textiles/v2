import { Module } from "@medusajs/framework/utils"

import PartnerInventoryService from "./service"

export const PARTNER_INVENTORY_MODULE = "partner_inventory"

export default Module(PARTNER_INVENTORY_MODULE, {
  service: PartnerInventoryService,
})
