/**
 * Reading and writing a producer's SAMPLE requests: the maker's price for the
 * full order, where a sample stands across its stages, and taking a request
 * back. Shared by the partner routes, the staff routes and the approval
 * workflow. The rules themselves are pure, in modules/design_inquiry/lib/sample.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import designPartnersLink from "../links/design-partners-link"
import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { fullPriceHolds, fullPriceUntilOnceApproved, whySampleNotDecidable } from "../modules/design_inquiry/lib/sample"
import { DESIGN_MODULE } from "../modules/designs"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { openProducerReports } from "../workflows/payment_submissions/lib/failure-report-hold"
import { ownFabricOnJob } from "../modules/inventory_orders/lib/own-fabric"
import { fabricsOnJob } from "../modules/inventory_orders/lib/fabric-pieces"
import { estimateJobState } from "../modules/inventory_orders/lib/purchase-bill-job"
import { PARTNER_MODULE } from "../modules/partner"
import { emailMakerEstimateCancelled } from "./estimate-emails"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { readSampleReceipt } from "./producer-parcels"

/**
 * What happens to one request takes turns on this: a maker's price, the
 * producer's cancel, the decision on a sample, and a stage added after it.
 * 🔴 Hold ONE of these at a time, and take it before any database row lock.
 */
export const estimateRequestLockKey = (inquiryId: string) => `estimate-request:${inquiryId}`

/** Nothing comes after a request that was taken back, or a sample that was decided on. */
export async function assertStageCanFollow(service: any, earlierId: string) {
  const [earlier] = await service.listDesignInquiries({ id: earlierId }, { take: 1 })
  if (!earlier || earlier.cancelled_at) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The earlier stage was cancelled")
  }
  // Its pieces go to JYT, not to the next maker.
  if (earlier.jyt_inspection) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "JYT inspects the finished pieces, so the inspection goes with the last maker. Take it off the earlier request first"
    )
  }
  const [decided] = await service.listDesignSampleDecisions({ inquiry_id: earlierId }, { take: 1 })
  if (decided) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "You already decided on that sample. Send a new request instead")
  }
}

/** Create a stage while the one before it can be neither cancelled nor decided on. */
export async function createStageAfter<T>(container: any, earlierId: string | null | undefined, create: () => Promise<T>): Promise<T> {
  if (!earlierId) return create()
  return container.resolve(Modules.LOCKING).execute(
    [estimateRequestLockKey(earlierId)],
    async () => {
      await assertStageCanFollow(container.resolve(DESIGN_INQUIRY_MODULE), earlierId)
      return create()
    },
    { timeout: 10 }
  )
}

export type FullOrderPrice = {
  quantity: number
  unit: string
  unit_price: number
  setup_fee: number
  total: number
  currency_code: string
  lead_time_days: number | null
  firm_until: Date | string | null
  /** Still the maker's word today. */
  holds: boolean
}

/** Each answer's price for the full order, by response id. */
export async function readFullOrderPrices(container: any, responseIds: string[]): Promise<Map<string, FullOrderPrice>> {
  const out = new Map<string, FullOrderPrice>()
  if (!responseIds.length) return out
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const rows: any[] = await service.listDesignInquiryPrices({ response_id: responseIds }, { take: null })
  const now = new Date()
  for (const r of rows) {
    out.set(r.response_id, {
      quantity: r.quantity,
      unit: r.unit,
      unit_price: Number(r.unit_price),
      setup_fee: Number(r.setup_fee ?? 0),
      total: Number(r.total),
      currency_code: r.currency_code,
      lead_time_days: r.lead_time_days ?? null,
      firm_until: r.firm_until ?? null,
      holds: fullPriceHolds(r, now),
    })
  }
  return out
}

