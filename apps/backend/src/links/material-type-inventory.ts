import { defineLink } from "@medusajs/framework/utils";
import InventoryModule from "@medusajs/medusa/inventory";
import RawMaterialModule from "../modules/raw_material";
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("raw_material") ? OFF_LINK : defineLink(
 {
   linkable: InventoryModule.linkable.inventoryItem,
 },
 RawMaterialModule.linkable.materialTypes
)