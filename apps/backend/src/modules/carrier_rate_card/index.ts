import { Module } from "@medusajs/framework/utils"

import CarrierRateCardService from "./service"

export const CARRIER_RATE_CARD_MODULE = "carrier_rate_card"

export default Module(CARRIER_RATE_CARD_MODULE, {
  service: CarrierRateCardService,
})
