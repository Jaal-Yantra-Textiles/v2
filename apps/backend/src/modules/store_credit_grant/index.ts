import { Module } from "@medusajs/framework/utils"

import StoreCreditGrantService from "./service"

export const STORE_CREDIT_GRANT_MODULE = "store_credit_grant"

const StoreCreditGrantModule = Module(STORE_CREDIT_GRANT_MODULE, {
  service: StoreCreditGrantService,
})

export { StoreCreditGrantModule }

export default StoreCreditGrantModule
