import { defineLink } from "@medusajs/framework/utils";
import PersonModule from "../modules/person";
import PersonTypeModule from "../modules/persontype";
import { linkOff, OFF_LINK } from "../lib/instance-modules"


// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("persontype") ? OFF_LINK : defineLink(
  { linkable: PersonModule.linkable.person, isList: true },
  { linkable: PersonTypeModule.linkable.personType, isList: true , field: 'person_type' }
)