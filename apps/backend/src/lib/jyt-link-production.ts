/**
 * #3062 slice 4 — production over the link (JYT side).
 *
 * A dedicated instance does the producer's whole flow on JYT, as itself:
 * design → estimate request to makers → accept → pay → the maker makes it →
 * quality check → where the pieces go → receive. The making and the maker's
 * pay stay on JYT.
 *
 * Nothing here is a second copy of the producer flow. Each write calls the
 * same workflow or function the partner routes call, with the producer set to
 * the partner of the registry entry that signed the request (`LinkCaller`),
 * never to a value from the body.
 *
 * Writes that are not safe to repeat carry the instance's own `reference_id`.
 * The first call is kept as a `link_production_job` row; a repeat with the
 * same reference returns that answer and changes nothing.
 *
 * Money (`payLinkBill`):
 *  - a store that pays: the bill's PayU link, made by JYT with JYT's keys.
 *    PayU's answer settles the bill on JYT (udf1-bound, #3108), which hands
 *    the job to the maker. Nothing about the money moves to the instance;
 *  - a house store (`link_account.house`, JYT's own store): no PayU and no
 *    waiting. The whole bill is waived on JYT ("charged to the house ledger")
 *    and the same amount is written once as a `charge` on the store's
 *    `link_deposit_entry` ledger. The maker's job starts at once; the maker is
 *    paid by JYT's normal payout when the run completes, exactly as for any
 *    other job. The ledger shows what the house store owes JYT inside the
 *    house.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { readPurchaseBill } from "../api/partners/purchase-bills/lib/read-bill"
import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { listRunTransfersWithCarrier } from "../modules/fullfilled_orders/lib/transfer-carrier"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { billPaidSoFar, billRemainingOwed } from "../modules/inventory_orders/lib/purchase-bill"
import { JYT_LINK_MODULE } from "../modules/jyt_link"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { acceptEstimateWorkflow } from "../workflows/design-inquiries/accept-estimate"
import { createEstimateRequestWorkflow } from "../workflows/design-inquiries/create-estimate-request"
import { decideEstimateJobCheck } from "../workflows/design-inquiries/estimate-job-quality-check"
import { withdrawEstimateAcceptanceWorkflow } from "../workflows/design-inquiries/withdraw-estimate-acceptance"
import { createDesignWorkflow } from "../workflows/designs/create-design"
import { linkDesignPartnerWorkflow } from "../workflows/designs/partner/link-design-to-partner"
import { payPurchaseBillWorkflow } from "../workflows/inventory_orders/purchase-bill"
import { producerReceiveGoodsWorkflow } from "../workflows/production-runs/producer-receive-goods"
import { cancelProductionRunCascade } from "../workflows/production-runs/lib/cancel-production-run-cascade"
import { planSendToWrite, runSendToTarget } from "../workflows/production-runs/lib/run-send-to"
import { creditCancelledEstimateRun } from "./estimate-run-cancel-credit"
import {
  houseChargeRef,
  houseLedgerNet,
  HOUSE_WAIVER_BY,
  HOUSE_WAIVER_REASON,
  houseWaived,
  reconcileHouseBill,
  reconcileHouseBillsOf,
} from "./house-ledger"
import { linkBodyHash, type LinkCaller } from "./jyt-link"
import { searchMakers } from "./maker-search"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "./partner-plan-features"
import { waiveNextBillStep } from "./payments/waive-bill-step"
import { listEstimateRequests } from "./producer-estimate-requests"
import { partnerOwnLocationIds, retrieveRunForProducer } from "./producer-run-access"
import {
  createPartnerTemplate,
  deletePartnerTemplate,
  listPartnerTemplates,
  type PartnerTemplateInput,
  updatePartnerTemplate,
  viewTemplate,
} from "./partner-task-templates"

export type LinkProductionKind = "design" | "estimate_request" | "quality_check" | "task_template"

export { HOUSE_WAIVER_BY, HOUSE_WAIVER_REASON, houseChargeRef } from "./house-ledger"

const notFound = (what: string) => new MedusaError(MedusaError.Types.NOT_FOUND, `${what} not found`)
const num = (v: unknown) => {
  const n = Number((v as any)?.numeric ?? v)
  return Number.isFinite(n) ? n : 0
}
const round2 = (n: number) => Math.round(n * 100) / 100

// ─── Idempotency ────────────────────────────────────────────────────────────

export const REFERENCE_REUSED = "This reference_id was already used for a different request"

/**
 * 409 with OUR message. (Medusa's error handler answers MedusaError CONFLICT
 * with a generic "retry with the Idempotency-Key" text, which would hide why.)
 */
