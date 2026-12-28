import { MedusaService } from "@medusajs/framework/utils"

import InventoryAdjustment from "./models/inventory-adjustment"

/** partner_inventory — the adjustment log behind the partner inventory API. */
class PartnerInventoryService extends MedusaService({
  InventoryAdjustment,
}) {}

export default PartnerInventoryService
