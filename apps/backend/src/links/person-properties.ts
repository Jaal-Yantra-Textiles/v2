import { defineLink } from "@medusajs/framework/utils";
import PersonModule from "../modules/person";
import PersonPropertyModule from "../modules/personproperty";
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// One Person has one profile-properties record (isList: false).
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("personproperty") ? OFF_LINK : defineLink(
  PersonModule.linkable.person,
  {
    linkable: PersonPropertyModule.linkable.personProperty,
    field: "properties",
  }
);
