import type { MedusaContainer } from "@medusajs/framework/types"

import { isFirstOfMonthUtc } from "../lib/job-schedule"
import { mailPartnerBill } from "../lib/partner-bill-payment"
import { runPartnerBills } from "../lib/partner-bill-run"
import { networkOnly } from "../lib/instance-profile"

/**
 * #2732 — on the 1st of each month, bill every paid-plan partner for the month
 * before and email each bill (with its PayU link). First run: 1 Jan 2027,
 * for December 2026. Re-runs make no second bill and send no second email.
 *
 * The schedule is DAILY and the job leaves early on every day but the 1st. A
 * true monthly schedule ("30 3 1 * *") puts the next run up to 31 days away,
 * further than a Node timer can hold: on the in-memory workflow engine (tests,
 * local dev) the job then fired in a tight loop. See `lib/job-schedule.ts`.
 *
 * Kill switch: PARTNER_BILLS_DISABLED=1.
 */
async function generatePartnerBills(container: MedusaContainer) {
  if (!isFirstOfMonthUtc(new Date())) return
  const logger: any = container.resolve("logger")
  if (process.env.PARTNER_BILLS_DISABLED === "1") {
    logger.info("[partner-bills] disabled by PARTNER_BILLS_DISABLED")
    return
  }
  try {
    const r = await runPartnerBills(container, { dryRun: false })
    let mailed = 0
    for (const row of r.rows) {
      if (row.action !== "created" || !row.bill_id) continue
      const m = await mailPartnerBill(container, row.bill_id)
      if (m.sent) mailed++
      else logger.warn(`[partner-bills] ${row.bill_id} not mailed: ${m.reason}`)
    }
    const errors = r.rows.filter((x) => x.action === "error")
    for (const e of errors) logger.error(`[partner-bills] ${e.partner_id}: ${e.error}`)
    logger.info(
      `[partner-bills] ${r.period.start.slice(0, 7)}: ${r.rows.filter((x) => x.action === "created").length} billed, ${mailed} mailed, ${errors.length} errors`
    )
  } catch (e: any) {
    logger.error(`[partner-bills] run failed: ${e?.message ?? e}`)
  }
}

export const config = {
  name: "generate-partner-bills",
  // 09:00 IST every day; the job itself only works on the 1st (see above).
  schedule: "30 3 * * *",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(generatePartnerBills)
