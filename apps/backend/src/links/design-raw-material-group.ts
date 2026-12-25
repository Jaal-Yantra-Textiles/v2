import { defineLink } from "@medusajs/framework/utils"
import DesignModule from "../modules/designs"
import RawMaterialModule from "../modules/raw_material"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * #817 S4 — let a design pin one or more raw_material_groups (its material
 * palette at the group grain). The color stays unresolved until production,
 * where `resolved_raw_material_id` records which specific color variant was
 * chosen (consumption still targets a concrete inventory_item = one color).
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("designs", "raw_material") ? OFF_LINK : defineLink(
  { linkable: DesignModule.linkable.design, isList: true },
  { linkable: RawMaterialModule.linkable.rawMaterialGroup, isList: true },
  {
    database: {
      extraColumns: {
        // The color chosen at production time (a raw_material in the group).
        resolved_raw_material_id: { type: "text", nullable: true },
        note: { type: "text", nullable: true },
        metadata: { type: "json", nullable: true },
      },
    },
  }
)