/** Replace this answer's full-order price; `null` removes it (the maker said no). */
export async function saveFullOrderPrice(
  container: any,
  response: { id: string; full_prefill?: any },
  price: {
    quantity: number
    unit_price: number
    setup_fee: number
    total: number
    lead_time_days: number | null
    firm_until: Date
  } | null,
  currencyCode: string
) {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [row] = await service.listDesignInquiryPrices({ response_id: response.id }, { take: 1 })
  if (!price) {
    if (row) await service.deleteDesignInquiryPrices(row.id)
    return
  }
  const data = { ...price, currency_code: currencyCode, rate_id: response.full_prefill?.rate_id ?? null }
  if (row) await service.updateDesignInquiryPrices({ id: row.id, ...data })
  else await service.createDesignInquiryPrices({ response_id: response.id, ...data })
}

/**
 * What this maker agreed for the full order when the sample was approved. Read
 * from the sample, because the maker's answer on the full order itself is
 * emptied when they say no.
 */
export async function agreedFullOrderPrice(container: any, full: { sample_of_inquiry_id?: string | null }, makerId: string) {
  if (!full.sample_of_inquiry_id) return null
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [[answer], [decision]] = await Promise.all([
    service.listDesignInquiryResponses({ inquiry_id: full.sample_of_inquiry_id, partner_id: makerId, accepted_at: { $ne: null } }, { take: 1 }),
    service.listDesignSampleDecisions({ inquiry_id: full.sample_of_inquiry_id, decision: "approve" }, { order: { round: "DESC" }, take: 1 }),
  ])
  if (!answer || !decision) return null
  const [price] = await service.listDesignInquiryPrices({ response_id: answer.id }, { take: 1 })
  if (!price?.firm_until) return null
  return {
    unit_price: price.unit_price,
    setup_fee: price.setup_fee,
    quantity: price.quantity,
    submitted_at: answer.submitted_at,
    firm_until: fullPriceUntilOnceApproved(price.firm_until, new Date(decision.created_at)),
  }
}

export type SampleStage = {
  inquiry: any
  accepted: any | null
  /** The maker who made it: the job's current one, who is not always the one who priced it. */
  maker_id: string | null
  job_state: string | null
  report_open: boolean
  /** A sample made in several fabrics: each one and how it stands. */
  fabrics: ReturnType<typeof fabricsOnJob>
  /** The maker's own fabric it was made in. */
  own_offer_id: string | null
}

export type SampleChain = {
  /** First stage to last. */
  stages: SampleStage[]
  decision: { id: string; decision: "approve" | "stop"; notes: string | null; created_at: Date | string } | null
  /** Why the producer cannot decide now, or null. */
  blocked: string | null
  /** Why they cannot go on with the full order, though they may stop: the sample is not in their hands. */
  approve_blocked: string | null
  /** Why they cannot stop now, though they may go on: a fabric that failed is still being put right. */
  stop_blocked: string | null
}

const MAX_STAGES = 20

const partlyPassed = (s: Pick<SampleStage, "fabrics">) =>
  !!s.fabrics?.some((f) => f.state === "failed") && s.fabrics.some((f) => f.state === "passed")

