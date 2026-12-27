import { StepResponse, WorkflowResponse, createStep, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { cancelPendingBillPayment } from "../../lib/payments/cancel-open-bill-payment"
import { deactivatePayuLink } from "../../lib/payments/payu-link-admin"
import { alertAdmin } from "../../lib/payments/purchase-bill-payu"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { billHasAnyPayment } from "../../modules/inventory_orders/lib/purchase-bill"

/**
 * #2753 S2e — the producer takes back an accepted estimate they have not paid
 * for yet. Without this an unpaid acceptance would hold the request shut.
 *
 * Only before any money: the job is cancelled with ONE conditional UPDATE
 * (awaiting_payment → cancelled), the same row the PayU settle claims
 * (awaiting_payment → sent), so exactly one of them wins. The bill and its
 * open link are cancelled, the estimate is released (it can be accepted
 * again) and the request reopens.
 */
export type WithdrawEstimateInput = {
  producer_partner_id: string
  design_id: string
  inquiry_id: string
}

const withdrawEstimateAcceptanceStep = createStep(
  "withdraw-estimate-acceptance",
  async (input: WithdrawEstimateInput, { container }) => {
    const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const [inquiry]: any[] = await inquiries.listDesignInquiries(
      {
        id: input.inquiry_id,
        design_id: input.design_id,
        kind: "estimate",
        requested_by_partner_id: input.producer_partner_id,
      },
      { relations: ["responses"], take: 1 }
    )
    if (!inquiry) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate request not found")
    const accepted = (inquiry.responses ?? []).find((r: any) => r.accepted_at)
    if (!accepted) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "No estimate on this request is accepted")

    const [job]: any[] = await bills.listPurchaseBillJobs(
      { design_inquiry_response_id: accepted.id, status: ["awaiting_payment", "sent"] },
      { relations: ["bill", "bill.payments"], take: 1 }
    )
    if (!job || job.status !== "awaiting_payment" || billHasAnyPayment(job.bill?.payments ?? [])) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "This estimate is paid for and the job has gone to the maker; it can no longer be withdrawn"
      )
    }

    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const claimed = await pg.raw(
      `update inventory_purchase_bill_job set status = 'cancelled', updated_at = now()
        where id = ? and status = 'awaiting_payment' and deleted_at is null
        returning id`,
      [job.id]
    )
    if (!(claimed?.rows ?? []).length) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "This estimate is paid for and the job has gone to the maker; it can no longer be withdrawn"
      )
    }

    for (const p of job.bill?.payments ?? []) {
      if (p.status !== "pending") continue
      // Paid meanwhile: the payment stays paid; the alert below asks for the refund.
      if (!(await cancelPendingBillPayment(container, p.id, { cancelled_reason: "estimate withdrawn" }))) continue
      if (p.payu_invoice) await deactivatePayuLink(String(p.payu_invoice)).catch(() => null)
    }
    await bills.updatePurchaseBills({ id: job.bill_id ?? job.bill?.id, status: "cancelled" })
    await inquiries.updateDesignInquiryResponses({ id: accepted.id, accepted_at: null, production_run_id: null })
    await inquiries.updateDesignInquiries({ id: inquiry.id, status: "open" })

    // A payment that landed between the read above and the cancel: money in
    // for a job nobody will do. Say so where a human looks.
    const after: any[] = await bills.listPurchaseBillPayments({ bill_id: job.bill_id ?? job.bill?.id })
    if (billHasAnyPayment(after as any)) {
      await alertAdmin(
        container,
        "Payment on a withdrawn estimate",
        `Bill ${job.bill_id} was withdrawn by the producer but has a paid payment. Refund the producer.`
      )
    }
    return new StepResponse({ response_id: accepted.id, bill_id: job.bill_id ?? job.bill?.id, job_id: job.id })
  }
)

export const withdrawEstimateAcceptanceWorkflow = createWorkflow(
  "withdraw-estimate-acceptance",
  function (input: WithdrawEstimateInput) {
    const out = withdrawEstimateAcceptanceStep(input)
    return new WorkflowResponse(out)
  }
)
