/**
 * #2766 — dye jobs: send fabric to a dyer, get it back as the dyed colour.
 *
 * A dye job is an ordinary production run for the dyer (no design, role
 * `dyeing`, `metadata.source = "dye_job"`), so the dyer accepts, starts and
 * completes it in the partner portal like any job; on completion they enter
 * the metres that came out as `produced_quantity`.
 *
 * 1. create  — find or create the dyed colour in the fabric's group, open the
 *              run (sent to the dyer), lend the fabric to it (source → dyer's
 *              unit, in transit), alert the dyer.
 * 2. settle  — on `production_run.completed`: the undyed metres counted in at
 *              the dyer's unit are used up, the dyed metres are stocked there,
 *              and a return to the sender is drafted when asked.
 * 3. check   — staff record pass/fail. The dyer's payout (auto-drafted on
 *              completion at rate × metres sent + batch fee) cannot be
 *              approved until a check passes.
 *
 * Rules: `lib/dye-job-rules.ts`.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import RawMaterialInventoryLink from "../../links/raw-material-data-inventory"
import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { PARTNER_MODULE } from "../../modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { RAW_MATERIAL_MODULE } from "../../modules/raw_material"
import { createMaterialTransfer } from "../inventory-transfers/material-transfer"
import { projectRunToUnifiedOrder } from "../production-runs/dual-write-unified-run-order"
import { resolvePartnerLocation } from "../production-runs/lib/partner-location"
import { addGroupColor } from "../raw-materials/add-group-color"
import { sendPartnerText } from "../whatsapp/send-partner-text"
import {
  DYE_JOB_INPUT_PROBLEM_MESSAGE,
  DYE_JOB_ROLE,
  DYE_JOB_SOURCE,
  type DyeJobDraftRecord,
  type DyeJobRecord,
  dyeJobPay,
  isDyeJobDraftRecord,
  dyePayoutHold,
  planDyeSettle,
  sameColor,
  validateDyeJobInput,
} from "./lib/dye-job-rules"

export type CreateDyeJobInput = {
  input_inventory_item_id: string
  metres: number
  from_location_id: string
  dyer_partner_id: string
  target_color: string
  rate_per_m: number
  batch_fee: number
  /** Default true: the dyed fabric comes back to where it was sent from. */
  return_to_origin?: boolean
  /** Name the dyed item yourself when the fabric is not in a colour group. */
  output_inventory_item_id?: string | null
  notes?: string | null
  acting_user_id?: string | null
}

const fmtNum = (n: number) => Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })

/** The fabric's raw material and group, read through the item ↔ raw-material link. */
async function readFabric(container: any, inventoryItemId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "title", "raw_materials.id", "raw_materials.name", "raw_materials.color", "raw_materials.group_id"],
    filters: { id: inventoryItemId },
  })
  const item = data?.[0]
  if (!item) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Inventory item ${inventoryItemId} not found.`)
  const rm = Array.isArray(item.raw_materials) ? item.raw_materials[0] : item.raw_materials
  return { item, raw_material: rm ?? null, group_id: (rm?.group_id as string | null) ?? null }
}

/**
 * The dyed colour of the fabric: an existing sibling of the same colour in its
 * group, else a new one. Never a second "Black" beside an existing one.
 */
async function findOrCreateDyedColor(
  container: any,
  groupId: string,
  color: string
): Promise<{ inventory_item_id: string; created: boolean }> {
  const rmService: any = container.resolve(RAW_MATERIAL_MODULE)
  const siblings: any[] = await rmService.listRawMaterials({ group_id: groupId }, { select: ["id", "color"] })
  const match = siblings.find((s) => sameColor(s.color, color))
  if (match) {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: RawMaterialInventoryLink.entryPoint,
      fields: ["inventory_item.id"],
      filters: { raw_materials_id: match.id },
    })
    const itemId = data?.[0]?.inventory_item?.id
    if (!itemId) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `The group already has a "${color}" colour (${match.id}) but it has no inventory item. Fix that colour first.`
      )
    }
    return { inventory_item_id: itemId, created: false }
  }
  const made = await addGroupColor(container, groupId, { color: color.trim() })
  return { inventory_item_id: made.inventory_item_id, created: true }
}

/**
 * Everything that must be true before fabric goes to a dyer, and the record
 * that describes the job. Shared by a direct create and by sending a draft, so
 * both apply the same rules. Writes nothing except, when the dyed colour does
 * not exist yet, adding it to the fabric's group.
 */
async function prepareDyeJob(container: any, input: CreateDyeJobInput) {
  const dyer = await resolvePartnerLocation(container, input.dyer_partner_id)
  if (!dyer.location_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `The dyer has no stock location to receive the fabric at (${dyer.reason ?? "unknown"}). Link one to the partner first.`
    )
  }
  const problem = validateDyeJobInput({
    metres: input.metres,
    rate_per_m: input.rate_per_m,
    batch_fee: input.batch_fee,
    from_location_id: input.from_location_id,
    dyer_location_id: dyer.location_id,
    target_color: input.target_color,
  })
  if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, DYE_JOB_INPUT_PROBLEM_MESSAGE[problem])

  const fabric = await readFabric(container, input.input_inventory_item_id)
  let output_inventory_item_id = input.output_inventory_item_id ?? null
  let output_created = false
  if (!output_inventory_item_id) {
    if (!fabric.group_id) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `"${fabric.item.title}" is not in a colour group, so the dyed colour cannot be found or made. ` +
          `Add it to a group, or name the dyed item (output_inventory_item_id).`
      )
    }
    if (sameColor(fabric.raw_material?.color, input.target_color)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `The fabric is already ${input.target_color}.`)
    }
    const out = await findOrCreateDyedColor(container, fabric.group_id, input.target_color)
    output_inventory_item_id = out.inventory_item_id
    output_created = out.created
  }
  if (output_inventory_item_id === input.input_inventory_item_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The dyed item cannot be the fabric that is sent.")
  }

  const pay = dyeJobPay({ metres_sent: input.metres, rate_per_m: input.rate_per_m, batch_fee: input.batch_fee })
  const record: DyeJobRecord = {
    input_inventory_item_id: input.input_inventory_item_id,
    output_inventory_item_id,
    target_color: input.target_color.trim(),
    metres_sent: Number(input.metres),
    rate_per_m: Number(input.rate_per_m),
    batch_fee: Number(input.batch_fee),
    pay,
    from_location_id: input.from_location_id,
    dyer_location_id: dyer.location_id,
    return_to_origin: input.return_to_origin !== false,
    loan_transfer_id: null,
    check: null,
    notes: input.notes?.trim() || null,
  }
  const runFields = {
    role: DYE_JOB_ROLE,
    partner_id: input.dyer_partner_id,
    quantity: record.metres_sent,
    run_type: "production",
    partner_cost_estimate: pay,
    cost_type: "total",
    cost_currency: "inr",
    snapshot: {
      kind: DYE_JOB_SOURCE,
      title: `Dye ${fmtNum(record.metres_sent)} m of ${fabric.item.title} ${record.target_color}`,
      input_item_title: fabric.item.title,
      target_color: record.target_color,
    },
    captured_at: new Date(),
  }
  return { fabric, record, output_created, runFields }
}

/**
 * Lend the fabric to the run, store the record, project the dyer's work order
 * and tell the dyer. `undo` puts the run back the way it was when the loan
 * cannot be made, so a failed hand-over leaves nothing half-sent.
 */
async function handOverDyeJob(
  container: any,
  runId: string,
  input: CreateDyeJobInput,
  prep: Awaited<ReturnType<typeof prepareDyeJob>>,
  undo: () => Promise<unknown>
) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const { record, fabric } = prep
  // No return of UNDYED fabric is planned: what comes back is the dyed
  // colour, drafted on completion.
  let loan: any
  try {
    loan = await createMaterialTransfer(container, {
      inventoryItemId: record.input_inventory_item_id,
      fromLocationId: record.from_location_id,
      toLocationId: record.dyer_location_id,
      quantity: record.metres_sent,
      reason: "finishing",
      notes: `Dye job ${runId}: ${fmtNum(record.metres_sent)} m to dye ${record.target_color}.`,
      actingUserId: input.acting_user_id ?? undefined,
      forProductionRunId: runId,
      returnToOrigin: false,
    } as any)
  } catch (e) {
    await undo().catch(() => undefined)
    throw e
  }
  record.loan_transfer_id = loan.id
  await runs.updateProductionRuns({ id: runId, metadata: { source: DYE_JOB_SOURCE, dye_job: record } })

  // The dyer's work-order line, so the job shows in their orders (best-effort).
  await projectRunToUnifiedOrder(container, runId).catch(() => undefined)

  const notified = await notifyDyer(container, runId, input.dyer_partner_id, record, fabric.item.title)
  return {
    production_run_id: runId,
    loan_transfer_id: loan.id,
    output_inventory_item_id: record.output_inventory_item_id,
    output_created: prep.output_created,
    pay: record.pay,
    notified,
  }
}

export async function createDyeJob(container: any, input: CreateDyeJobInput) {
  const prep = await prepareDyeJob(container, input)
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.createProductionRuns({
    ...prep.runFields,
    status: "sent_to_partner",
    metadata: { source: DYE_JOB_SOURCE, dye_job: prep.record },
  } as any)
  return handOverDyeJob(container, run.id, input, prep, () => runs.deleteProductionRuns(run.id))
}

export type CreateDyeJobDraftInput = {
  input_inventory_item_id: string
  from_location_id: string
  metres: number
  notes?: string | null
}

/**
 * Step one: save the fabric, where it is and how much. Nothing moves and no
 * partner is told; the run is a `draft` with no partner until it is sent.
 */
export async function createDyeJobDraft(container: any, input: CreateDyeJobDraftInput) {
  if (!(Number(input.metres) > 0)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, DYE_JOB_INPUT_PROBLEM_MESSAGE.metres_must_be_positive)
  }
  const fabric = await readFabric(container, input.input_inventory_item_id)
  const draft: DyeJobDraftRecord = {
    draft: true,
    input_inventory_item_id: input.input_inventory_item_id,
    from_location_id: input.from_location_id,
    metres_sent: Number(input.metres),
    notes: input.notes?.trim() || null,
  }
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.createProductionRuns({
    role: DYE_JOB_ROLE,
    partner_id: null,
    quantity: draft.metres_sent,
    run_type: "production",
    status: "draft",
    snapshot: {
      kind: DYE_JOB_SOURCE,
      title: `Dye ${fmtNum(draft.metres_sent)} m of ${fabric.item.title}`,
      input_item_title: fabric.item.title,
    },
    captured_at: new Date(),
    metadata: { source: DYE_JOB_SOURCE, dye_job: draft },
  } as any)
  return { production_run_id: run.id, draft: true }
}

export type SendDyeJobInput = Omit<CreateDyeJobInput, "input_inventory_item_id" | "from_location_id" | "metres">

/**
 * Step two: choose the dyer, the colour and the pay, and send. Same rules and
 * the same hand-over as a direct create. The draft is claimed with a
 * conditional UPDATE first, so a double click cannot send the fabric twice; if
 * the hand-over fails the run goes back to being the draft it was.
 */
export async function sendDyeJob(container: any, runId: string, input: SendDyeJobInput) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  if (!run || !isDyeJobRun(run)) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Dye job ${runId} not found.`)
  const draft = run.metadata.dye_job
  if (run.status !== "draft" || !isDyeJobDraftRecord(draft)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This dye job has already been sent to a dyer.")
  }
  const full: CreateDyeJobInput = {
    ...input,
    input_inventory_item_id: draft.input_inventory_item_id,
    from_location_id: draft.from_location_id,
    metres: draft.metres_sent,
    notes: input.notes ?? draft.notes ?? null,
  }
  const prep = await prepareDyeJob(container, full)

  const knex: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const claimed = await knex.raw(
    `update production_runs set status = 'sent_to_partner', updated_at = now()
      where id = ? and status = 'draft' and deleted_at is null returning id`,
    [runId]
  )
  if (!claimed.rows?.length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This dye job has already been sent to a dyer.")
  }
  await runs.updateProductionRuns({
    id: runId,
    ...prep.runFields,
    metadata: { source: DYE_JOB_SOURCE, dye_job: prep.record },
  })
  const restore = {
    id: runId,
    status: "draft",
    partner_id: null,
    quantity: run.quantity,
    partner_cost_estimate: run.partner_cost_estimate ?? null,
    snapshot: run.snapshot,
    metadata: run.metadata,
  }
  return handOverDyeJob(container, runId, full, prep, () => runs.updateProductionRuns(restore))
}