export class LinkConflictError extends Error {
  readonly status = 409
  constructor(message: string) {
    super(message)
    this.name = "LinkConflictError"
  }
}

/** Route helper: answer `run()`'s result, or a link conflict as 409 with its message. */
export async function answerLink(res: any, run: () => Promise<any>, okStatus: (out: any) => number = () => 200) {
  try {
    const out = await run()
    res.status(okStatus(out)).json(out)
  } catch (e: any) {
    if (e instanceof LinkConflictError) {
      res.status(409).json({ type: "conflict", message: e.message })
      return
    }
    throw e
  }
}

/**
 * Run `work` once per (caller, kind, reference). A repeat of the SAME request
 * (same fingerprint of what was asked) returns the first answer with
 * `replayed: true`. The same reference with a different request is refused
 * (409): answering it with the first result would tell the instance it got
 * what it asked for when it did not (a "failed" check answered "passed").
 * Concurrent repeats wait on one lock; the unique index is the backstop.
 */
export async function oncePerReference<T extends Record<string, any>>(
  container: any,
  caller: LinkCaller,
  kind: LinkProductionKind,
  referenceId: string,
  request: unknown,
  work: () => Promise<{ result: T; design_id?: string | null; inquiry_id?: string | null }>
): Promise<{ result: T; replayed: boolean; row: any }> {
  const requestHash = linkBodyHash(request)
  const ref = String(referenceId ?? "").trim()
  if (!ref) throw new MedusaError(MedusaError.Types.INVALID_DATA, "reference_id is required")
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const locking: any = container.resolve(Modules.LOCKING)
  return locking.execute(
    `link-production:${caller.partner_id}:${kind}:${ref}`,
    async () => {
      const [existing] = await svc.listLinkProductionJobs(
        { partner_id: caller.partner_id, kind, reference_id: ref },
        { take: 1 }
      )
      if (existing) {
        // Rows written before the fingerprint existed carry none: they replay as before.
        if (existing.request_hash && existing.request_hash !== requestHash) {
          throw new LinkConflictError(REFERENCE_REUSED)
        }
        return { result: existing.result as T, replayed: true, row: existing }
      }
      const done = await work()
      const row = await svc.createLinkProductionJobs({
        partner_id: caller.partner_id,
        kind,
        reference_id: ref,
        design_id: done.design_id ?? null,
        inquiry_id: done.inquiry_id ?? null,
        request_hash: requestHash,
        result: done.result,
      })
      return { result: done.result, replayed: false, row }
    },
    { timeout: 60 }
  )
}

// ─── Reads that scope to the caller ─────────────────────────────────────────

/** The design, when the caller owns it. Anything else reads as missing (404). */
export async function linkOwnedDesign(container: any, caller: LinkCaller, designId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "design",
    filters: { id: designId },
    fields: ["id", "name", "status", "owner_partner_id"],
  })
  const design = (data ?? [])[0]
  if (!design || design.owner_partner_id !== caller.partner_id) throw notFound("Design")
  return design as { id: string; name: string; status: string; owner_partner_id: string }
}

/** The caller's own estimate request (any other reads as missing). */
export async function linkOwnedRequest(container: any, caller: LinkCaller, inquiryId: string) {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [inquiry] = await service.listDesignInquiries(
    { id: inquiryId, kind: "estimate", requested_by_partner_id: caller.partner_id },
    { take: 1 }
  )
  if (!inquiry) throw notFound("Estimate request")
  return inquiry as { id: string; design_id: string }
}

async function requestView(container: any, caller: LinkCaller, designId: string, inquiryId: string) {
  const [view] = await listEstimateRequests(container, designId, caller.partner_id, [inquiryId])
  return view ?? null
}

// ─── Makers ─────────────────────────────────────────────────────────────────

export async function linkFindMakers(container: any, caller: LinkCaller, q: Record<string, any>) {
  const producer = await partnerHasPlanFeature(container, caller.partner_id, PLAN_FEATURE_PRODUCER)
  if (!producer) return { producer, makers: [] }
  return { producer, makers: await searchMakers(container, caller.partner_id, q as any) }
}

