import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { type EstimatePrefill, estimateState, estimateTotal } from "../modules/design_inquiry/lib/estimate"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { billHasAnyPayment } from "../modules/inventory_orders/lib/purchase-bill"
import { alertAdmin } from "./payments/purchase-bill-payu"

/**
 * "Ask for a sample first", after the maker already gave a price for the full
 * order (founder, 2026-12-31): the full order waits for the sample.
 *
 * The sample request names the earlier answer. That row IS the hold, so there
 * is never a moment with two full-order prices of one maker to pay:
 *  1. the sample request is written, not sent (`waits_to_send_at`);
 *  2. an unpaid acceptance of the earlier price is taken back (paid wins);
 *  3. the request goes out, and only then is the maker told.
 * The maker's earlier price fills in their form; it counts again only as their
 * own new answer.
 *
 * The earlier price comes back, with its own end date, only if the sample
 * request is taken back or refused before the maker gave a new price. Once they
 * gave one it is closed for good, whatever the producer decides on the sample.
 */
export const sampleFirstLockKey = (responseId: string) => `sample-first:${responseId}`
export const SAMPLE_FIRST_LOCK = { timeout: 15, ttl: 180 }

export const HELD_BY_SAMPLE = "You asked this maker for a sample first. The full order waits until you approve it"
export const REPLACED_BY_SAMPLE = "This maker gave a new price with the sample, so this one no longer counts"
export const ALREADY_PAID = "This maker already has the full job, because you have paid for it. A sample can no longer come first"

export const STAGES_TOGETHER = "This work is one of several stages. Ask for a sample of all the stages together in a new request"
const HALF_TAKEN_BACK = "This price was only half taken back. JYT has been told and will put it right"

export type SampleHold = { state: "waiting_sample" | "replaced"; request_id: string | null }

/** What each earlier answer is held by, by its id. No entry = it stands as before. */
export async function readSampleHolds(container: any, responseIds: string[]): Promise<Map<string, SampleHold>> {
  const out = new Map<string, SampleHold>()
  if (!responseIds.length) return out
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await pg.raw(
    `select r.id, r.replaced_at,
            (select s.id from design_inquiry s where ${HOLDS} order by s.created_at desc limit 1) as sample_id
       from design_inquiry_response r where r.id = any(?) and r.deleted_at is null`,
    [responseIds]
  )
  for (const r of rows) {
    if (r.replaced_at) out.set(r.id, { state: "replaced", request_id: r.sample_id ?? null })
    else if (r.sample_id) out.set(r.id, { state: "waiting_sample", request_id: r.sample_id })
  }
  return out
}

/** SQL: sample `s` stands in front of answer `r`. Not once taken back, nor when the maker said no to it. */
const HOLDS = `s.sample_instead_of_response_id = r.id and s.cancelled_at is null and s.deleted_at is null
  and not exists (select 1 from design_inquiry_response a
                   where a.inquiry_id = s.id and a.deleted_at is null and a.verdict = 'cannot_make' and a.accepted_at is null)`

/** Inside the accept's own transaction: nothing can be accepted from behind a sample. */
export async function assertNotHeldBySample(trx: any, responseId: string) {
  const row = (
    await trx.raw(
      `select r.replaced_at, exists (select 1 from design_inquiry s where ${HOLDS}) as held
         from design_inquiry_response r where r.id = ?`,
      [responseId]
    )
  ).rows[0]
  if (row?.replaced_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, REPLACED_BY_SAMPLE)
  if (row?.held) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, HELD_BY_SAMPLE)
}

export type EarlierPrice = {
  response_id: string
  inquiry_id: string
  maker_id: string
  accepted: boolean
  unit: string
  unit_price: number
  setup_fee: number
  currency_code: string
  lead_time_days: number | null
}

/** Is there a job on this answer that money has reached, or that waits for it? */
async function jobOf(container: any, responseId: string): Promise<"none" | "unpaid" | "paid"> {
  const jobs: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs(
    { design_inquiry_response_id: responseId, status: ["awaiting_payment", "sent"] },
    { relations: ["bill", "bill.payments"], take: null }
  )
  if (!jobs.length) return "none"
  return jobs.some((j) => j.status === "sent" || billHasAnyPayment(j.bill?.payments ?? [])) ? "paid" : "unpaid"
}

/** The rules for putting a sample in front of an earlier price. Reads only. */
export async function assertSampleFirstAllowed(
  container: any,
  input: {
    producer_partner_id: string
    design_id: string
    maker_ids: string[]
    technique: string
    purpose?: string | null
    response_id: string
  }
): Promise<EarlierPrice> {
  const refuse = (why: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [answer] = await service.listDesignInquiryResponses({ id: input.response_id }, { relations: ["inquiry"], take: 1 })
  const earlier = answer?.inquiry
  if (
    !earlier ||
    earlier.kind !== "estimate" ||
    earlier.design_id !== input.design_id ||
    earlier.requested_by_partner_id !== input.producer_partner_id
  ) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "That price is not on this design")
  }
  if (input.purpose !== "sample") throw new MedusaError(MedusaError.Types.INVALID_DATA, "Only a sample can come before a price you already have")
  if (earlier.purpose === "sample") throw refuse("That price is for a sample already")
  if (earlier.sample_of_inquiry_id) throw refuse("You already approved a sample for this order")
  if (earlier.cancelled_at) throw refuse("You took that request back")
  if (input.maker_ids.length !== 1 || input.maker_ids[0] !== answer.partner_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The sample goes to the maker who gave you that price, and to nobody else")
  }
  if (earlier.facets?.technique !== input.technique) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The sample must be for the same work as the price you have")
  }
  // On approval the full order would no longer wait for the stage before it.
  const [later] = await service.listDesignInquiries({ after_inquiry_id: earlier.id, cancelled_at: null }, { take: 1 })
  if (earlier.after_inquiry_id || later) throw refuse(STAGES_TOGETHER)
  if (answer.accepted_at) {
    const job = await jobOf(container, answer.id)
    if (job === "paid") throw refuse(ALREADY_PAID)
    if (job === "none") throw refuse(HALF_TAKEN_BACK)
  }
  if (!["firm", "accepted"].includes(estimateState(answer, new Date()))) {
    throw refuse("That price no longer holds. Send a new request for a sample")
  }
  return {
    response_id: answer.id,
    inquiry_id: earlier.id,
    maker_id: answer.partner_id,
    accepted: !!answer.accepted_at,
    unit: answer.unit ?? "piece",
    unit_price: Number(answer.unit_price),
    setup_fee: Number(answer.setup_fee ?? 0),
    currency_code: answer.currency_code ?? "inr",
    lead_time_days: answer.lead_time_days ?? null,
  }
}

