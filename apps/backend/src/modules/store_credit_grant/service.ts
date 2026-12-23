import { MedusaService } from "@medusajs/framework/utils"

import StoreCreditGrant from "./models/store-credit-grant"
import StoreCreditRedemption from "./models/store-credit-redemption"

/**
 * Scoped store credit: who was given how much, for which store, paid for by
 * whom (`StoreCreditGrant`), and where it was spent (`StoreCreditRedemption`).
 * The rules live in `src/lib/store-credit/`.
 */
class StoreCreditGrantService extends MedusaService({ StoreCreditGrant, StoreCreditRedemption }) {}

export default StoreCreditGrantService