// ─── Designs ────────────────────────────────────────────────────────────────

export type LinkCreateDesignInput = { reference_id: string } & Record<string, any>

/** Same as `POST /partners/designs`: the owner is the caller, taken from the token. */
export async function linkCreateDesign(container: any, caller: LinkCaller, input: LinkCreateDesignInput) {
  const { reference_id, owner_partner_id: _ignored, ...body } = input as any
  const out = await oncePerReference(container, caller, "design", reference_id, input, async () => {
    const { result } = await createDesignWorkflow(container).run({
      input: {
        ...body,
        description: body.description ?? "",
        origin_source: "manual",
        owner_partner_id: caller.partner_id,
      } as any,
    })
    await linkDesignPartnerWorkflow(container).run({
      input: { design_id: result.id, partners: [{ partner_id: caller.partner_id }] },
    })
    return { design_id: result.id, result: { design_id: result.id as string } }
  })
  const design = await linkOwnedDesign(container, caller, out.result.design_id)
  return { design, replayed: out.replayed }
}

// ─── Estimate requests ──────────────────────────────────────────────────────

export type LinkEstimateRequestInput = {
  reference_id: string
  design_id: string
  maker_ids: string[]
  facets: Record<string, any>
  note?: string | null
  reference_media_ids?: string[] | null
  after_request_id?: string | null
}

/** Same as `POST /partners/designs/:id/estimate-requests`, once per reference. */
export async function linkSendEstimateRequest(container: any, caller: LinkCaller, input: LinkEstimateRequestInput) {
  const design = await linkOwnedDesign(container, caller, input.design_id)
  if (input.after_request_id) await linkOwnedRequest(container, caller, input.after_request_id)
  const out = await oncePerReference(container, caller, "estimate_request", input.reference_id, input, async () => {
    const { result } = await createEstimateRequestWorkflow(container).run({
      input: {
        producer_partner_id: caller.partner_id,
        design_id: design.id,
        design_name: design.name ?? "your design",
        maker_ids: input.maker_ids,
        facets: input.facets as any,
        note: input.note ?? null,
        reference_media_ids: input.reference_media_ids ?? null,
        after_inquiry_id: input.after_request_id ?? null,
      },
    })
    const inquiryId = result.inquiry.id as string
    return { design_id: design.id, inquiry_id: inquiryId, result: { design_id: design.id, request_id: inquiryId } }
  })
  return {
    estimate_request: await requestView(container, caller, out.result.design_id, out.result.request_id),
    replayed: out.replayed,
  }
}

export async function linkListEstimateRequests(container: any, caller: LinkCaller, designId: string) {
  const design = await linkOwnedDesign(container, caller, designId)
  const estimate_requests = await listEstimateRequests(container, design.id, caller.partner_id)
  return { estimate_requests, count: estimate_requests.length }
}

/**
 * Take one maker's estimate. Safe to repeat: when this response is already
 * accepted and its bill is open, that bill is returned and nothing is written.
 */
export async function linkAcceptEstimate(
  container: any,
  caller: LinkCaller,
  inquiryId: string,
  input: { response_id: string; payment_mode?: "deposit" | "full"; deposit_pct?: number; task_template_ids?: string[] }
) {
  const inquiry = await linkOwnedRequest(container, caller, inquiryId)
  const locking: any = container.resolve(Modules.LOCKING)
  return locking.execute(
    `link-production-accept:${caller.partner_id}:${inquiry.id}`,
    async () => {
      const before = await requestView(container, caller, inquiry.design_id, inquiry.id)
      const already = (before?.estimates ?? []).find((e: any) => e.response_id === input.response_id && e.accepted_at && e.bill)
      if (already) {
        // A repeat must ask for the same payment terms it got; other terms are another request.
        const sameMode = !input.payment_mode || input.payment_mode === already.bill.payment_mode
        const samePct =
          input.deposit_pct === undefined ||
          already.bill.payment_mode !== "deposit" ||
          Number(input.deposit_pct) === Number(already.bill.deposit_pct)
        if (!sameMode || !samePct) {
          throw new LinkConflictError("This estimate is already accepted on other payment terms. Withdraw it first to change them.")
        }
        const bill = await readPurchaseBill(container, caller.partner_id, already.bill.id)
        return { accepted: true, job_id: already.bill.job_id, bill, replayed: true }
      }
      const { result } = await acceptEstimateWorkflow(container).run({
        input: {
          producer_partner_id: caller.partner_id,
          design_id: inquiry.design_id,
          inquiry_id: inquiry.id,
          response_id: input.response_id,
          payment_mode: input.payment_mode,
          deposit_pct: input.deposit_pct,
          task_template_ids: input.task_template_ids ?? null,
        },
      })
      const bill = await readPurchaseBill(container, caller.partner_id, result.bill_id)
      return { accepted: result.accepted, job_id: result.job_id, bill, replayed: false }
    },
    { timeout: 60 }
  )
}

