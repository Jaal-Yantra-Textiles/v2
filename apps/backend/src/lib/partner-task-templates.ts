/**
 * Partner-scoped task templates (founder 2026-12-28).
 *
 * A partner sees JYT's templates (owner NULL) plus their own, never another
 * partner's, and may create, edit and delete only their own. The same calls
 * serve the portal / partner API / partner MCP (shared stores) and the JYT
 * link (dedicated stores) — the partner is whoever is signed in or signed the
 * link token, never a field in the body.
 *
 * Single-row writes, so plain service calls (no workflow: nothing to undo
 * across records).
 */
import { MedusaError } from "@medusajs/framework/utils"

import { TASKS_MODULE } from "../modules/tasks"
import {
  JYT_QUALITY_CHECK_NAME,
  allDefaultStepNames,
  jytCheckLast,
  partnerMayUseTemplate,
  pickDefaultTemplates,
  type RunStepKind,
  type TemplateRow,
} from "./production-run-steps"

export type PartnerTemplateInput = {
  name?: string
  description?: string | null
  priority?: "low" | "medium" | "high"
  estimated_duration?: number | null
  category_id?: string | null
}

const FIELDS = [
  "id",
  "name",
  "description",
  "priority",
  "estimated_duration",
  "owner_partner_id",
  "category_id",
  "created_at",
  "updated_at",
]

const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "Task template not found")

export function viewTemplate(t: any, partnerId: string) {
  return {
    id: t.id,
    name: t.name,
    description: t.description ?? null,
    priority: t.priority ?? "medium",
    estimated_duration: t.estimated_duration ?? null,
    category: t.category ? { id: t.category.id, name: t.category.name } : null,
    owner: t.owner_partner_id ? "partner" : "jyt",
    done_by: t.done_by ?? "partner",
    editable: !!t.owner_partner_id && t.owner_partner_id === partnerId,
  }
}

/** JYT's templates and the partner's own. Never another partner's. */
export async function listPartnerTemplates(container: any, partnerId: string) {
  const svc: any = container.resolve(TASKS_MODULE)
  const [globals, own] = await Promise.all([
    svc.listTaskTemplates({ owner_partner_id: null }, { take: null, relations: ["category"] }),
    svc.listTaskTemplates({ owner_partner_id: partnerId }, { take: null, relations: ["category"] }),
  ])
  return [...(globals ?? []), ...(own ?? [])].map((t: any) => viewTemplate(t, partnerId))
}

/** A template this partner may READ (JYT's or theirs); another partner's is "not found". */
export async function retrievePartnerTemplate(container: any, partnerId: string, id: string) {
  const svc: any = container.resolve(TASKS_MODULE)
  const [row] = await svc.listTaskTemplates({ id }, { take: 1, relations: ["category"] })
  if (!row || !partnerMayUseTemplate(partnerId, row)) throw notFound()
  return row
}

/** A template this partner may CHANGE: only their own. JYT's own is refused, another partner's is not found. */
async function ownTemplate(container: any, partnerId: string, id: string) {
  const row = await retrievePartnerTemplate(container, partnerId, id)
  if (row.owner_partner_id !== partnerId) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This is one of JYT's templates; only your own can be changed")
  }
  return row
}

async function assertNameFree(container: any, partnerId: string, name: string, exceptId?: string) {
  const svc: any = container.resolve(TASKS_MODULE)
  const same: any[] = await svc.listTaskTemplates({ owner_partner_id: partnerId, name }, { take: null })
  if (same.some((t) => t.id !== exceptId)) {
    throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, `You already have a template called "${name}"`)
  }
}

async function assertCategory(container: any, categoryId: string | null | undefined) {
  if (!categoryId) return
  const svc: any = container.resolve(TASKS_MODULE)
  const [c] = await svc.listTaskCategories({ id: categoryId }, { take: 1 })
  if (!c) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Category not found")
}

