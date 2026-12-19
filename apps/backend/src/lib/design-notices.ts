/**
 * Customer emails about designs, batched per customer (founder 2026-12-05:
 * "Sreeni got two emails — batch into a single email if one customer has in
 * one order like 5 designs").
 *
 * The design subscribers QUEUE a `design_notice` row; `flushDesignNotices`
 * (run every minute by jobs/flush-design-notices.ts) sends ONE email per
 * (customer, kind) once that group has been quiet for `quietMs`:
 *  - one design  → exactly the email it always was (same template, same data);
 *  - several     → one email; `design_name` names them all ("Blazer, Shirts and
 *    Rajai"), plus `designs` [{name,url,status}] and `design_count` for
 *    templates that want to list them.
 * A group is claimed (sent_at stamped) BEFORE sending, so two overlapping job
 * runs cannot send it twice; a failed send is released for the next run.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import designCustomerLink from "../links/design-customer-link"
import { DESIGN_MODULE } from "../modules/designs"
import {
  sendDesignAssignedEmailWorkflow,
  sendDesignStatusUpdateEmailWorkflow,
} from "../workflows/email"
import { chooseWelcomeTemplate } from "./returning-design-customer"
import { loadProductionNoticeDetails, type ProductionNoticeKind } from "./production-notice-details"

export type DesignNoticeKind = "assigned" | "production_started" | "production_completed"

export const NOTICE_KINDS: Record<DesignNoticeKind, { templateKey: string; designStatus: string }> = {
  assigned: { templateKey: "design-assigned", designStatus: "" },
  production_started: { templateKey: "design-production-started", designStatus: "In Production" },
  production_completed: { templateKey: "design-production-completed", designStatus: "Production Complete" },
}

/** How long a customer's group must be quiet before it is sent. */
export const DEFAULT_QUIET_MS = 60_000

export type NoticeRow = {
  id: string
  customer_id: string
  kind: string
  design_id: string
  design_name: string
  design_url?: string | null
  design_status?: string | null
  payload?: Record<string, any> | null
  created_at: string | Date
}

/** "A" · "A and B" · "A, B and C" · "A, B, C and 2 more". Duplicates collapse. */
export const joinDesignNames = (names: string[], max = 3): string => {
  const unique = [...new Set(names.map((n) => String(n || "").trim()).filter(Boolean))]
  if (unique.length <= 1) return unique[0] ?? ""
  if (unique.length <= max) return `${unique.slice(0, -1).join(", ")} and ${unique[unique.length - 1]}`
  return `${unique.slice(0, max).join(", ")} and ${unique.length - max} more`
}

/**
 * PURE. Groups unsent rows by (customer, kind) and returns the groups that are
 * ready: the NEWEST row is at least `quietMs` old, so a burst (an order's five
 * designs dispatched one after another) is still collecting while it lasts.
 * One row per design per group — a design notified twice in a burst is one line.
 */
