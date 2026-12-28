import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOnly } from "../lib/instance-profile"
import { alertAdmin } from "../lib/payments/purchase-bill-payu"
import { choiceAlertDays, selectUnchosenLossesDue } from "../lib/transit-loss-choice"
import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"

/**
 * Founder 2026-12-28 — a producer who has not chosen credit or a replacement
 * for pieces lost in transit within `TRANSIT_LOSS_CHOICE_ALERT_DAYS` (default
 * 14) is flagged to staff, once per loss (`choice_reminded_at`). Nobody picks
 * for the producer: staff ask them, then record the answer
 * (POST /admin/transit-losses/:id/choose).
 */
async function transitLossChoiceAlerts(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const days = choiceAlertDays()
    const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const rows: any[] = await service.listTransitLosses(
      { producer_choice: null, choice_reminded_at: null },
      { take: 500, order: { created_at: "ASC" } }
    )
    const due = selectUnchosenLossesDue(rows, new Date(), days)
    for (const r of due) {
      try {
        await alertAdmin(
          container,
          "Producer has not chosen for lost pieces",
          `Transit loss ${r.id}: ${r.pieces_lost} piece(s) worth ₹${r.amount} lost on run ${r.production_run_id}, ` +
            `${days}+ days and producer ${r.producer_partner_id} has not chosen credit or a replacement. ` +
            `Ask them, then record it with choose_transit_loss_remedy. Never pick for them.`
        )
        await service.updateTransitLosses({ id: r.id, choice_reminded_at: new Date() })
      } catch (e: any) {
        logger.error(`[transit-loss-choice-alerts] ${r.id}: ${e?.message ?? e}`)
      }
    }
    if (due.length) logger.info(`[transit-loss-choice-alerts] flagged ${due.length} loss(es)`)
  } catch (e: any) {
    logger.error(`[transit-loss-choice-alerts] batch failed: ${e?.message ?? e}`)
  }
}

export const config = {
  name: "transit-loss-choice-alerts",
  schedule: "15 10 * * *",
}

// JYT network work, off on a partner's store instance.
export default networkOnly(transitLossChoiceAlerts)
