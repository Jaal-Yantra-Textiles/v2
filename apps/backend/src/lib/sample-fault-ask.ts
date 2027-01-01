import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { failureWords } from "../modules/inventory_orders/lib/fabric-pieces"
import { emailMakerSampleFault } from "./estimate-emails"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { alertAdmin } from "./payments/purchase-bill-payu"

/**
 * A sample that failed the producer's check (founder, 2026-12-31): the maker
 * is asked first. If it is their mistake they make another at their own cost;
 * if they disagree, or say nothing for two days, JYT decides.
 *
 * The question sits on the job (`fault_check_id`), and the check task stays
 * open under it: the balance waits, no payout goes out, and nothing new is
 * billed. What each answer does is in workflows/design-inquiries/sample-fault.
 */
export const FAULT_ANSWER_DAYS = 2
export const SAMPLE_FAULT_RESOURCE = "sample_fault"

/** PURE: the maker's last moment to answer. Null while they were not told. */
export const faultAnswerBy = (toldAt: Date | string | null | undefined): Date | null =>
  toldAt ? new Date(new Date(toldAt).getTime() + FAULT_ANSWER_DAYS * 24 * 60 * 60 * 1000) : null

/** Only a sample's own job: never the full order, nor pieces made again for a lost parcel. */
export async function isSampleJob(container: any, job: any): Promise<boolean> {
  if (job.replaces_transit_loss_id || !job.design_inquiry_id) return false
  const [inquiry] = await (container.resolve(DESIGN_INQUIRY_MODULE) as any).listDesignInquiries({ id: job.design_inquiry_id }, { take: 1 })
  return inquiry?.purpose === "sample"
}

export const designNameFor = async (container: any, designId: string): Promise<string> => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  return query
    .graph({ entity: "design", fields: ["id", "name"], filters: { id: designId } })
    .then((r: any) => (r?.data?.[0]?.name as string) || "your design")
    .catch(() => "your design")
}

/**
 * Bell, phone and email to the maker. No phone app can take the answer, so the
 * row names a kind they do not know and a tap opens the portal page. The two days start when the email went out:
 * a bell row alone is no proof anyone was told.
 */
export async function tellMakerOfFault(container: any, job: any, notes: string): Promise<boolean> {
  const design_name = await designNameFor(container, job.design_id)
  const url = `/production-runs/${job.production_run_id}`
  await createPartnerNotification(container, {
    partner_id: job.maker_partner_id,
    title: `Please answer about your sample of ${design_name}`,
    description: `The producer says your sample is not right. Please answer within ${FAULT_ANSWER_DAYS} days.`,
    url,
    resource_type: SAMPLE_FAULT_RESOURCE,
    resource_id: job.id,
    trigger_type: "sample_fault_asked",
    idempotency_key: `sample_fault_asked:${job.fault_check_id}`,
  }).catch(() => null)
  const sent = await emailMakerSampleFault(container, job.maker_partner_id, {
    check_id: job.fault_check_id,
    run_id: job.production_run_id,
    design_name,
    notes,
    days: FAULT_ANSWER_DAYS,
  })
  if (!sent.length) return false
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  await pg.raw(
    `update inventory_purchase_bill_job set fault_told_at = now(), updated_at = now()
      where id = ? and fault_check_id = ? and fault_told_at is null`,
    [job.id, job.fault_check_id]
  )
  return true
}

/**
 * Ask. Returns the check row, or null when someone else moved the job first.
 * The row is written before the claim: a job never points at a check that is
 * not there.
 */
export async function askMakerAboutFault(
  container: any,
  job: any,
  openTask: string,
  row: { notes: string; photos: string[] | null; decided_by: string | null; decided_by_type: "partner" | "admin"; failed_fabrics?: string[]; failed_remedy?: "redo" | "credit" }
): Promise<{ id: string } | null> {
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const check = await bills.createPurchaseBillJobChecks({ ...row, job_id: job.id, task_id: openTask, result: "failed", outcome: "asked_maker" })
  const won = await pg.raw(
    `update inventory_purchase_bill_job set fault_check_id = ?, fault_told_at = null, fault_with_jyt_at = null, updated_at = now()
      where id = ? and quality_check_task_id = ? and fault_check_id is null and quality_checked_at is null
        and status = 'sent' and deleted_at is null returning id`,
    [check.id, job.id, openTask]
  )
  if (!(won?.rows ?? []).length) {
    await bills.deletePurchaseBillJobChecks(check.id)
    return null
  }
  const told = await tellMakerOfFault(container, { ...job, fault_check_id: check.id }, failureWords(job, row)).catch(() => false)
  if (!told) {
    await alertAdmin(
      container,
      "Maker not told about a failed sample",
      `Job ${job.id}: the producer says the sample is not right, but the email to maker ${job.maker_partner_id} did not go out, so their ${FAULT_ANSWER_DAYS} days have not started. ` +
        `Reach them another way, then decide with decide_sample_fault. We try the email again every hour.`
    )
  }
  return { id: check.id }
}
