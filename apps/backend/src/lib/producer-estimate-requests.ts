/**
 * A producer's own estimate requests for one design, with each estimate's job
 * and bill. Moved out of the partner route (#3062 slice 4) so the partner
 * routes and the JYT link (`/link/production/*`) read the same thing; route
 * files are never imported.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { readItemPhotos } from "./jyt-materials"
import { readMakerFabricChoices } from "./maker-fabric-offer"
import { readRequestFabric } from "./request-fabric"
import { readSampleHolds } from "./sample-first"
import { readSamplePrices, type SamplePrice } from "./sample-price"
import { type RunDelivery, readRunDeliveries } from "./producer-parcels"
import { readFullOrderPrices, readSampleChain } from "./sample-stage"
import { estimateState } from "../modules/design_inquiry/lib/estimate"
import { type FabricMode, oneOfEach, picksOne } from "../modules/design_inquiry/lib/fabric-options"
import { daysIfApproved } from "../modules/design_inquiry/lib/sample"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { viewInspection } from "../modules/inventory_orders/lib/inspection-fee"
import { ownFabricView } from "../modules/inventory_orders/lib/own-fabric"
import { samplePriceOnJob } from "../modules/inventory_orders/lib/sample-price"
import { billEffectiveTotal, billPaidSoFar, billWaivedSoFar, nextBillStep } from "../modules/inventory_orders/lib/purchase-bill"
import { MAX_REWORK_TRIES, balanceHeldForQualityCheck, estimateJobState, reworkCount } from "../modules/inventory_orders/lib/purchase-bill-job"

/** The full order's price, with the days an approval today still gives it: said only while this maker's sample is undecided. */
function fullOrderOf(price: any, inquiry: any, response: any, decided: boolean) {
  if (!price) return null
  const open = !decided && !inquiry.cancelled_at && !(inquiry.responses ?? []).some((r: any) => r.accepted_at && r.id !== response.id)
  return { ...price, days_if_approved: open ? daysIfApproved(price.firm_until, new Date()) : null }
}

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))

/**
 * Only the producer's OWN estimate requests for this design — never an admin
 * sourcing round on the same design, and never another producer's.
 */
