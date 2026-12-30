import { defineLink } from "@medusajs/framework/utils"

import PartnerModule from "../modules/partner"
import RawMaterialModule from "../modules/raw_material"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * The partner who makes a material (the weaver of a fabric), set by JYT staff.
 * One partner per material; empty = read it from the purchase orders
 * (`lib/material-suppliers`). A producer sees the partner's name only.
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("raw_material") ? OFF_LINK : defineLink(
  { linkable: RawMaterialModule.linkable.rawMaterials, isList: true },
  PartnerModule.linkable.partner,
  { database: { table: "raw_material_supplier" } }
)
