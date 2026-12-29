import { MedusaService } from "@medusajs/framework/utils"

import LinkAccount from "./models/link-account"
import LinkDepositEntry from "./models/link-deposit-entry"
import LinkListing from "./models/link-listing"
import LinkMakerItem from "./models/link-maker-item"
import LinkMakerOrder from "./models/link-maker-order"
import LinkPayment from "./models/link-payment"
import LinkProductionJob from "./models/link-production-job"
import LinkReferral from "./models/link-referral"
import LinkServer from "./models/link-server"
import LinkShipment from "./models/link-shipment"
import MainBuildRun from "./models/main-build-run"

/** #343 — JYT's records of work it did for dedicated instances over the link. */
class JytLinkService extends MedusaService({
  LinkShipment,
  LinkPayment,
  LinkMakerItem,
  LinkMakerOrder,
  LinkDepositEntry,
  LinkAccount,
  LinkReferral,
  LinkListing,
  LinkProductionJob,
  LinkServer,
  MainBuildRun,
}) {}

export default JytLinkService