export const HOUSE_WITHDRAW_REASON = "Withdrawn by the producer before work started"

/**
 * Take back an accepted estimate.
 *  - Nothing paid: the shared workflow (bill and link cancelled, request reopened).
 *  - A house store whose bill was charged to its ledger (#3125 hardening): allowed
 *    while the maker has not started. The maker's run is cancelled, the job
 *    credited, the bill cancelled, the request reopened, and the ledger gets
 *    the charge back. Once the maker has started, refused like a paid bill.
 */
export async function linkWithdrawAcceptance(container: any, caller: LinkCaller, inquiryId: string) {
  const inquiry = await linkOwnedRequest(container, caller, inquiryId)
  const view = await requestView(container, caller, inquiry.design_id, inquiry.id)
  const accepted = (view?.estimates ?? []).find((e: any) => e.accepted_at && e.bill)
  if (accepted?.bill?.id) {
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const bill: any = await bills.retrievePurchaseBill(accepted.bill.id, { relations: ["payments"] })
    const live = (bill.payments ?? []).filter((p: any) => !p.deleted_at)
    if (houseWaived(live) > 0 && billPaidSoFar(live) === 0) {
      return { withdrawn: await withdrawHouseAcceptance(container, caller, inquiry, accepted) }
    }
  }
  const { result } = await withdrawEstimateAcceptanceWorkflow(container).run({
    input: { producer_partner_id: caller.partner_id, design_id: inquiry.design_id, inquiry_id: inquiry.id },
  })
  return { withdrawn: result }
}

async function withdrawHouseAcceptance(container: any, caller: LinkCaller, inquiry: { id: string; design_id: string }, accepted: any) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const makerRunId: string | null = accepted.production_run_id ?? null
  const run: any = makerRunId ? await runs.retrieveProductionRun(makerRunId).catch(() => null) : null
  if (run && (run.started_at || run.status === "completed" || Number(run.produced_quantity) > 0)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The maker has started on this job, so it can no longer be withdrawn. Ask JYT to cancel it: what was made is still paid."
    )
  }
  const link: any = container.resolve(JYT_LINK_MODULE)
  const ledgerNet = async () =>
    houseLedgerNet(await link.listLinkDepositEntries({ partner_id: caller.partner_id, source_ref: houseChargeRef(accepted.bill.id) }, { take: 500 }))
  const netBefore = await ledgerNet()
  if (run && run.status !== "cancelled") {
    await cancelProductionRunCascade(container, run.parent_run_id || run.id, HOUSE_WITHDRAW_REASON)
  }
  if (run) await creditCancelledEstimateRun(container, run.id, HOUSE_WITHDRAW_REASON)
  const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
  await inquiries.updateDesignInquiryResponses({ id: accepted.response_id, accepted_at: null, production_run_id: null })
  await inquiries.updateDesignInquiries({ id: inquiry.id, status: "open" })
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  await bills.updatePurchaseBills({ id: accepted.bill.id, status: "cancelled" })
  await reconcileHouseBill(container, accepted.bill.id)
  return {
    inquiry_id: inquiry.id,
    bill_id: accepted.bill.id as string,
    maker_run_id: makerRunId,
    // Read back, not from `credits`: the cancel subscriber may have written the credit first.
    credited: round2(
      (await bills.listPurchaseBillAdjustments({ bill_id: accepted.bill.id, reason: "run_cancelled" }))
        .filter((x: any) => !x.deleted_at && x.status !== "cancelled")
        .reduce((s: number, x: any) => s + Number(x.amount), 0)
    ),
    house_credited_back: round2(netBefore - (await ledgerNet())),
  }
}

