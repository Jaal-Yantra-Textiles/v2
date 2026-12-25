import { MedusaService } from "@medusajs/framework/utils"

import LinkShipment from "./models/link-shipment"

/** #343 — JYT's records of work it did for dedicated instances over the link. */
class JytLinkService extends MedusaService({
  LinkShipment,
}) {}

export default JytLinkService
