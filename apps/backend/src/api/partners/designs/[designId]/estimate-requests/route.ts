/**
 * @route POST /partners/designs/:designId/estimate-requests — #2753 S2c: a
 *   producer asks 1..5 makers to price their design.
 * @route GET  /partners/designs/:designId/estimate-requests — the producer's
 *   requests for this design, each maker's answer side by side.
 * @scope partner (design OWNER; producer plan enforced in the workflow)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../../../../../modules/design_inquiry"
import { estimateState } from "../../../../../modules/design_inquiry/lib/estimate"
import { ORDER_INVENTORY_MODULE } from "../../../../../modules/inventory_orders"
import { billPaidSoFar, billWaivedSoFar, nextBillStep } from "../../../../../modules/inventory_orders/lib/purchase-bill"
import { MAX_REWORK_TRIES, balanceHeldForQualityCheck, estimateJobState, reworkCount } from "../../../../../modules/inventory_orders/lib/purchase-bill-job"
import { createEstimateRequestWorkflow } from "../../../../../workflows/design-inquiries/create-estimate-request"
import { assertPartnerOwnsDesign } from "../../helpers"
import type { PartnerCreateEstimateRequestReq } from "./validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerCreateEstimateRequestReq> & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const body = req.validatedBody

  const { result } = await createEstimateRequestWorkflow(req.scope).run({
    input: {
      producer_partner_id: partner.id,
      design_id: design.id,
      design_name: design.name ?? "your design",
      maker_ids: body.maker_ids,
      facets: body.facets,
      note: body.note ?? null,
      reference_media_ids: body.reference_media_ids ?? null,
      after_inquiry_id: body.after_request_id ?? null,
    },
  })

  const [request] = await listEstimateRequests(req.scope, design.id, partner.id, [result.inquiry.id])
  res.status(201).json({ estimate_request: request, notifications: result.notifications })
}

export const GET = async (
  req: AuthenticatedMedusaRequest & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const estimate_requests = await listEstimateRequests(req.scope, design.id, partner.id)
  res.json({ estimate_requests, count: estimate_requests.length })
}

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))

/**
 * Only the producer's OWN estimate requests for this design — never an admin
 * sourcing round on the same design, and never another producer's.
 */
export async function listEstimateRequests(scope: any, designId: string, producerId: string, ids?: string[]) {
  const service: any = scope.resolve(DESIGN_INQUIRY_MODULE)
  const inquiries: any[] = await service.listDesignInquiries(
    {
      design_id: designId,
      kind: "estimate",
      requested_by_partner_id: producerId,
      ...(ids ? { id: ids } : {}),
    },
    { relations: ["responses"], order: { created_at: "DESC" }, take: 100 }
  )
  const makerIds = Array.from(new Set(inquiries.flatMap((i) => (i.responses ?? []).map((r: any) => r.partner_id))))
  const names = new Map<string, string>()
  if (makerIds.length) {
    const query = scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "partner", fields: ["id", "name"], filters: { id: makerIds } })
    for (const p of data as any[]) names.set(p.id, p.name)
  }
  // S2d — where each accepted estimate's job stands: the maker's run (child)
  // and the producer's own run above it, which is what the producer opens.
  const runIds = inquiries.flatMap((i) => (i.responses ?? []).map((r: any) => r.production_run_id).filter(Boolean))
  const jobs = new Map<string, { maker_run_id: string; maker_run_status: string; producer_run_id: string | null }>()
  if (runIds.length) {
    const query = scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "production_runs",
      fields: ["id", "status", "parent_run_id"],
      filters: { id: runIds },
    })
    for (const run of data as any[]) {
      jobs.set(run.id, { maker_run_id: run.id, maker_run_status: run.status, producer_run_id: run.parent_run_id ?? null })
    }
  }
  // S2e — the bill each accepted estimate is paid through. The maker gets the
  // job only once money is in, so "accepted" with no run means "waiting for
  // your payment".
  const acceptedIds = inquiries.flatMap((i) => (i.responses ?? []).filter((r: any) => r.accepted_at).map((r: any) => r.id))
  const billsByResponse = new Map<string, any>()
  if (acceptedIds.length) {
    const bills: any = scope.resolve(ORDER_INVENTORY_MODULE)
    const rows: any[] = await bills.listPurchaseBillJobs(
      { design_inquiry_response_id: acceptedIds, status: ["awaiting_payment", "sent"] },
      { relations: ["bill", "bill.payments", "bill.adjustments", "checks"] }
    )
    for (const job of rows) {
      const bill = job.bill
      if (!bill) continue
      const payments = (bill.payments ?? []).filter(Boolean)
      const open = payments.find((p: any) => p.status === "pending") ?? null
      const due = nextBillStep(bill, payments, bill.adjustments ?? [])
      billsByResponse.set(job.design_inquiry_response_id, {
        id: bill.id,
        status: bill.status,
        job_status: job.status,
        /** Where the job stands (#2732): `job_status` stays `sent` after the check passes. */
        job_state: estimateJobState(job),
        total: Number(bill.total),
        paid: billPaidSoFar(payments),
        waived: billWaivedSoFar(payments),
        payment_mode: bill.payment_mode,
        deposit_pct: bill.deposit_pct ?? null,
        due_now: due,
        // #2753 QC — the balance waits for the producer's check of the maker's work.
        balance_on_hold: due?.kind === "balance" && balanceHeldForQualityCheck([job]),
        quality_check_task_id:
          job.quality_check_task_id && job.quality_check_task_id !== "claiming" ? job.quality_check_task_id : null,
        quality_checked_at: job.quality_checked_at ?? null,
        job_id: job.id,
        rework_task_id: job.rework_task_id ?? null,
        reworks_used: reworkCount(job.checks ?? []),
        reworks_allowed: MAX_REWORK_TRIES,
        pay_link: open?.payu_link ?? null,
      })
    }
  }
  const now = new Date()
  return inquiries.map((i) => ({
    id: i.id,
    status: i.status,
    facets: i.facets,
    note: i.brief_note ?? null,
    /** #2935 — the estimate request this stage comes after, if any. */
    after_request_id: i.after_inquiry_id ?? null,
    reference_media_ids: i.reference_media_ids ?? [],
    created_at: i.created_at,
    estimates: (i.responses ?? []).map((r: any) => ({
      response_id: r.id,
      maker: { id: r.partner_id, name: names.get(r.partner_id) ?? null },
      state: estimateState(r, now),
      verdict: r.verdict ?? null,
      quantity: r.quantity ?? null,
      unit: r.unit ?? null,
      unit_price: n(r.unit_price),
      setup_fee: n(r.setup_fee),
      total: n(r.indicative_price),
      currency_code: r.currency_code ?? "inr",
      lead_time_days: r.lead_time_days ?? null,
      notes: r.notes ?? null,
      firm_until: r.firm_until ?? null,
      submitted_at: r.submitted_at ?? null,
      /** What the maker's card said; differs from the estimate when they edited it. */
      from_rate_card: r.prefill ?? null,
      accepted_at: r.accepted_at ?? null,
      /** The MAKER's run this estimate became (S2d); its parent is the producer's. */
      production_run_id: r.production_run_id ?? null,
      job: (r.production_run_id && jobs.get(r.production_run_id)) || null,
      /** S2e — what the producer pays for this job, and what is due now. */
      bill: billsByResponse.get(r.id) ?? null,
    })),
  }))
}
