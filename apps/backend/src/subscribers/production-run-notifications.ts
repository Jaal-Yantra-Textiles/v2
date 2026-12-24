import { Modules, ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { resolveRunNoticeContext, runNoticeData } from "../lib/run-notice-context"
import { networkOnly } from "../lib/instance-profile"

/**
 * Sends admin feed notifications when production run milestones are reached.
 * Listens to events emitted by the production run action endpoints.
 */
async function productionRunNotificationHandler({
  event,
  container,
}: SubscriberArgs<{
  id: string
  production_run_id?: string
  partner_id?: string
  design_id?: string
  status?: string
  action?: string
  notes?: string
}>) {
  const data = event.data
  if (!data) return

  const runId = data.production_run_id || data.id
  if (!runId) return

  const action = data.action || event.name?.split(".").pop() || "unknown"
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  // Names + link, not a bare run id (2026-12-19): see run-notice-context.ts.
  const ctx = await resolveRunNoticeContext(container, runId, {
    design_id: data.design_id,
    partner_id: data.partner_id,
  })
  const who = ctx.partnerName ?? "The partner"
  const what = `${ctx.designName ?? `run ${runId}`}${
    ctx.quantity != null ? ` (${ctx.quantity} pcs)` : ""
  }`
  const notes = (label: string) =>
    data.notes?.trim() ? `\n${label}: "${data.notes.trim()}"` : ""

  let title = "Production run update"
  let description = `${ctx.label}: ${action}.`

  switch (action) {
    case "accepted":
      title = `Run accepted: ${ctx.designName ?? runId}`
      description = `${who} accepted ${what}. Work can begin.`
      break
    case "started":
      title = `Run started: ${ctx.designName ?? runId}`
      description = `${who} started work on ${what}.`
      break
    case "finished":
      title = `Run finished, review it: ${ctx.designName ?? runId}`
      description = `${who} marked ${what} as finished. The design moved to Revision for your review.${notes("Partner's note")}`
      break
    case "completed":
      title = `Run completed: ${ctx.designName ?? runId}`
      description = `${who} completed ${what}.${notes("Note")}`
      break
    case "cancelled":
      title = `Run cancelled: ${ctx.designName ?? runId}`
      description = `${what} with ${ctx.partnerName ?? "its partner"} was cancelled.${notes("Reason")}`
      break
  }

  try {
    const notificationService = container.resolve(Modules.NOTIFICATION) as any
    await notificationService.createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      data: runNoticeData(ctx, title, description),
    })
  } catch (e: any) {
    logger.error(`[production-run-notifications] Failed to send notification: ${e.message}`)
  }
}

export const config: SubscriberConfig = {
  event: [
    "production_run.accepted",
    "production_run.started",
    "production_run.finished",
    "production_run.completed",
    "production_run.cancelled",
  ],
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(productionRunNotificationHandler)
