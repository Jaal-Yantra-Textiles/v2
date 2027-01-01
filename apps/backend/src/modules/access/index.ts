import { Module } from "@medusajs/framework/utils"

import AccessService from "./service"

export const ACCESS_MODULE = "access"

export default Module(ACCESS_MODULE, { service: AccessService })
