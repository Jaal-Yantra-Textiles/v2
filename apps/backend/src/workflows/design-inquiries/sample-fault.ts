import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { emailSampleFaultDecided } from "../../lib/estimate-emails"
import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { alertAdmin } from "../../lib/payments/purchase-bill-payu"
import { FAULT_ANSWER_DAYS, SAMPLE_FAULT_RESOURCE, designNameFor, faultAnswerBy, tellMakerOfFault } from "../../lib/sample-fault-ask"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { failureWords } from "../../modules/inventory_orders/lib/fabric-pieces"
import { type DecideJobCheckResult, applyMakerFault, closeCheckTask } from "./estimate-job-quality-check"

/**
 * What becomes of a sample that failed (founder, 2026-12-31): the maker's
 * answer, the two days running out, and JYT's decision.
 *
 * Each of the three is ONE conditional UPDATE on the job, so only one of them
 * can ever win, and a second press finds nothing to do. The maker's mistake
 * then takes the ordinary failure path (another one at their own cost, money
 * back after the third failure): no new bill, no second payment. Not their
 * mistake = the work counts as checked, and is paid once, as agreed.
 */

const NOT_WAITING = "There is no open question about this sample: it was already answered or decided."

const loadJob = (container: any, jobId: string) =>
  (container.resolve(ORDER_INVENTORY_MODULE) as any).retrievePurchaseBillJob(jobId, { relations: ["bill", "checks"] }).catch(() => null)

const update = async (container: any, sql: string, args: unknown[]): Promise<boolean> => {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  return !!((await pg.raw(sql, args))?.rows ?? []).length
}

const SETTLED = "fault_check_id = null, fault_told_at = null, fault_with_jyt_at = null"

const bell = (container: any, partnerId: string, job: any, checkId: string, step: string, title: string, description: string, url: string) =>
  createPartnerNotification(container, {
    partner_id: partnerId,
    title,
    description,
    url,
    resource_type: SAMPLE_FAULT_RESOURCE,
    resource_id: job.id,
    trigger_type: `sample_fault_${step}`,
    idempotency_key: `sample_fault_${step}:${checkId}:${partnerId}`,
  }).catch(() => null)

const writeAnswer = (container: any, checkId: string, data: Record<string, unknown>) =>
  (container.resolve(ORDER_INVENTORY_MODULE) as any).updatePurchaseBillJobChecks({ id: checkId, ...data })

/** The ordinary failure path, with the producer's words. The question is already closed. */
const takeAsMakerFault = async (container: any, job: any, check: any): Promise<DecideJobCheckResult> => {
  try {
    return await applyMakerFault(container, await loadJob(container, job.id), {
      job_id: job.id,
      result: "failed",
      notes: check.notes,
      photos: check.photos ?? null,
      decided_by: check.decided_by,
      decided_by_type: check.decided_by_type,
      maker_knows: true,
      failed_fabric_ids: check.failed_fabrics ?? null,
      failed_remedy: check.failed_remedy ?? null,
    })
  } catch (e: any) {
    // The answer stands. If nothing was started, the check is open again and staff can finish it.
    await alertAdmin(
      container,
      "A failed sample needs a look",
      `Job ${job.id}: it was settled that the maker makes another, but starting that failed (${e?.message ?? e}). Look at get_estimate_job; if the check is still open, record it with record_estimate_job_quality_check.`
    )
    throw e
  }
}

export type SampleFaultReply = { job_id: string; answer: "agreed" | "disagreed"; outcome: DecideJobCheckResult["outcome"] | "with_jyt" }