export const readyNoticeGroups = (rows: NoticeRow[], now: Date, quietMs = DEFAULT_QUIET_MS) => {
  const groups = new Map<string, NoticeRow[]>()
  for (const r of rows) {
    const key = `${r.customer_id}::${r.kind}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  const ready: Array<{ customer_id: string; kind: string; rows: NoticeRow[]; designs: NoticeRow[] }> = []
  for (const [key, list] of groups) {
    const newest = Math.max(...list.map((r) => new Date(r.created_at).getTime()))
    if (now.getTime() - newest < quietMs) continue
    const [customer_id, kind] = key.split("::")
    const sorted = [...list].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )
    const seen = new Set<string>()
    const designs = sorted.filter((r) => (seen.has(r.design_id) ? false : (seen.add(r.design_id), true)))
    ready.push({ customer_id, kind, rows: sorted, designs })
  }
  return ready
}

/** Queue one notice. Silent no-op (logged) when the design has no customer. */
export async function queueDesignNotice(
  container: any,
  input: {
    kind: DesignNoticeKind
    design_id: string
    design_name: string
    design_url?: string | null
    design_status?: string | null
    customer_id?: string | null
    payload?: Record<string, any>
  }
): Promise<{ queued: boolean; customer_id: string | null }> {
  let customerId = input.customer_id ?? null
  if (!customerId) {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: designCustomerLink.entryPoint,
      fields: ["customer_id"],
      filters: { design_id: input.design_id },
    })
    customerId = (data || []).map((r: any) => r.customer_id).find(Boolean) ?? null
  }
  if (!customerId) return { queued: false, customer_id: null }

  const service: any = container.resolve(DESIGN_MODULE)
  await service.createDesignNotices({
    customer_id: customerId,
    kind: input.kind,
    design_id: input.design_id,
    design_name: input.design_name,
    design_url: input.design_url ?? null,
    design_status: input.design_status ?? null,
    payload: input.payload ?? null,
  })
  return { queued: true, customer_id: customerId }
}

export async function flushDesignNotices(
  container: any,
  opts: { now?: Date; quietMs?: number } = {}
): Promise<{ groups: number; emails: number; designs: number; failed: number }> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const service: any = container.resolve(DESIGN_MODULE)
  const now = opts.now ?? new Date()

  const rows: NoticeRow[] = await service.listDesignNotices(
    { sent_at: null },
    { take: 2000, order: { created_at: "ASC" } }
  )
  const ready = readyNoticeGroups(rows, now, opts.quietMs ?? DEFAULT_QUIET_MS)

  let emails = 0
  let designs = 0
  let failed = 0
  for (const group of ready) {
    const kind = group.kind as DesignNoticeKind
    const cfg = NOTICE_KINDS[kind]
    const ids = group.rows.map((r) => r.id)
    const batchId = `${group.customer_id}:${kind}:${now.getTime()}`
    if (!cfg) {
      await service.updateDesignNotices(ids.map((id) => ({ id, sent_at: now, batch_id: `${batchId}:unknown-kind` })))
      continue
    }
    // Claim first: an overlapping run sees sent_at and leaves the group alone.
    await service.updateDesignNotices(ids.map((id) => ({ id, sent_at: now, batch_id: batchId })))
    try {
      const first = group.designs[0]
      const many = group.designs.length > 1
      const designName = many ? joinDesignNames(group.designs.map((d) => d.design_name)) : first.design_name
      const designUrl = many ? undefined : first.design_url ?? undefined
      const list = group.designs.map((d) => ({ name: d.design_name, url: d.design_url ?? null, status: d.design_status ?? null }))

      if (kind === "assigned") {
        // Someone who already had the "how it works" welcome gets the short
        // "welcome back" instead (founder 2026-12-20).
        const templateKey = await chooseWelcomeTemplate(container, {
          customerId: group.customer_id,
          excludeNoticeIds: ids,
        })
        await sendDesignAssignedEmailWorkflow(container).run({
          input: {
            templateKey,
            customerId: group.customer_id,
            designName,
            designUrl,
            designStatus: many ? undefined : first.design_status ?? undefined,
          },
        })
      } else {
        await sendDesignStatusUpdateEmailWorkflow(container).run({
          input: {
            designId: first.design_id,
            designName,
            templateKey: cfg.templateKey,
            designStatus: cfg.designStatus,
            designUrl,
            extraData: {
              // Run facts (order, quantity, stages, dates, next steps) for a
              // one-design email; a batch of several keeps the plain list.
              ...(many
                ? {}
                : await loadProductionNoticeDetails(
                    container,
                    kind as ProductionNoticeKind,
                    (first.payload as any)?.production_run_id
                  )),
              ...(many ? {} : first.payload ?? {}),
              designs: list,
              design_count: list.length,
            },
          },
        })
      }
      emails++
      designs += group.designs.length
    } catch (e: any) {
      failed++
      await service
        .updateDesignNotices(ids.map((id) => ({ id, sent_at: null, batch_id: null })))
        .catch(() => undefined)
      logger.warn(
        `[design-notices] ${kind} email to customer ${group.customer_id} (${group.designs.length} design(s)) failed, will retry: ${e?.message || e}`
      )
    }
  }
  return { groups: ready.length, emails, designs, failed }
}
