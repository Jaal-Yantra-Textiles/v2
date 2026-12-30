import { StepResponse, WorkflowResponse, createStep, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { resolvePartnerHomeLocationById } from "../../api/partners/lib/partner-home-location"
import { startBillJobs } from "./start-estimate-job"
import { moveFabricToBill, returnFabricFromBill } from "../../lib/design-fabric"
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

const NO_LONGER = "This estimate is paid for and the job has gone to the maker; it can no longer be withdrawn"

type Withdrawal = {
  inquiry_id: string
  inquiry_status: string
  response_id: string
  accepted_at: string | Date
  production_run_id: string | null
  job_id: string
  bill_id: string
  bill_status: string
  producer_partner_id: string
  design_id: string
  maker_partner_id: string
  pending_payments: { id: string; payu_invoice: string | null }[]
}

/** Step 1 — read and refuse (no change, nothing to undo). */
const validateWithdrawalStep = createStep(
  "withdraw-estimate-validate",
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
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NO_LONGER)
    }
    const w: Withdrawal = {
      inquiry_id: inquiry.id,
      inquiry_status: inquiry.status,
      response_id: accepted.id,
      accepted_at: accepted.accepted_at,
      production_run_id: accepted.production_run_id ?? null,
      job_id: job.id,
      bill_id: job.bill_id ?? job.bill?.id,
      bill_status: job.bill?.status,
      producer_partner_id: input.producer_partner_id,
      design_id: input.design_id,
      maker_partner_id: job.maker_partner_id,
      pending_payments: (job.bill?.payments ?? [])
        .filter((p: any) => p.status === "pending")
        .map((p: any) => ({ id: p.id, payu_invoice: p.payu_invoice ?? null })),
    }
    return new StepResponse(w)
  }
)

/** Step 2 — claim: the job is cancelled only while still unpaid. Undo: back to awaiting payment. */
export const claimWithdrawnJobStep = createStep(
  "withdraw-estimate-claim-job",
  async (w: Withdrawal, { container }) => {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const claimed = await pg.raw(
      `update inventory_purchase_bill_job set status = 'cancelled', updated_at = now()
        where id = ? and status = 'awaiting_payment' and deleted_at is null
        returning id`,
      [w.job_id]
    )
    if (!(claimed?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NO_LONGER)
    return new StepResponse(true, w.job_id)
  },
  async (jobId, { container }) => {
    if (!jobId) return
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.raw(
      `update inventory_purchase_bill_job set status = 'awaiting_payment', updated_at = now() where id = ? and status = 'cancelled'`,
      [jobId]
    )
    // Refused because the payment landed meanwhile: its webhook found no job
    // waiting, so send it now. Does nothing on an unpaid bill.
    const [job] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs({ id: jobId }, { take: 1 })
    if (job?.bill_id) await startBillJobs(container, job.bill_id).catch(() => null)
  }
)

/**
 * Step 2b — fabric paid for together with this job goes back to its own bill,
 * payable on its own again. Refused if money landed meanwhile. Undo: onto the
 * shared bill again.
 */
export const returnWithdrawnFabricStep = createStep(
  "withdraw-estimate-return-fabric",
  async (w: Withdrawal, { container }) => {
    const fabric = await returnFabricFromBill(container, w.bill_id)
    return new StepResponse(fabric, { w, fabric })
  },
  async (prev, { container }) => {
    if (!prev?.fabric.length) return
    const maker = prev.w.maker_partner_id
    await moveFabricToBill(container, prev.w.bill_id, {
      producer_partner_id: prev.w.producer_partner_id,
      design_id: prev.w.design_id,
      maker_partner_id: maker,
      maker_location_id: (await resolvePartnerHomeLocationById(container, maker)).location_id,
      fabric: prev.fabric,
    })
  }
)

/** Step 3 — the bill is cancelled. Undo: its status before. */
export const cancelWithdrawnBillStep = createStep(
  "withdraw-estimate-cancel-bill",
  async (w: Withdrawal, { container }) => {
    await (container.resolve(ORDER_INVENTORY_MODULE) as any).updatePurchaseBills({ id: w.bill_id, status: "cancelled" })
    return new StepResponse(true, { id: w.bill_id, status: w.bill_status })
  },
  async (prev, { container }) => {
    if (!prev?.status) return
    await (container.resolve(ORDER_INVENTORY_MODULE) as any).updatePurchaseBills({ id: prev.id, status: prev.status })
  }
)

/** Step 4 — the acceptance is released. Undo: accepted again, at its original time. */
export const releaseWithdrawnAcceptanceStep = createStep(
  "withdraw-estimate-release-acceptance",
  async (w: Withdrawal, { container }) => {
    const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await inquiries.updateDesignInquiryResponses({ id: w.response_id, accepted_at: null, production_run_id: null })
    return new StepResponse(true, { id: w.response_id, accepted_at: w.accepted_at, production_run_id: w.production_run_id })
  },
  async (prev, { container }) => {
    if (!prev) return
    await (container.resolve(DESIGN_INQUIRY_MODULE) as any).updateDesignInquiryResponses(prev)
  }
)

/** Step 5 — the request is open again. Undo: its status before. */
export const reopenWithdrawnInquiryStep = createStep(
  "withdraw-estimate-reopen-inquiry",
  async (w: Withdrawal, { container }) => {
    await (container.resolve(DESIGN_INQUIRY_MODULE) as any).updateDesignInquiries({ id: w.inquiry_id, status: "open" })
    return new StepResponse(true, { id: w.inquiry_id, status: w.inquiry_status })
  },
  async (prev, { container }) => {
    if (!prev?.status) return
    await (container.resolve(DESIGN_INQUIRY_MODULE) as any).updateDesignInquiries({ id: prev.id, status: prev.status })
  }
)

/**
 * Step 6 — after every record change: pending pay links are cancelled (each
 * conditionally — one paid meanwhile stays paid) and the PayU link switched
 * off. An outside system: never undone. Then a payment that landed anyway
 * goes to a human.
 */
const closePayLinksStep = createStep(
  "withdraw-estimate-close-pay-links",
  async (w: Withdrawal, { container }) => {
    // Read again: "Pay" may have opened a new link since the first read.
    const now: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({ bill_id: w.bill_id, status: "pending" })
    const open = new Map([...w.pending_payments, ...now].map((p) => [p.id, p]))
    for (const p of open.values()) {
      if (!(await cancelPendingBillPayment(container, p.id, { cancelled_reason: "estimate withdrawn" }))) continue
      if (p.payu_invoice) await deactivatePayuLink(String(p.payu_invoice)).catch(() => null)
    }
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const after: any[] = await bills.listPurchaseBillPayments({ bill_id: w.bill_id })
    if (billHasAnyPayment(after as any)) {
      await alertAdmin(
        container,
        "Payment on a withdrawn estimate",
        `Bill ${w.bill_id} was withdrawn by the producer but has a paid payment. Refund the producer.`
      )
    }
    return new StepResponse({ response_id: w.response_id, bill_id: w.bill_id, job_id: w.job_id })
  }
)

export const withdrawEstimateAcceptanceWorkflow = createWorkflow(
  "withdraw-estimate-acceptance",
  function (input: WithdrawEstimateInput) {
    const w = validateWithdrawalStep(input)
    claimWithdrawnJobStep(w)
    returnWithdrawnFabricStep(w)
    cancelWithdrawnBillStep(w)
    releaseWithdrawnAcceptanceStep(w)
    reopenWithdrawnInquiryStep(w)
    const out = closePayLinksStep(w)
    return new WorkflowResponse(out)
  }
)
