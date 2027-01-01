import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { PAYMENT_SUBMISSIONS_MODULE } from "../../../modules/payment_submissions"
import { assessRunPayout } from "../../production-runs/lib/run-payable"
import { hydrateRunKind } from "../../production-runs/lib/run-kind"
import { createPaymentSubmissionWorkflow } from "../create-payment-submission"
import { notifyPayoutNotDrafted } from "./notify-payout-not-drafted"
import { applyRunRetention } from "./apply-run-retention"

/**
 * Pre-fill a partner's payment submission for one completed run.
 *
 * ## Why this is a function rather than a subscriber body
 *
 * It used to run in exactly one place: the moment `production_run.completed`
 * fired. That is the moment MOST of the facts exist — the design, the partner,
 * the ordered quantity, the cost the partner typed into the completion form —
 * but it is not the moment they ALL do.
 *
 * 🔴 A run completed with no agreed rate is `no_cost`, and nothing ever looked
 * at it again. On the local database 97 of 215 completed runs carry no cost;
 * the partner finished the job and no price was recorded. An admin setting that
 * price afterwards — through the cost drawer, which is the documented way —
 * produced no draft, ever. The work stayed unpaid unless somebody remembered to
 * raise a submission by hand.
 *
 * `refreshUnclaimedDraftPayouts` already runs on that same correction and
 * re-prices a Draft that EXISTS. This is its missing other half: create one
 * where none does. The two are deliberately adjacent in the update route.
 *
 * ⚠️ NOT triggered by an output correction. `runPayableAmount` bills the
 * ORDERED quantity by design (#456), so correcting `produced_quantity` does not
 * move this money and must not manufacture a draft.
 *
 * ## Idempotent, by asking rather than by catching
 *
 * The create workflow already refuses a design that sits in an open submission,
 * and the run-claim guard refuses a run already claimed — so a second call was
 * always safe. But relying on an exception means the log says "no draft
 * created — <some guard's message>" and the caller cannot tell "already done"
 * from "went wrong". This asks first, and says which.
 */

export type AutoDraftOutcome = {
  drafted: boolean
  /**
   * `drafted`, `already_claimed`, or the `assessRunPayout` reason
   * (`no_cost`, `no_partner`, `run_not_completed`, `provenance_run`, …).
   */
  reason: string
  submission_id?: string
  source: string
}

/**
 * Whether any payment submission line already names this run.
 *
 * Every status counts, Draft included: a Draft is a pre-fill that already
 * exists, and a second one would be two answers to one question.
 */
const runIsAlreadyClaimed = async (
  container: MedusaContainer,
  designId: string | null,
  runId: string
): Promise<boolean> => {
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  // A designless run (a dye job, #2766) is claimed on a run line.
  const items = (await service.listPaymentSubmissionItems(
    designId ? { design_id: [designId] } : { source_type: "run", design_id: null },
    {}
  )) as any[]

  return (items || []).some((item) => {
    const claims = item?.production_run_ids
    return Array.isArray(claims) && claims.includes(runId)
  })
}