/** One sample, all its stages up to this request, and whether it can be decided on. */
export async function readSampleChain(container: any, inquiry: any): Promise<SampleChain> {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)

  const inquiries: any[] = [inquiry]
  while (inquiries[0].after_inquiry_id && inquiries.length < MAX_STAGES) {
    const [before] = await service.listDesignInquiries({ id: inquiries[0].after_inquiry_id }, { take: 1 })
    if (!before || inquiries.some((i) => i.id === before.id)) break
    inquiries.unshift(before)
  }
  const ids = inquiries.map((i) => i.id)
  const [responses, later, decisions] = await Promise.all([
    service.listDesignInquiryResponses({ inquiry_id: ids }, { take: null }),
    service.listDesignInquiries({ after_inquiry_id: inquiry.id, cancelled_at: null }, { take: 1 }),
    service.listDesignSampleDecisions({ inquiry_id: inquiry.id }, { order: { round: "DESC" }, take: 1 }),
  ])

  const accepted = (responses as any[]).filter((r) => r.accepted_at)
  const jobs: any[] = accepted.length
    ? await bills.listPurchaseBillJobs(
        { design_inquiry_response_id: accepted.map((r) => r.id), status: ["awaiting_payment", "sent"] },
        { relations: ["checks"], order: { created_at: "DESC" }, take: null }
      )
    : []

  const reports = await openProducerReports(container, jobs.map((j) => j.production_run_id))
  const jobOf = (r: any) =>
    // Not a replacement for pieces lost on the way: that job remakes, it is not the sample.
    r ? jobs.find((j) => j.design_inquiry_response_id === r.id && !j.replaces_transit_loss_id) : null
  const stages = inquiries.map((i) => {
    const r = accepted.find((x) => x.inquiry_id === i.id) ?? null
    const job = jobOf(r)
    return {
      inquiry: i,
      accepted: r,
      maker_id: job?.maker_partner_id ?? r?.partner_id ?? null,
      job_state: job ? estimateJobState(job) : null,
      report_open: !!job && reports.has(job.production_run_id),
      fabrics: job ? fabricsOnJob(job, job.checks) : null,
      own_offer_id: ownFabricOnJob(job)?.offer_id ?? null,
    }
  })
  const decision = decisions[0]
    ? { id: decisions[0].id, decision: decisions[0].decision, notes: decisions[0].notes ?? null, created_at: decisions[0].created_at }
    : null
  const blocked = whySampleNotDecidable({
    purpose: inquiry.purpose,
    cancelled: !!inquiry.cancelled_at,
    is_last: !later.length,
    decided: decision?.decision ?? null,
    // Several fabrics: the good ones go on while a failed one is made again or credited.
    stages: stages.map((s) => ({ accepted: !!s.accepted, job_state: partlyPassed(s) ? "checked" : s.job_state, report_open: s.report_open })),
  })
  const settling = stages.find((s) => partlyPassed(s) && s.job_state !== "checked")
  const stop_blocked = settling
    ? `The pieces in ${settling.fabrics!.filter((f) => f.state === "failed").map((f) => f.name).join(", ")} are not settled yet. You can stop once they are`
    : null
  let approve_blocked: string | null = null
  if (!blocked) {
    const job = jobOf(stages[stages.length - 1].accepted)
    // JYT looked at it for the producer, and said why: that stands without a count. So does our inspection report.
    const byJyt = (job?.checks ?? []).some((c: any) => c.decided_by_type === "admin" && (c.result === "passed" || c.outcome === "partial_credit"))
    if (!byJyt && !job?.inspected_at) approve_blocked = (await readSampleReceipt(container, job?.production_run_id, inquiry.requested_by_partner_id)).why
  }
  return { stages, decision, blocked, approve_blocked, stop_blocked }
}

/** The producer's own request on this design; anything else reads as missing. */
export async function ownEstimateRequest(
  container: any,
  input: { inquiry_id: string; design_id: string; producer_partner_id: string }
) {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [inquiry] = await service.listDesignInquiries(
    {
      id: input.inquiry_id,
      design_id: input.design_id,
      kind: "estimate",
      requested_by_partner_id: input.producer_partner_id,
    },
    { take: 1 }
  )
  if (!inquiry) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate request not found")
  return inquiry
}

/**
 * Take a request back before any price on it is accepted. The makers asked are
 * told (bell and email), can no longer price it, and lose the look at the
 * design they were given for it. Pressing twice changes nothing.
 */