// ─── Paying ─────────────────────────────────────────────────────────────────

export async function isHouseStore(container: any, partnerId: string): Promise<boolean> {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const [account] = await svc.listLinkAccounts({ partner_id: partnerId }, { take: 1 })
  return account?.house === true
}

async function ownedBill(container: any, caller: LinkCaller, billId: string) {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const bill = await svc
    .retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] })
    .catch(() => null)
  if (!bill || bill.buyer_partner_id !== caller.partner_id) throw notFound("Bill")
  return bill
}

/**
 * House store: waive what is owed, then bring the house ledger in line with
 * the bill (`reconcileHouseBill`). Safe to repeat and to resume: a waiver whose
 * charge was not written (a crash between the two) is charged on the next call.
 */
export async function chargeBillToHouse(container: any, caller: LinkCaller, billId: string) {
  const locking: any = container.resolve(Modules.LOCKING)
  const waived: boolean = await locking.execute(
    `link-production-house:${billId}`,
    async () => {
      const bill = await ownedBill(container, caller, billId)
      const live = (bill.payments ?? []).filter((p: any) => !p.deleted_at)
      if (bill.status === "cancelled" || billRemainingOwed(bill, live, bill.adjustments ?? []) <= 0) return false
      await waiveNextBillStep(container, { bill_id: bill.id, reason: HOUSE_WAIVER_REASON, by: HOUSE_WAIVER_BY, whole: true })
      return true
    },
    { timeout: 60 }
  )
  const r = await reconcileHouseBill(container, billId)
  return {
    waived,
    charged_now: r && r.delta > 0 ? r.delta : 0,
    charged_total: r?.target ?? 0,
    ledger_entry_id: r?.entry_id ?? null,
  }
}

/**
 * Pay what is due on a bill. A house store is charged to its ledger; any other
 * store gets the bill's PayU link (the same link is returned while it is open).
 */
export async function payLinkBill(container: any, caller: LinkCaller, billId: string) {
  await ownedBill(container, caller, billId)
  if (await isHouseStore(container, caller.partner_id)) {
    const house = await chargeBillToHouse(container, caller, billId)
    return { paid_by: "house_ledger" as const, house, bill: await readPurchaseBill(container, caller.partner_id, billId) }
  }
  await payPurchaseBillWorkflow(container).run({ input: { bill_id: billId, buyer_partner_id: caller.partner_id } })
  const bill: any = await readPurchaseBill(container, caller.partner_id, billId)
  const open = (bill?.payments ?? []).find((p: any) => p.status === "pending")
  return { paid_by: "payu" as const, pay_link: open?.payu_link ?? null, bill }
}

// ─── Quality check ──────────────────────────────────────────────────────────

export async function linkQualityCheck(
  container: any,
  caller: LinkCaller,
  jobId: string,
  input: { reference_id: string; result: "passed" | "failed"; notes?: string | null; photos?: string[] | null }
) {
  const out = await oncePerReference(container, caller, "quality_check", input.reference_id, { job_id: jobId, ...input }, async () => {
    const check = await decideEstimateJobCheck(container, {
      job_id: jobId,
      result: input.result,
      notes: input.notes ?? null,
      photos: input.photos ?? null,
      decided_by: caller.partner_id,
      decided_by_type: "partner",
      buyer_partner_id: caller.partner_id,
    } as any)
    return { result: { job_id: jobId, check } }
  })
  if (out.result.job_id !== jobId) {
    throw new LinkConflictError(REFERENCE_REUSED)
  }
  return { check: out.result.check, replayed: out.replayed }
}

// ─── Where the pieces go, and receiving them ────────────────────────────────

const sendToView = (run: any, locations: string[]) => ({
  production_run_id: run.id as string,
  send_to_kind: (run.send_to_kind ?? null) as string | null,
  send_to_location_id: (run.send_to_location_id ?? null) as string | null,
  your_location_ids: locations,
})

export async function linkGetSendTo(container: any, caller: LinkCaller, runId: string) {
  const run = await retrieveRunForProducer(container, runId, caller.partner_id)
  return sendToView(run, await partnerOwnLocationIds(container, caller.partner_id))
}