/** The maker's earlier price in their form, to confirm or change. Not a price until they send it. */
export const earlierPricePrefill = (p: EarlierPrice, fullQuantity: number): EstimatePrefill =>
  ({
    rate_id: null,
    unit: p.unit,
    currency_code: p.currency_code,
    unit_price: p.unit_price,
    setup_fee: p.setup_fee,
    lead_days: p.lead_time_days,
    fits_quantity: true,
    total: estimateTotal(p.unit_price, fullQuantity, p.setup_fee),
    from_earlier_price: true,
  }) as EstimatePrefill

/**
 * Under the sample-first lock, so no other press is half way: what an earlier
 * press left unsent goes, then nothing else may stand in front already.
 */
export async function clearWayForSample(container: any, responseId: string) {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const unsent: any[] = await service.listDesignInquiries(
    { sample_instead_of_response_id: responseId, waits_to_send_at: { $ne: null } },
    { take: null }
  )
  if (unsent.length) await service.deleteDesignInquiries(unsent.map((i) => i.id))
  const hold = (await readSampleHolds(container, [responseId])).get(responseId)
  if (hold) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      hold.state === "replaced" ? REPLACED_BY_SAMPLE : "You already asked this maker for a sample first"
    )
  }
}

/** The request goes out. False when it is no longer there to send. */
export async function markSampleSent(container: any, inquiryId: string): Promise<boolean> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await pg.raw(
    `update design_inquiry set waits_to_send_at = null, updated_at = now()
      where id = ? and waits_to_send_at is not null and deleted_at is null returning id`,
    [inquiryId]
  )
  return rows.length > 0
}

/** Read under the request's row lock, after an accept that was on its way has finished. */
export async function isAcceptedNow(container: any, p: Pick<EarlierPrice, "inquiry_id" | "response_id">): Promise<boolean> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  return pg.transaction(async (trx: any) => {
    await trx.raw(`select id from design_inquiry where id = ? for update`, [p.inquiry_id])
    const row = (await trx.raw(`select accepted_at from design_inquiry_response where id = ?`, [p.response_id])).rows[0]
    return !!row?.accepted_at
  })
}

const HALF_SENT_AFTER_MS = 10 * 60 * 1000

/**
 * A press that stopped half way (the server went down) left a sample request
 * that was never sent. The maker was told nothing, so either:
 * - the earlier price is still accepted, with its job: the unsent request goes
 *   and the producer keeps what they had;
 * - the acceptance is gone: the producer wanted the sample, so it goes out now;
 * - accepted without a job: stopped inside the taking back. A person looks.
 */
export async function repairHalfSentSamples(
  container: any,
  send: (inquiryId: string) => Promise<void>,
  now: Date = new Date()
): Promise<{ removed: string[]; sent: string[]; for_staff: string[] }> {
  const out = { removed: [] as string[], sent: [] as string[], for_staff: [] as string[] }
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const before = new Date(now.getTime() - HALF_SENT_AFTER_MS)
  const left: any[] = await service.listDesignInquiries({ waits_to_send_at: { $lt: before } }, { take: 100 })
  for (const s of left) {
    const responseId = s.sample_instead_of_response_id as string
    await (container.resolve(Modules.LOCKING) as any)
      .execute(
        [sampleFirstLockKey(responseId)],
        async () => {
          const [mine] = await service.listDesignInquiries({ id: s.id }, { relations: ["responses"], take: 1 })
          if (!mine?.waits_to_send_at) return
          if (!mine.responses?.length) {
            // Stopped before the maker was even written down: nothing was taken back yet.
            await service.deleteDesignInquiries(s.id)
            out.removed.push(s.id)
            return
          }
          const [answer] = await service.listDesignInquiryResponses({ id: responseId }, { take: 1 })
          if (answer?.accepted_at) {
            if ((await jobOf(container, responseId)) !== "none") {
              await service.deleteDesignInquiries(s.id)
              out.removed.push(s.id)
              return
            }
            out.for_staff.push(s.id)
            // Once: the row says a person was told.
            if (mine.metadata?.staff_told_at) return
            await service.updateDesignInquiries({ id: s.id, metadata: { ...(mine.metadata ?? {}), staff_told_at: now.toISOString() } })
            await alertAdmin(
              container,
              "Sample request stopped half way",
              `Estimate ${responseId} is still marked accepted but its job is gone, and sample request ${s.id} was not sent. The acceptance has to be corrected by hand, then the producer can ask for the sample again.`
            )
            return
          }
          if (!(await markSampleSent(container, s.id))) return
          out.sent.push(s.id)
          await send(s.id)
        },
        { timeout: 2 }
      )
      .catch((e: any) =>
        container.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[sample-first] ${s.id} not repaired: ${e?.message ?? e}`)
      )
  }
  return out
}