/** Throw away a draft nobody has sent. A sent job is cancelled as a run instead. */
export async function discardDyeJobDraft(container: any, runId: string) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  if (!run || !isDyeJobRun(run)) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Dye job ${runId} not found.`)
  if (run.status !== "draft" || !isDyeJobDraftRecord(run.metadata.dye_job)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Only a draft can be discarded. This job was sent to the dyer: cancel the production run instead."
    )
  }
  await runs.softDeleteProductionRuns(runId)
  return { production_run_id: runId, discarded: true }
}

async function notifyDyer(container: any, runId: string, partnerId: string, d: DyeJobRecord, fabricTitle: string) {
  const base = (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")
  const url = `/production-runs/${runId}`
  const what = `${fmtNum(d.metres_sent)} m of ${fabricTitle}, dye ${d.target_color}`
  const money =
    `₹${fmtNum(d.pay)}` +
    (d.rate_per_m && d.batch_fee
      ? ` (₹${fmtNum(d.rate_per_m)}/m + ₹${fmtNum(d.batch_fee)} batch)`
      : d.rate_per_m
        ? ` (₹${fmtNum(d.rate_per_m)}/m)`
        : "")
  const sent = { bell: false, whatsapp: false }
  try {
    sent.bell = await createPartnerNotification(container, {
      partner_id: partnerId,
      title: "New dye job",
      description: `${what}. Pay ${money}. Accept the job; when it is done, enter the metres that came out.`,
      url,
      resource_type: "production_run",
      resource_id: runId,
      trigger_type: "dye_job_sent",
      idempotency_key: `dye_job_sent:${runId}`,
    } as any)
  } catch {
    /* best-effort */
  }
  try {
    const out = await sendPartnerText(container, {
      partner_id: partnerId,
      context_type: "dye_job_sent",
      context_id: runId,
      compose: ({ greet_name }) =>
        `Namaste ${greet_name}, a dye job for you: ${what}. Pay ${money}, paid after the dyed fabric is checked. ` +
        `Please accept it here, and enter the metres that came out when you finish: ${base}${url}`,
    })
    sent.whatsapp = Boolean(out?.sent)
  } catch {
    /* best-effort */
  }
  return sent
}

export const isDyeJobRun = (run: any) => run?.metadata?.source === DYE_JOB_SOURCE && !!run?.metadata?.dye_job

async function writeDyeRecord(container: any, run: any, dye: DyeJobRecord) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  await runs.updateProductionRuns({ id: run.id, metadata: { ...(run.metadata ?? {}), dye_job: dye } })
}

async function alertDesk(container: any, title: string, description: string, runId: string, kind: string) {
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      data: { title, description, metadata: { kind, production_run_id: runId } },
    })
  } catch {
    /* best-effort */
  }
}

/**
 * On completion: swap the undyed metres at the dyer's unit for the dyed ones
 * and draft the return. Runs once per job: a conditional UPDATE claims it, so
 * a redelivered event cannot move the stock twice.
 */
export async function settleDyeJob(container: any, runId: string) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  if (!run || !isDyeJobRun(run)) return { settled: false, reason: "not_a_dye_job" }
  if (run.status !== "completed") return { settled: false, reason: "not_completed" }
  const dye: DyeJobRecord = run.metadata.dye_job
  if (dye.settled_at) return { settled: false, reason: "already_settled" }

  const knex: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const claimed = await knex.raw(
    `update production_runs
        set metadata = jsonb_set(metadata, '{dye_job,settling}', 'true'::jsonb)
      where id = ? and coalesce(metadata->'dye_job'->>'settling', 'false') <> 'true'
        and metadata->'dye_job'->>'settled_at' is null
      returning id`,
    [runId]
  )
  if (!claimed.rows?.length) return { settled: false, reason: "already_settling" }

  const transfers: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const [loan] = dye.loan_transfer_id
    ? await transfers.listGoodsTransfers({ id: dye.loan_transfer_id }, { take: 1 })
    : []
  const plan = planDyeSettle({
    loan_status: loan?.status,
    received_quantity: loan?.received_quantity,
    metres_out: run.produced_quantity,
    return_to_origin: dye.return_to_origin,
  })

  const fresh: any = await runs.retrieveProductionRun(runId)
  const base: DyeJobRecord = { ...fresh.metadata.dye_job }
  delete (base as any).settling

  if (!plan.ok) {
    await writeDyeRecord(container, fresh, { ...base, settle_problem: plan.problem })
    await alertDesk(
      container,
      "Dye job done, stock NOT swapped",
      `Run ${runId}: ${plan.problem}. Count the fabric in at the dyer's unit, then run settle again.`,
      runId,
      "dye_job_settle_problem"
    )
    return { settled: false, reason: plan.problem }
  }

  const inventory: any = container.resolve(Modules.INVENTORY)
  const ensureLevel = async (itemId: string, locationId: string) => {
    const [level] = await inventory.listInventoryLevels({ inventory_item_id: itemId, location_id: locationId })
    if (!level) {
      await inventory.createInventoryLevels([
        { inventory_item_id: itemId, location_id: locationId, stocked_quantity: 0, incoming_quantity: 0 },
      ])
    }
  }
  await ensureLevel(dye.input_inventory_item_id, dye.dyer_location_id)
  await ensureLevel(dye.output_inventory_item_id, dye.dyer_location_id)
  await inventory.adjustInventory(dye.input_inventory_item_id, dye.dyer_location_id, -plan.consume)
  await inventory.adjustInventory(dye.output_inventory_item_id, dye.dyer_location_id, plan.stock)

  let return_transfer_id: string | null = null
  if (plan.return_quantity > 0) {
    const row = await transfers.createGoodsTransfers({
      production_run_id: null,
      inventory_item_id: dye.output_inventory_item_id,
      design_id: null,
      quantity: plan.return_quantity,
      from_location_id: dye.dyer_location_id,
      to_location_id: dye.from_location_id,
      reason: "finishing",
      // DRAFT: nobody has packed it yet. Counting it in at the sender moves it.
      status: "draft",
      return_to_origin: false,
      notes: `Dyed fabric back from dye job ${runId}: ${plan.return_quantity} m ${dye.target_color}.`,
      metadata: { kind: "material", dye_job_return: true, dye_job_run_id: runId },
    })
    return_transfer_id = (Array.isArray(row) ? row[0] : row)?.id ?? null
  }

  const now = new Date().toISOString()
  await writeDyeRecord(container, fresh, {
    ...base,
    settled_at: now,
    metres_received: plan.consume,
    metres_out: plan.stock,
    return_transfer_id,
    settle_problem: null,
    check: { status: "awaiting", history: base.check?.history ?? [] },
  })
  await alertDesk(
    container,
    "Dye job done: check the fabric",
    `Run ${runId}: ${fmtNum(plan.consume)} m went in, ${fmtNum(plan.stock)} m ${dye.target_color} came out. ` +
      `Check colour and shrinkage, then record the check; the dyer's ₹${fmtNum(dye.pay)} waits for it.`,
    runId,
    "dye_job_awaiting_check"
  )
  return { settled: true, consume: plan.consume, stock: plan.stock, return_transfer_id }
}