/** The maker: "my mistake", or "I don't agree". */
export async function replyToSampleFault(
  container: any,
  input: { job_id: string; maker_partner_id: string; my_mistake: boolean; note?: string | null }
): Promise<SampleFaultReply> {
  const job = await loadJob(container, input.job_id)
  if (!job || job.maker_partner_id !== input.maker_partner_id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Job not found")
  const note = input.note?.trim() || null
  if (!input.my_mistake && !note) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say why you don't agree: JYT reads it to decide")
  }
  const checkId: string | null = job.fault_check_id ?? null
  const check = (job.checks ?? []).find((c: any) => c.id === checkId)
  if (!checkId || !check) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_WAITING)
  if (job.fault_with_jyt_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "JYT is deciding about this sample now. We will tell you what we decide.")

  const won = await update(
    container,
    `update inventory_purchase_bill_job set ${input.my_mistake ? SETTLED : "fault_with_jyt_at = now()"}, updated_at = now()
      where id = ? and fault_check_id = ? and fault_with_jyt_at is null and maker_partner_id = ?
        and quality_checked_at is null and status = 'sent' and deleted_at is null returning id`,
    [job.id, checkId, input.maker_partner_id]
  )
  if (!won) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_WAITING)
  const answer = input.my_mistake ? "agreed" : "disagreed"
  await writeAnswer(container, checkId, { fault_answer: answer, fault_answer_note: note, fault_answered_at: new Date() })

  const design = await designNameFor(container, job.design_id)
  const producer = job.bill.buyer_partner_id
  if (!input.my_mistake) {
    await alertAdmin(
      container,
      "Decide about a failed sample",
      `Job ${job.id} (${design}): the producer says "${failureWords(job, check)}". The maker does not agree: "${note}". Decide with decide_sample_fault.`
    )
    await bell(container, producer, job, checkId, "disagreed", "JYT decides about your sample", `${design}: the maker does not agree that it is their mistake. JYT looks at it and tells you both.`, `/designs/${job.design_id}`)
    return { job_id: job.id, answer, outcome: "with_jyt" }
  }
  const { outcome } = await takeAsMakerFault(container, job, check)
  if (outcome === "rework") {
    await bell(container, producer, job, checkId, "agreed", "The maker makes your sample again", `${design}: the maker agrees it is their mistake. You pay nothing more, and check it again when it is ready.`, `/designs/${job.design_id}`)
  }
  return { job_id: job.id, answer, outcome }
}

/** JYT, when the maker disagreed, did not answer in time, or could not be told. */
export async function decideSampleFault(
  container: any,
  input: { job_id: string; maker_at_fault: boolean; reason: string; actor_id: string | null }
): Promise<{ job_id: string; decision: "maker" | "not_maker"; outcome: DecideJobCheckResult["outcome"] }> {
  const reason = input.reason?.trim()
  if (!reason) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Give the reason: the producer and the maker both read it")
  const job = await loadJob(container, input.job_id)
  if (!job) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Job not found")
  const checkId: string | null = job.fault_check_id ?? null
  const check = (job.checks ?? []).find((c: any) => c.id === checkId)
  if (!checkId || !check) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_WAITING)
  // On the clock: the hourly job only tells people that the two days are over.
  const silent = !!job.fault_told_at && !job.fault_with_jyt_at
  if (silent && faultAnswerBy(job.fault_told_at)!.getTime() > Date.now()) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `The maker can still answer until ${faultAnswerBy(job.fault_told_at)!.toISOString()}. Decide after that, or once they disagree.`
    )
  }
  const won = await update(
    container,
    `update inventory_purchase_bill_job set ${SETTLED}, ${input.maker_at_fault ? "" : "quality_checked_at = now(), "}updated_at = now()
      where id = ? and fault_check_id = ? and (fault_with_jyt_at is not null or fault_told_at is null or fault_told_at <= ?)
        and quality_checked_at is null and status = 'sent' and deleted_at is null returning id`,
    [job.id, checkId, new Date(Date.now() - FAULT_ANSWER_DAYS * 24 * 60 * 60 * 1000)]
  )
  if (!won) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_WAITING)
  const decision = input.maker_at_fault ? ("maker" as const) : ("not_maker" as const)
  await writeAnswer(container, checkId, {
    ...(silent ? { fault_answer: "no_answer" } : {}),
    fault_decision: decision,
    fault_decision_reason: reason,
    fault_decided_by: input.actor_id,
    fault_decided_at: new Date(),
  })

  let outcome: DecideJobCheckResult["outcome"] = "passed"
  if (input.maker_at_fault) outcome = (await takeAsMakerFault(container, job, check)).outcome
  else await closeCheckTask(container, job.quality_check_task_id)

  // The third failure has its own messages: the money comes back and the job closes.
  // So has a credit for the fabrics that failed.
  if (outcome === "money_back" || outcome === "partial_credit") return { job_id: job.id, decision, outcome }
  const design = await designNameFor(container, job.design_id)
  const sides = [
    { id: job.bill.buyer_partner_id as string, to: "producer" as const, path: `/designs/${job.design_id}` },
    { id: job.maker_partner_id as string, to: "maker" as const, path: `/production-runs/${job.production_run_id}` },
  ]
  for (const s of sides) {
    const text = input.maker_at_fault
      ? s.to === "producer"
        ? "The maker makes another one at their own cost. You pay nothing more, and you check it again when it is ready."
        : "It has to be made again. Please make another one at your own cost."
      : s.to === "producer"
        ? "It is not the maker's mistake, so this sample is paid as agreed."
        : "It is not your mistake. You are paid for this sample as agreed."
    await bell(container, s.id, job, checkId, "decided", `JYT decided about the sample of ${design}`, text, s.path)
    await emailSampleFaultDecided(container, s.id, { check_id: checkId, job_id: job.id, design_name: design, to: s.to, maker_at_fault: input.maker_at_fault, reason, path: s.path })
  }
  return { job_id: job.id, decision, outcome }
}

