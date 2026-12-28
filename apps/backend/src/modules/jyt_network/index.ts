import { Module } from "@medusajs/framework/utils"

import JytNetworkService from "./service"

export const JYT_NETWORK_MODULE = "jyt_network"

export default Module(JYT_NETWORK_MODULE, {
  service: JytNetworkService,
})