export async function cancelEstimateRequest(
  container: any,
  input: {
    inquiry_id: string
    design_id: string
    producer_partner_id: string
    design_name: string
    /** A partner admin or a staff user. */
    actor_id: string
    reason?: string | null
  }
): Promise<{ cancelled: boolean; told: number }> {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const asked = await ownEstimateRequest(container, input)
  if (asked.cancelled_at) return { cancelled: false, told: 0 }
  const reason = input.reason?.trim() || null

  const done: boolean = await (container.resolve(Modules.LOCKING) as any).execute(
    [estimateRequestLockKey(asked.id)],
    async () => {
      const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      return pg.transaction(async (trx: any) => {
        // The same row lock as accepting a price: one of the two wins.
        const row = (await trx.raw(`select cancelled_at from design_inquiry where id = ? for update`, [asked.id])).rows[0]
        if (row?.cancelled_at) return false
        const taken = await trx.raw(
          `select id from design_inquiry_response where inquiry_id = ? and accepted_at is not null and deleted_at is null limit 1`,
          [asked.id]
        )
        if (taken.rows.length) {
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            "You already accepted a price on this request. Take that back first if you have not paid"
          )
        }
        const later = await trx.raw(
          `select id from design_inquiry where after_inquiry_id = ? and cancelled_at is null and deleted_at is null limit 1`,
          [asked.id]
        )
        if (later.rows.length) {
          throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Another stage comes after this one. Cancel that one first")
        }
        await trx.raw(
          `update design_inquiry set status = 'closed', closed_at = now(), cancelled_at = now(), cancelled_by = ?, cancel_reason = ?, updated_at = now() where id = ?`,
          [input.actor_id, reason, asked.id]
        )
        return true
      })
    },
    { timeout: 10 }
  )
  if (!done) return { cancelled: false, told: 0 }

  // From here the request is cancelled whatever happens; the rest is best effort.
  const responses: any[] = await service.listDesignInquiryResponses({ inquiry_id: asked.id }, { take: null })
  const makerIds = responses.map((r) => r.partner_id)
  await revokeProspects(container, asked.design_id, makerIds).catch((e: any) =>
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      ?.warn?.(`[estimate-request] ${asked.id} cancelled, but the makers' view of the design was not taken back: ${e?.message ?? e}`)
  )
  let told = 0
  for (const r of responses) {
    if (r.verdict === "cannot_make") continue
    const bell = await createPartnerNotification(container, {
      partner_id: r.partner_id,
      title: "No price needed any more",
      description: `${input.design_name}: the producer took this request back.${reason ? ` They said: ${reason}` : ""}`,
      url: `/inquiries/${asked.id}`,
      resource_type: "design_inquiry",
      resource_id: asked.id,
      trigger_type: "estimate_cancelled",
      idempotency_key: `estimate_cancelled:${r.id}`,
    }).catch(() => null)
    const email = await emailMakerEstimateCancelled(container, r.partner_id, {
      inquiry_id: asked.id,
      response_id: r.id,
      design_name: input.design_name,
      reason,
    })
    if (bell || email.length) told++
  }
  return { cancelled: true, told }
}

/**
 * Makers who only saw the design to price it stop seeing it. One who works on
 * it, or who is still asked something else about it, keeps their link.
 */
async function revokeProspects(container: any, designId: string, partnerIds: string[]) {
  if (!partnerIds.length) return
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const open: any[] = await service.listDesignInquiries(
    { design_id: designId, status: "open" },
    { relations: ["responses"], take: null }
  )
  const stillAsked = new Set(open.flatMap((i) => (i.responses ?? []).map((r: any) => r.partner_id)))
  // An accepted price waiting for payment is on a closed request, and its maker must still see the design.
  const theirs: any[] = await service.listDesignInquiryResponses({ partner_id: partnerIds }, { relations: ["inquiry"], take: null })
  for (const r of theirs) if (r.accepted_at && r.inquiry?.design_id === designId) stillAsked.add(r.partner_id)

  const { data: links } = await query.graph({
    entity: designPartnersLink.entryPoint,
    filters: { design_id: designId, partner_id: partnerIds },
    fields: ["partner_id", "role"],
  })
  const drop = (links ?? []).filter((l: any) => l?.role === "prospect" && !stillAsked.has(l.partner_id))
  if (!drop.length) return
  await container.resolve(ContainerRegistrationKeys.LINK).dismiss(
    drop.map((l: any) => ({
      [DESIGN_MODULE]: { design_id: designId },
      [PARTNER_MODULE]: { partner_id: l.partner_id },
    }))
  )
}