export async function createPartnerTemplate(container: any, partnerId: string, input: PartnerTemplateInput) {
  const name = String(input.name ?? "").trim()
  if (!name) throw new MedusaError(MedusaError.Types.INVALID_DATA, "name is required")
  await assertNameFree(container, partnerId, name)
  await assertCategory(container, input.category_id)
  const svc: any = container.resolve(TASKS_MODULE)
  const created = await svc.createTaskTemplates({
    name,
    description: input.description ?? "",
    priority: input.priority ?? "medium",
    estimated_duration: input.estimated_duration ?? null,
    category_id: input.category_id ?? null,
    owner_partner_id: partnerId,
  })
  return retrievePartnerTemplate(container, partnerId, created.id)
}

export async function updatePartnerTemplate(container: any, partnerId: string, id: string, input: PartnerTemplateInput) {
  await ownTemplate(container, partnerId, id)
  const patch: Record<string, any> = { id }
  if (input.name !== undefined) {
    const name = String(input.name).trim()
    if (!name) throw new MedusaError(MedusaError.Types.INVALID_DATA, "name cannot be empty")
    await assertNameFree(container, partnerId, name, id)
    patch.name = name
  }
  if (input.description !== undefined) patch.description = input.description ?? ""
  if (input.priority !== undefined) patch.priority = input.priority
  if (input.estimated_duration !== undefined) patch.estimated_duration = input.estimated_duration
  if (input.category_id !== undefined) {
    await assertCategory(container, input.category_id)
    patch.category_id = input.category_id
  }
  const svc: any = container.resolve(TASKS_MODULE)
  await svc.updateTaskTemplates(patch)
  return retrievePartnerTemplate(container, partnerId, id)
}

/** Soft delete. Tasks already made from it keep their copy of the step. */
export async function deletePartnerTemplate(container: any, partnerId: string, id: string) {
  await ownTemplate(container, partnerId, id)
  const svc: any = container.resolve(TASKS_MODULE)
  await svc.softDeleteTaskTemplates([id])
  return { id, deleted: true }
}

/**
 * The templates a partner picked, checked and in the order given. Any id that
 * is not JYT's or theirs is refused as not found (another partner's template
 * is not revealed to exist). An empty pick is refused — "no steps" is not a
 * pick; leave it out to get the defaults.
 */
export async function resolvePartnerTemplateSelection(
  container: any,
  partnerId: string,
  ids: string[]
): Promise<TemplateRow[]> {
  const wanted = Array.from(new Set((ids ?? []).filter((i) => typeof i === "string" && i.length > 0)))
  if (!wanted.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Pick at least one step")
  const svc: any = container.resolve(TASKS_MODULE)
  const rows: any[] = await svc.listTaskTemplates({ id: wanted }, { take: null, relations: ["category"] })
  const byId = new Map(rows.filter((r) => partnerMayUseTemplate(partnerId, r)).map((r) => [String(r.id), r]))
  const missing = wanted.filter((id) => !byId.has(id))
  if (missing.length) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Task template(s) not found: ${missing.join(", ")}`)
  }
  return jytCheckLast(wanted.map((id) => byId.get(id) as TemplateRow))
}

/** JYT's own "JYT Quality Check" (Production) on this server, or null. */
export async function jytQualityCheckTemplate(container: any): Promise<TemplateRow | null> {
  const svc: any = container.resolve(TASKS_MODULE)
  const rows: any[] = await svc.listTaskTemplates(
    { name: JYT_QUALITY_CHECK_NAME, owner_partner_id: null },
    { take: null, relations: ["category"] }
  )
  return rows.find((r) => r.category?.name === "Production") ?? null
}

/** JYT's default templates for a kind of work, as on this server. */
export async function defaultTemplatesFor(container: any, kind: RunStepKind): Promise<TemplateRow[]> {
  const svc: any = container.resolve(TASKS_MODULE)
  const rows: any[] = await svc.listTaskTemplates(
    { name: allDefaultStepNames(), owner_partner_id: null },
    { take: null, relations: ["category"] }
  )
  return pickDefaultTemplates(kind, rows)
}
