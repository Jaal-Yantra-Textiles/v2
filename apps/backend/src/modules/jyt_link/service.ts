import { MedusaService } from "@medusajs/framework/utils"

import LinkAccount from "./models/link-account"
import LinkDepositEntry from "./models/link-deposit-entry"
import LinkMakerItem from "./models/link-maker-item"
import LinkMakerOrder from "./models/link-maker-order"
import LinkPayment from "./models/link-payment"
import LinkReferral from "./models/link-referral"
import LinkShipment from "./models/link-shipment"

/** #343 — JYT's records of work it did for dedicated instances over the link. */
class JytLinkService extends MedusaService({
  LinkShipment,
  LinkPayment,
  LinkMakerItem,
  LinkMakerOrder,
  LinkDepositEntry,
  LinkAccount,
  LinkReferral,
}) {}

export default JytLinkService