/** Same rules as `POST /partners/production-runs/:id/send-to`: only to one of the caller's own warehouses. */
export async function linkSetSendTo(container: any, caller: LinkCaller, runId: string, locationId: string | null) {
  const run = await retrieveRunForProducer(container, runId, caller.partner_id)
  if (run.status === "cancelled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This job is cancelled.")
  if (run.send_to_kind === "customer") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "JYT set these pieces to go to a customer. Ask JYT to change it.")
  }
  const mine = await partnerOwnLocationIds(container, caller.partner_id)
  if (locationId && !mine.includes(locationId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose one of your own warehouses.")
  }
  const columns = planSendToWrite(locationId ? { kind: "location", location_id: locationId } : { kind: null }, run)
  const changed = JSON.stringify(runSendToTarget(run)) !== JSON.stringify(runSendToTarget(columns))
  if (changed) {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    await runs.updateProductionRuns({ id: run.id, ...columns })
  }
  return { ...sendToView({ ...run, ...columns }, mine), changed }
}

export async function linkRunTransfers(container: any, caller: LinkCaller, runId: string) {
  const run = await retrieveRunForProducer(container, runId, caller.partner_id)
  const transfers = await listRunTransfersWithCarrier(container.resolve(FULLFILLED_ORDERS_MODULE), run.id)
  return transfers.map(transferView)
}

const transferView = (t: any) => ({
  id: t.id as string,
  status: (t.status ?? null) as string | null,
  quantity: t.quantity == null ? null : num(t.quantity),
  received_quantity: t.received_quantity == null ? null : num(t.received_quantity),
  to_location_id: (t.to_location_id ?? null) as string | null,
  from_location_id: (t.from_location_id ?? null) as string | null,
  carrier_state: (t.carrier?.state ?? null) as string | null,
  tracking_number: (t.carrier?.tracking_number ?? t.carrier?.awb ?? null) as string | null,
  created_at: t.created_at ?? null,
})

/** The receive is itself idempotent (a second call returns the first receipt). */
export async function linkReceiveTransfer(
  container: any,
  caller: LinkCaller,
  runId: string,
  transferId: string,
  input: { received_quantity?: number; notes?: string | null }
) {
  const { result } = await producerReceiveGoodsWorkflow(container).run({
    input: {
      run_id: runId,
      transfer_id: transferId,
      producer_partner_id: caller.partner_id,
      received_quantity: input.received_quantity,
      notes: input.notes ?? null,
    },
  })
  // A repeat answers with the first receipt; a repeat that counts a different number is another request.
  if (
    result.already_received &&
    input.received_quantity !== undefined &&
    result.received_quantity != null &&
    Number(input.received_quantity) !== Number(result.received_quantity)
  ) {
    throw new LinkConflictError(`These pieces were already counted in as ${Number(result.received_quantity)}. Ask JYT to correct the count.`)
  }
  return {
    receipt: {
      transfer_id: result.transfer_id,
      run_id: result.run_id,
      already_received: result.already_received,
      received_quantity: result.received_quantity,
      moved: result.moved,
    },
  }
}

// ─── Status, for the instance's sync ────────────────────────────────────────

export type ProductionJobState =
  | "asking_makers"
  | "estimates_in"
  | "awaiting_payment"
  | "with_maker"
  | "awaiting_check"
  | "rework"
  | "checked"
  | "shipped"
  | "received"
  | "cancelled"

/**
 * PURE — one word for where an estimate request stands, from the instance's
 * point of view. The accepted estimate decides; before one is accepted it is
 * about the makers' answers.
 */
export function productionJobState(
  request: { status?: string | null; estimates?: any[] | null } | null,
  transfers: Array<{ status?: string | null }> = []
): ProductionJobState {
  const estimates = request?.estimates ?? []
  const accepted = estimates.find((e: any) => e.accepted_at)
  if (!accepted) {
    if (request?.status === "cancelled" || request?.status === "closed") return "cancelled"
    return estimates.some((e: any) => e.submitted_at) ? "estimates_in" : "asking_makers"
  }
  const billState: string | null = accepted.bill?.job_state ?? null
  if (!accepted.bill || billState === "cancelled") return accepted.bill ? "cancelled" : "awaiting_payment"
  if (billState === "awaiting_payment") return "awaiting_payment"
  if (billState === "checked") {
    const live = transfers.filter((t) => t.status !== "cancelled")
    if (live.length && live.every((t) => t.status === "delivered")) return "received"
    if (live.length) return "shipped"
    return "checked"
  }
  if (billState === "rework") return "rework"
  if (billState === "awaiting_check") return "awaiting_check"
  return "with_maker"
}

