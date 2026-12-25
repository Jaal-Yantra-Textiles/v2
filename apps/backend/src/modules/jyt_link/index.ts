import { Module } from "@medusajs/framework/utils"

import JytLinkService from "./service"

export const JYT_LINK_MODULE = "jyt_link"

export default Module(JYT_LINK_MODULE, {
  service: JytLinkService,
})