/**
 * Every hour: a maker we could not email is tried again, and one who had two
 * days and said nothing hands the decision to JYT. Each job is flagged once.
 */
export async function runSampleFaultTimeouts(container: any, now = new Date()): Promise<{ told: string[]; with_jyt: string[] }> {
  const out = { told: [] as string[], with_jyt: [] as string[] }
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const open: any[] = await bills.listPurchaseBillJobs(
    { fault_check_id: { $ne: null }, fault_with_jyt_at: null, status: "sent" },
    { relations: ["bill", "checks"], take: null }
  )
  for (const job of open) {
    const check = (job.checks ?? []).find((c: any) => c.id === job.fault_check_id)
    if (!check) continue
    try {
      if (!job.fault_told_at) {
        if (await tellMakerOfFault(container, job, failureWords(job, check))) out.told.push(job.id)
        continue
      }
      if (faultAnswerBy(job.fault_told_at)!.getTime() > now.getTime()) continue
      const won = await update(
        container,
        `update inventory_purchase_bill_job set fault_with_jyt_at = now(), updated_at = now()
          where id = ? and fault_check_id = ? and fault_with_jyt_at is null and fault_told_at is not null
            and quality_checked_at is null and status = 'sent' and deleted_at is null returning id`,
        [job.id, job.fault_check_id]
      )
      if (!won) continue
      out.with_jyt.push(job.id)
      await writeAnswer(container, check.id, { fault_answer: "no_answer" })
      const design = await designNameFor(container, job.design_id)
      await alertAdmin(
        container,
        "Decide about a failed sample",
        `Job ${job.id} (${design}): the producer says "${failureWords(job, check)}". The maker did not answer in ${FAULT_ANSWER_DAYS} days. Decide with decide_sample_fault.`
      )
      await bell(container, job.bill.buyer_partner_id, job, check.id, "no_answer", "JYT decides about your sample", `${design}: the maker did not answer in ${FAULT_ANSWER_DAYS} days. JYT looks at it and tells you both.`, `/designs/${job.design_id}`)
    } catch (e: any) {
      container.resolve(ContainerRegistrationKeys.LOGGER)?.error?.(`[sample-fault] ${job.id}: ${e?.message ?? e}`)
    }
  }
  return out
}