/**
 * Every estimate request the instance sent over the link, newest first, with
 * its job, bill, the maker's run and the pieces' transfers. The instance's
 * sync compares this with what it last saw.
 */
export async function linkProductionStatus(container: any, caller: LinkCaller, opts: { limit?: number } = {}) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  // A house store's ledger follows its bills: credits booked by any path since
  // the last read (a quality-check money back, a cancelled run) go back now.
  if (await isHouseStore(container, caller.partner_id)) {
    await reconcileHouseBillsOf(container, caller.partner_id).catch(() => [])
  }
  const rows: any[] = await svc.listLinkProductionJobs(
    { partner_id: caller.partner_id, kind: "estimate_request" },
    { take: Math.min(Math.max(opts.limit ?? 100, 1), 200), order: { created_at: "DESC" } }
  )
  const byDesign = new Map<string, any[]>()
  for (const r of rows) {
    if (!r.design_id || !r.inquiry_id) continue
    byDesign.set(r.design_id, [...(byDesign.get(r.design_id) ?? []), r])
  }
  const views = new Map<string, any>()
  for (const [designId, list] of byDesign) {
    for (const v of await listEstimateRequests(container, designId, caller.partner_id, list.map((r) => r.inquiry_id))) {
      views.set(v.id, v)
    }
  }
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const fulfilled: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const jobs: any[] = []
  for (const r of rows) {
    const request = views.get(r.inquiry_id) ?? null
    const accepted = (request?.estimates ?? []).find((e: any) => e.accepted_at) ?? null
    const makerRunId: string | null = accepted?.production_run_id ?? null
    let run: any = null
    let transfers: any[] = []
    if (makerRunId) {
      run = await runs.retrieveProductionRun(makerRunId).catch(() => null)
      transfers = (await listRunTransfersWithCarrier(fulfilled, makerRunId).catch(() => [])).map(transferView)
    }
    jobs.push({
      reference_id: r.reference_id,
      design_id: r.design_id,
      request_id: r.inquiry_id,
      state: productionJobState(request, transfers),
      job_id: accepted?.bill?.job_id ?? null,
      bill_id: accepted?.bill?.id ?? null,
      maker: accepted?.maker ?? null,
      maker_run: run
        ? {
            id: run.id,
            status: run.status,
            send_to_kind: run.send_to_kind ?? null,
            send_to_location_id: run.send_to_location_id ?? null,
          }
        : null,
      transfers,
      request,
    })
  }
  return { jobs, count: jobs.length, as_of: new Date().toISOString() }
}

// ─── Task templates (founder 2026-12-28) ────────────────────────────────────
// A dedicated store's own production steps, kept on JYT (where its makers'
// runs live). Same rules as the partner routes: JYT's plus its own, never
// another partner's; only its own can change.

export async function linkListTaskTemplates(container: any, caller: LinkCaller) {
  const task_templates = await listPartnerTemplates(container, caller.partner_id)
  return { task_templates, count: task_templates.length }
}

/** Create once per reference: a repeat replays, the same reference with another body is 409. */
export async function linkCreateTaskTemplate(
  container: any,
  caller: LinkCaller,
  input: { reference_id: string } & PartnerTemplateInput
) {
  const { reference_id, ...body } = input as any
  const out = await oncePerReference(container, caller, "task_template", reference_id, input, async () => {
    const row = await createPartnerTemplate(container, caller.partner_id, body)
    return { result: { task_template: viewTemplate(row, caller.partner_id) } }
  })
  return { ...out.result, replayed: out.replayed }
}

export async function linkUpdateTaskTemplate(container: any, caller: LinkCaller, id: string, input: PartnerTemplateInput) {
  const row = await updatePartnerTemplate(container, caller.partner_id, id, input)
  return { task_template: viewTemplate(row, caller.partner_id) }
}

export async function linkDeleteTaskTemplate(container: any, caller: LinkCaller, id: string) {
  return deletePartnerTemplate(container, caller.partner_id, id)
}