/**
 * Staff record the check on the dyed fabric. Pass releases the dyer's payout;
 * fail holds it (and tells the dyer), and a later pass releases it.
 */
export async function recordDyeJobCheck(
  container: any,
  runId: string,
  input: { result: "pass" | "fail"; note?: string | null; by?: string | null }
) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  if (!run || !isDyeJobRun(run)) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Dye job ${runId} not found.`)
  const dye: DyeJobRecord = run.metadata.dye_job
  if (!dye.settled_at) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The dyed fabric has not been counted in yet; check it once the dyer has completed the job."
    )
  }
  const note = String(input.note ?? "").trim()
  if (input.result === "fail" && !note) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say what is wrong with the fabric; the dyer is told.")
  }
  const at = new Date().toISOString()
  const entry = { status: input.result === "pass" ? "passed" : "failed", at, note: note || null, by: input.by ?? null }
  const history = [...(dye.check?.history ?? []), entry]
  const next: DyeJobRecord = { ...dye, check: { ...(entry as any), history } }
  await writeDyeRecord(container, run, next)

  if (input.result === "fail" && run.partner_id) {
    const base = (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")
    await sendPartnerText(container, {
      partner_id: run.partner_id,
      context_type: "dye_job_check_failed",
      context_id: `${runId}:${history.length}`,
      compose: ({ greet_name }) =>
        `Namaste ${greet_name}, the ${dye.target_color} fabric from your dye job did not pass the check: ${note}. ` +
        `Please redye it; payment is made once it passes. ${base}/production-runs/${runId}`,
    }).catch(() => undefined)
  }
  return { production_run_id: runId, check: next.check }
}

/** Read model for admin + MCP. */
export async function getDyeJob(container: any, runId: string) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  if (!run || !isDyeJobRun(run)) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Dye job ${runId} not found.`)
  const [partner] = run.partner_id
    ? await container
        .resolve(PARTNER_MODULE)
        .listPartners({ id: run.partner_id }, { select: ["id", "name"], take: 1 })
        .catch(() => [])
    : []
  return {
    production_run_id: run.id,
    status: run.status,
    partner_id: run.partner_id,
    partner_name: partner?.name ?? null,
    created_at: run.created_at ?? null,
    produced_quantity: run.produced_quantity ?? null,
    title: run.snapshot?.title ?? null,
    notes: run.metadata.dye_job?.notes ?? null,
    draft: isDyeJobDraftRecord(run.metadata.dye_job),
    dye_job: run.metadata.dye_job as DyeJobRecord | DyeJobDraftRecord,
  }
}

