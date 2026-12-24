import type { MedusaContainer } from "@medusajs/framework/types"

import { chasePartnerBills } from "../lib/partner-bill-payment"
import { networkOnly } from "../lib/instance-profile"

/**
 * #2732 — daily: mail each open monthly bill's next stage (reminder at 10
 * days, overdue at 14, ended at 21) and pause / end the plan of an unpaid
 * bill. Also re-tries an "issued" mail that failed on the 1st.
 */
async function chasePartnerBillsJob(container: MedusaContainer) {
  const logger: any = container.resolve("logger")
  if (process.env.PARTNER_BILLS_DISABLED === "1") return
  try {
    const rows = await chasePartnerBills(container)
    if (rows.length) {
      logger.info(
        `[partner-bills] chase: ${rows.map((r) => `${r.bill_id} ${r.stage}${r.mailed ? " mailed" : ""}${r.plan ? ` plan ${r.plan}` : ""}`).join("; ")}`
      )
    }
  } catch (e: any) {
    logger.error(`[partner-bills] chase failed: ${e?.message ?? e}`)
  }
}

export const config = {
  name: "chase-partner-bills",
  schedule: "0 4 * * *", // daily 09:30 IST
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(chasePartnerBillsJob)
