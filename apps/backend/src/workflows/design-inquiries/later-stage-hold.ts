import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { alertAdmin } from "../../lib/payments/purchase-bill-payu"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"

/**
 * A producer's job in stages (stitching, then embroidery): what happens to a
 * PAID later stage when the earlier stage's maker drops out.
 *
 * It used to be stranded: the later run waited forever on a cancelled run
 * (or, paid after the earlier job was gone, went to its maker at once with no
 * pieces to work on). Now:
 *
 *  · `holdLaterStages` — the earlier maker declined: every later run that
 *    waited on their run stays held (`approved`), is marked
 *    `stage.earlier_declined`, and the producer and JYT are told;
 *  · `repointLaterStages` — the producer takes a new maker for the earlier
 *    stage: the held later runs now wait on the new maker's run.
 *
 * Later runs carry `stage.after_inquiry_id` (the earlier request), which is
 * how a new earlier job finds them.
 */

const OPEN = (r: any) => r && r.status !== "completed" && r.status !== "cancelled"

async function tellProducer(container: any, producerId: string | null | undefined, title: string, description: string, key: string, designId: string) {
  if (!producerId) return
  await createPartnerNotification(container, {
    partner_id: producerId,
    title,
    description,
    url: `/designs/${designId}`,
    resource_type: "design",
    resource_id: designId,
    trigger_type: "estimate_stage_held",
    idempotency_key: key,
  } as any).catch(() => null)
}

/** The earlier maker declined `declinedRun`: hold the later stages that waited on it. Returns their ids. */
export async function holdLaterStages(
  container: any,
  declinedRun: { id: string; design_id: string; metadata?: Record<string, any> | null }
): Promise<string[]> {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const all: any[] = await runs.listProductionRuns(
    { design_id: declinedRun.design_id },
    { select: ["id", "status", "depends_on_run_ids", "metadata", "partner_id"], take: null }
  )
  const later = all.filter((r) => OPEN(r) && (r.depends_on_run_ids ?? []).includes(declinedRun.id))
  if (!later.length) return []
  const earlierInquiry = declinedRun.metadata?.design_inquiry_id ?? null
  const at = new Date().toISOString()
  for (const r of later) {
    await runs.updateProductionRuns({
      id: r.id,
      metadata: {
        ...(r.metadata ?? {}),
        stage: {
          ...(r.metadata?.stage ?? {}),
          after_inquiry_id: r.metadata?.stage?.after_inquiry_id ?? earlierInquiry,
          earlier_declined: { run_id: declinedRun.id, at },
        },
      },
    })
  }
  const producer = declinedRun.metadata?.producer_partner_id ?? later[0]?.metadata?.producer_partner_id
  await tellProducer(
    container,
    producer,
    "The next stage is on hold",
    "The maker of the earlier stage declined. The next stage is paid and waits: accept another maker's estimate for the earlier stage and it will wait for their pieces instead. Ask JYT if you would rather cancel it.",
    `estimate_stage_held:${declinedRun.id}`,
    declinedRun.design_id
  )
  await alertAdmin(
    container,
    "Paid later stage held: earlier maker declined",
    `Run ${declinedRun.id} (design ${declinedRun.design_id}) was declined. Later stage run(s) ${later.map((r) => r.id).join(", ")} are paid and now held until the producer takes a new maker for the earlier stage (request ${earlierInquiry ?? "unknown"}). If they do not, refund the later stage.`
  ).catch(() => null)
  return later.map((r) => r.id)
}

export type RepointedStage = { run_id: string; previous_depends_on: string[]; previous_metadata: Record<string, any> | null }

/**
 * A new maker run for `inquiryId` exists: later stages held for that request
 * now wait on it. Only runs whose earlier run is gone (cancelled, missing or
 * none) are moved; a stage waiting on a live run is never re-pointed.
 */
export async function repointLaterStages(
  container: any,
  input: { inquiry_id: string; design_id: string; run_id: string }
): Promise<RepointedStage[]> {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const all: any[] = await runs.listProductionRuns(
    { design_id: input.design_id },
    { select: ["id", "status", "depends_on_run_ids", "metadata"], take: null }
  )
  const byId = new Map(all.map((r) => [r.id, r]))
  const held = all.filter(
    (r) =>
      r.id !== input.run_id &&
      r.status === "approved" &&
      r.metadata?.stage?.after_inquiry_id === input.inquiry_id &&
      !(r.depends_on_run_ids ?? []).some((id: string) => OPEN(byId.get(id)) || byId.get(id)?.status === "completed")
  )
  const moved: RepointedStage[] = []
  for (const r of held) {
    const { earlier_declined, earlier_gone, ...stage } = r.metadata?.stage ?? {}
    await runs.updateProductionRuns({
      id: r.id,
      depends_on_run_ids: [input.run_id],
      metadata: {
        ...(r.metadata ?? {}),
        stage: { ...stage, after_run_id: input.run_id, repointed_from: (r.depends_on_run_ids ?? [])[0] ?? null },
      },
    })
    moved.push({ run_id: r.id, previous_depends_on: r.depends_on_run_ids ?? [], previous_metadata: r.metadata ?? null })
  }
  return moved
}

/** Compensation for `repointLaterStages`. */
export async function undoRepointLaterStages(container: any, moved: RepointedStage[] | undefined) {
  if (!moved?.length) return
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  for (const m of moved) {
    await runs
      .updateProductionRuns({ id: m.run_id, depends_on_run_ids: m.previous_depends_on, metadata: m.previous_metadata })
      .catch(() => null)
  }
}

/** A later stage was paid after its earlier job was gone: held, never sent with no pieces to work on. */
export async function flagLaterStageWithoutEarlier(
  container: any,
  input: { run_id: string; design_id: string; producer_partner_id: string; earlier_inquiry_id: string }
) {
  await tellProducer(
    container,
    input.producer_partner_id,
    "This stage is on hold",
    "The earlier stage has no maker any more, so this stage waits. Accept a maker's estimate for the earlier stage and it will wait for their pieces.",
    `estimate_stage_without_earlier:${input.run_id}`,
    input.design_id
  )
  await alertAdmin(
    container,
    "Paid later stage held: no earlier job",
    `Run ${input.run_id} (design ${input.design_id}) is a paid later stage of request ${input.earlier_inquiry_id}, which has no job any more. It is held, not sent. If the producer does not take a new maker for the earlier stage, refund it.`
  ).catch(() => null)
}