export async function listDyeJobs(container: any, filters: { partner_id?: string; status?: string } = {}) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const rows: any[] = await runs.listProductionRuns(
    { role: DYE_JOB_ROLE, ...(filters.partner_id ? { partner_id: filters.partner_id } : {}), ...(filters.status ? { status: filters.status } : {}) },
    { order: { created_at: "DESC" }, take: 100 }
  )
  const jobs = rows.filter(isDyeJobRun)

  // The admin list reads in names, not ids: one lookup for every dyer shown.
  const partnerIds = [...new Set(jobs.map((r) => r.partner_id).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (partnerIds.length) {
    const partners: any[] = await container
      .resolve(PARTNER_MODULE)
      .listPartners({ id: partnerIds }, { select: ["id", "name"] })
      .catch(() => [])
    for (const p of partners) names.set(p.id, p.name)
  }

  return jobs.map((r) => {
    const raw = r.metadata.dye_job
    const draft = isDyeJobDraftRecord(raw)
    // A draft has no colour, dyer or pay yet; read those as empty, not as 0.
    const dye: Partial<DyeJobRecord> = draft ? { metres_sent: raw.metres_sent } : raw
    return {
      production_run_id: r.id,
      status: r.status,
      draft,
      partner_id: r.partner_id,
      partner_name: (r.partner_id && names.get(r.partner_id)) || null,
      title: r.snapshot?.title ?? null,
      target_color: dye.target_color ?? null,
      metres_sent: dye.metres_sent ?? null,
      metres_received: dye.metres_received ?? null,
      metres_out: dye.metres_out ?? null,
      pay: draft ? null : (dye.pay ?? null),
      check: dye.check?.status ?? null,
      payout_hold: draft ? null : dyePayoutHold(dye as DyeJobRecord),
      settled_at: dye.settled_at ?? null,
      settling: (dye as any).settling === true,
      settle_problem: dye.settle_problem ?? null,
      created_at: r.created_at ?? null,
    }
  })
}
