import { MedusaService } from "@medusajs/framework/utils"

import JytNetworkSetting from "./models/jyt-network-setting"
import NetworkProductionJob from "./models/network-production-job"

/**
 * #3090 — the dedicated store's side of the JYT network: the seller's switches
 * and the store's record of what it sent JYT. (JYT's own records of that work
 * live in `jyt_link`.)
 */
class JytNetworkService extends MedusaService({
  JytNetworkSetting,
  NetworkProductionJob,
}) {}

export default JytNetworkService