export const autoDraftRunPayout = async (
  container: MedusaContainer,
  runId: string,
  /** What caused this attempt — recorded on the draft so it can be traced. */
  source: string = "production_run.completed"
): Promise<AutoDraftOutcome> => {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const productionRunService: any = container.resolve("production_runs")

  let run: any = null
  try {
    run = await productionRunService.retrieveProductionRun(runId)
  } catch {
    return { drafted: false, reason: "run_not_found", source }
  }

  // #1877 — `assessRunPayout` refuses a ROLLUP, but only if it is told the run
  // has children. `child_run_count` is fetched, not stored; without this the
  // guard is dead code that types perfectly.
  run = await hydrateRunKind(container, run)

  const payout = assessRunPayout(run)
  if (!payout.eligible) {
    logger.info(
      `[auto-draft-payment-submission] run ${runId}: skipped (${payout.reason}) via ${source}`
    )
    return { drafted: false, reason: payout.reason, source }
  }

  if (await runIsAlreadyClaimed(container, payout.design_id, runId)) {
    logger.info(
      `[auto-draft-payment-submission] run ${runId}: already claimed, nothing to draft (${source})`
    )
    return { drafted: false, reason: "already_claimed", source }
  }

  /**
   * #2766 — a dye job has no design: its pay is one RUN line (the only shape
   * a designless run can be billed on), at the agreed total.
   */
  if (!payout.design_id) {
    try {
      const { result } = await createPaymentSubmissionWorkflow(container).run({
        input: {
          partner_id: payout.partner_id,
          design_ids: [],
          status: "Draft",
          require_design_status: false,
          notes: `Drafted automatically when job ${runId} completed. Review the amount and submit when you're ready.`,
          run_lines: [
            {
              run_ids: [runId],
              amount: payout.amount,
              quantity: payout.quantity,
              label: String(run?.snapshot?.title || `Job ${runId}`),
            },
          ],
          metadata: {
            auto_drafted: true,
            source,
            production_run_id: runId,
            cost_type: run?.cost_type ?? null,
            ordered_quantity: run?.quantity ?? null,
            partner_cost_estimate: run?.partner_cost_estimate ?? null,
            payable_amount: payout.amount,
          },
        },
      })
      const submissionId = String((result as any)?.submission?.id ?? "")
      logger.info(`[auto-draft-payment-submission] run ${runId}: drafted run-line submission ${submissionId} (${payout.amount}) via ${source}`)
      return { drafted: true, reason: "drafted", submission_id: submissionId, source }
    } catch (e: any) {
      logger.info(`[auto-draft-payment-submission] run ${runId}: no draft created — ${String(e?.message || e)}`)
      return { drafted: false, reason: String(e?.message || e), source }
    }
  }
  try {
    const { result } = await createPaymentSubmissionWorkflow(container).run({
      input: {
        partner_id: payout.partner_id,
        design_ids: [payout.design_id],
        status: "Draft",
        // The completed run IS the proof of finished work — completion moves
        // the design to Technical_Review, which the hand-submission gate would
        // reject.
        require_design_status: false,
        notes:
          source === "production_run.completed"
            ? `Drafted automatically when production run ${runId} completed. Review the amount and submit when you're ready.`
            : `Drafted automatically when production run ${runId} was priced. Review the amount and submit when you're ready.`,
        /**
         * The run this draft pays for, in the column that guards the money.
         * Recording it ONLY in `metadata` is what made every auto-draft reach
         * the double-pay guard as "no run recorded" (#1565).
         */
        production_run_ids: { [payout.design_id]: [runId] },
        /**
         * 🔴 #3095 — no typed rate or quantity: the line is priced FROM THE
         * RUN it names (`production_run_ids` above), by the same helper the
         * payable screen offers from. Passing our own rate × quantity is how a
         * total of ₹10,000 over 9 pieces came out as ₹9,999.99, and how the
         * draft and the screen disagreed in the first place.
         */
        metadata: {
          auto_drafted: true,
          source,
          production_run_id: runId,
          cost_type: run?.cost_type ?? null,
          ordered_quantity: run?.quantity ?? null,
          partner_cost_estimate: run?.partner_cost_estimate ?? null,
          /** The total the two fields below are expected to reproduce. */
          payable_amount: payout.amount,
          /**
           * 🔴 Deliberately NOT `design_cost_overrides`. A total override sets
           * `unit_amount` to null — there is no recorded rate behind a typed
           * total — which would throw away the very breakdown this path is the
           * one place that actually knows (#1554).
           */
          design_unit_amounts: { [payout.design_id]: payout.unit_amount },
          design_quantities: { [payout.design_id]: payout.quantity },
        },
      },
    })

    const submissionId = String((result as any)?.submission?.id ?? "")
    /**
     * #3095 — hold part of it until quality is known. Best-effort: a failure
     * here leaves the full draft standing (the maker is never paid LESS by
     * accident), and says so.
     */
    try {
      const held = await applyRunRetention(container, {
        run,
        runId,
        partnerId: payout.partner_id,
        payNowSubmissionId: submissionId,
        source,
      })
      if (held.applied) {
        logger.info(
          `[auto-draft-payment-submission] run ${runId}: held ${held.held} (${held.bps / 100}%) until ${held.held_until.toISOString().slice(0, 10)} on ${held.held_submission_id}; pay now ${held.pay_now}`
        )
      }
    } catch (e: any) {
      logger.warn(
        `[auto-draft-payment-submission] run ${runId}: retention not applied — ${String(e?.message || e)}; the full draft stands`
      )
    }
    logger.info(
      `[auto-draft-payment-submission] run ${runId}: drafted submission ${submissionId} ` +
        `for design ${payout.design_id} (${payout.quantity} x ${payout.unit_amount ?? "total"} = ${payout.amount}) via ${source}`
    )
    return {
      drafted: true,
      reason: "drafted",
      submission_id: submissionId,
      source,
    }
  } catch (e: any) {
    const refusal = String(e?.message || e)
    logger.info(
      `[auto-draft-payment-submission] run ${runId}: no draft created — ${refusal}`
    )
    /*
     * #2433 — a refusal HERE is a priced, completed, payable run with no
     * payout. The guard is usually right to refuse, but a log line alone is how
     * Bharani's payout went missing (design not linked to the partner). A person
     * is told; nothing is retried or forced.
     */
    await notifyPayoutNotDrafted(
      container,
      {
        runId,
        partnerId: payout.partner_id,
        designId: payout.design_id,
        amount: payout.amount,
        refusal,
        source,
      },
      logger
    )
    return { drafted: false, reason: "refused", source }
  }
}