export async function listEstimateRequests(scope: any, designId: string, producerId: string, ids?: string[]) {
  const service: any = scope.resolve(DESIGN_INQUIRY_MODULE)
  const found: any[] = await service.listDesignInquiries(
    {
      design_id: designId,
      kind: "estimate",
      requested_by_partner_id: producerId,
      ...(ids ? { id: ids } : {}),
    },
    { relations: ["responses"], order: { created_at: "DESC" }, take: 100 }
  )
  // Not sent yet: nobody was asked, and it goes or is sent within the hour (lib/sample-first.ts).
  const inquiries = found.filter((i) => !i.waits_to_send_at)
  const [holds, samplePrices, fabric] = await Promise.all([
    readSampleHolds(scope, inquiries.filter((i) => i.purpose !== "sample").flatMap((i) => (i.responses ?? []).map((r: any) => r.id))),
    // An accepted price is on its bill, as it was agreed. Another fabric can be picked until it is paid: those stay here.
    readSamplePrices(scope, {
      producer_partner_id: producerId,
      design_id: designId,
      inquiries: inquiries
        .filter((i) => i.purpose === "sample" && !i.cancelled_at)
        .map((i) => ({ ...i, responses: (i.responses ?? []).filter((r: any) => !r.accepted_at || (picksOne(i) && !r.production_run_id)) })),
    }).catch((e: any) => {
      // The makers' own prices stay on the screen; the sums come back with the stock.
      scope.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[estimate-requests] sample prices not read: ${e?.message ?? e}`)
      return new Map<string, SamplePrice>()
    }),
    readRequestFabric(scope, {
      producer_partner_id: producerId,
      design_id: designId,
      asks: inquiries
        .filter((i) => !i.cancelled_at)
        .map((i) => ({ id: i.id, materials: i.facets?.materials, pieces: Number(i.facets?.quantity), full_pieces: i.full_quantity })),
    }),
  ])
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
  const jobs = new Map<
    string,
    {
      maker_run_id: string
      maker_run_status: string
      producer_run_id: string | null
      started_at: Date | string | null
      completed_at: Date | string | null
      delivery: RunDelivery | null
    }
  >()
  if (runIds.length) {
    const query = scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "production_runs",
      fields: [
        "id", "status", "parent_run_id", "run_type", "metadata", "started_at", "completed_at",
        "send_to_kind", "send_to_location_id", "send_to_order_id", "send_to_set_by",
      ],
      filters: { id: runIds },
    })
    const deliveries = await readRunDeliveries(scope, data as any[], producerId)
    for (const run of data as any[]) {
      jobs.set(run.id, {
        maker_run_id: run.id,
        maker_run_status: run.status,
        producer_run_id: run.parent_run_id ?? null,
        started_at: run.started_at ?? null,
        completed_at: run.completed_at ?? null,
        /** Where the pieces are: courier, number, how far, and whether to count them in. */
        delivery: deliveries.get(run.id) ?? null,
      })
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
        /** The total less what came off (a cancelled purchase, a credit): what is owed in all now. */
        owed_total: billEffectiveTotal(bill, bill.adjustments ?? []),
        paid: billPaidSoFar(payments),
        waived: billWaivedSoFar(payments),
        payment_mode: bill.payment_mode,
        deposit_pct: bill.deposit_pct ?? null,
        due_now: due,
        // #2753 QC — the balance waits for the producer's check of the maker's work.
        balance_on_hold: due?.kind === "balance" && balanceHeldForQualityCheck([job], bill),
        quality_check_task_id:
          job.quality_check_task_id && job.quality_check_task_id !== "claiming" ? job.quality_check_task_id : null,
        quality_checked_at: job.quality_checked_at ?? null,
        job_id: job.id,
        /** A sample's price in its parts, as agreed; null on every other job. */
        sample_price: samplePriceOnJob(job),
        /** JYT's paid inspection: what it cost, and its reports. Null without one. */
        inspection: viewInspection(job),
        /** The maker's own fabric on this job; null when it is in the producer's. */
        own_fabric: ownFabricView(job),
        /** The steps picked for this job (null = JYT's defaults): ordering again starts from them. */
        task_template_ids: job.task_template_ids ?? null,
        rework_task_id: job.rework_task_id ?? null,
        reworks_used: reworkCount(job.checks ?? []),
        reworks_allowed: MAX_REWORK_TRIES,
        pay_link: open?.payu_link ?? null,
      })
    }
  }
  // Samples: each maker's price for the full order, and where the sample stands.
  const samples = inquiries.filter((i) => i.purpose === "sample")
  const fullOrders = await readFullOrderPrices(scope, samples.flatMap((i) => (i.responses ?? []).map((r: any) => r.id)))
  const sampleState = new Map<string, any>()
  if (samples.length) {
    const became: any[] = await service.listDesignInquiries({ sample_of_inquiry_id: samples.map((i) => i.id) }, { take: null })
    for (const i of samples) {
      const chain = await readSampleChain(scope, i)
      sampleState.set(i.id, {
        /** The producer may approve or stop now; otherwise why not, in words. */
        can_decide: !chain.blocked && !chain.approve_blocked,
        /** They may stop without having the sample; going on needs it counted in. */
        can_stop: !chain.blocked && !chain.stop_blocked,
        blocked: chain.blocked ?? chain.approve_blocked,
        decision: chain.decision,
        /** Made in several fabrics: each one, its pieces, and whether they passed. The full order takes one that did. */
        fabrics: chain.stages.find((s) => s.fabrics)?.fabrics ?? null,
        /** ... and the one chosen for the full order. */
        full_order_fabric_id: oneOfEach(chain.stages[0].inquiry) ? chain.stages[0].inquiry.picked_fabric_id ?? null : null,
        full_request_id: became.find((f) => f.sample_of_inquiry_id === i.id)?.id ?? null,
      })
    }
  }
  const photos = await readItemPhotos(
    scope,
    inquiries.filter((i) => (i.fabric_mode ?? "all") !== "all").flatMap((i) => (i.facets?.materials ?? []).map((m: any) => m.inventory_item_id))
  )
  const makerFabrics = await readMakerFabricChoices(scope, { producer_partner_id: producerId, design_id: designId, inquiries: inquiries.filter((i) => !i.cancelled_at) })
  const now = new Date()
  return inquiries.map((i) => ({
    id: i.id,
    status: i.status,
    purpose: (i.purpose ?? "production") as "production" | "sample",
    /** On a sample: how many the full order is. */
    full_quantity: i.full_quantity ?? null,
    sample: sampleState.get(i.id) ?? null,
    /** The approved sample this full order came from. */
    sample_of_request_id: i.sample_of_inquiry_id ?? null,
    /** JYT's fabric for it: there now, or woven to order. Worked out as this is read. */
    fabric: fabric.get(i.id) ?? [],
    /** `all` go into the piece, `pick_one` is a choice, `each`: the sample is made once in each (`facets.materials[].pieces`). */
    fabric_mode: (i.fabric_mode ?? "all") as FabricMode,
    /** On a sample whose fabrics are a choice: what to pick from and what is picked. Null = all of them are used. */
    fabric_pick: picksOne(i)
      ? {
          picked_id: i.picked_fabric_id ?? null,
          picked_at: i.picked_fabric_at ?? null,
          /** Until the sample is paid for. */
          can_change:
            !i.cancelled_at &&
            !(i.responses ?? []).some((r: any) => r.accepted_at && (r.production_run_id || (billsByResponse.get(r.id)?.paid ?? 0) > 0)),
          options: (i.facets?.materials ?? []).map((m: any) => ({
            inventory_item_id: m.inventory_item_id,
            name: m.name,
            photo: photos.get(m.inventory_item_id) ?? null,
            source: m.source,
            metres_per_piece: m.metres_per_piece ?? null,
          })),
        }
      : null,
    /** The producer wants JYT's paid inspection. What it costs: GET …/inspection, and `bill.inspection` once accepted. */
    jyt_inspection: !!i.jyt_inspection,
    /** `staff`: JYT sent it for the producer. */
    sent_by: (i.sent_by ?? "partner") as "partner" | "staff",
    cancelled_at: i.cancelled_at ?? null,
    cancel_reason: i.cancel_reason ?? null,
    facets: i.facets,
    note: i.brief_note ?? null,
    /** #2935 — the estimate request this stage comes after, if any. */
    after_request_id: i.after_inquiry_id ?? null,
    reference_media_ids: i.reference_media_ids ?? [],
    created_at: i.created_at,
    estimates: (i.responses ?? []).map((r: any) => ({
      response_id: r.id,
      maker: { id: r.partner_id, name: names.get(r.partner_id) ?? null },
      /** `waiting_sample`: a sample comes first. `replaced`: the maker gave a new price with it. */
      state: r.accepted_at ? estimateState(r, now) : holds.get(r.id)?.state ?? estimateState(r, now),
      sample_request_id: holds.get(r.id)?.request_id ?? null,
      /** Why the maker turned the job down after it was given to them. */
      turned_down_reason: r.accepted_at ? null : ((r.metadata?.declined_reason ?? null) as string | null),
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
      /** On a sample: this maker's price for the full order. */
      full_order: fullOrderOf(fullOrders.get(r.id), i, r, !!sampleState.get(i.id)?.decision),
      /** On a sample: every line of what it costs, before the courier. Once accepted, see `bill.sample_price`. */
      sample_price: samplePrices.get(r.id) ?? null,
      /** This maker's own fabric, verified by JYT: take it with `maker_fabric_offer_id`. One that waits for JYT is not here. */
      maker_fabric: makerFabrics.get(r.id) ?? null,
      /** Fabrics of the choice this maker sews at another price. */
      fabric_prices: r.fabric_prices ?? [],
      accepted_at: r.accepted_at ?? null,
      /** The MAKER's run this estimate became (S2d); its parent is the producer's. */
      production_run_id: r.production_run_id ?? null,
      job: (r.production_run_id && jobs.get(r.production_run_id)) || null,
      /** S2e — what the producer pays for this job, and what is due now. */
      bill: billsByResponse.get(r.id) ?? null,
    })),
  }))
}
