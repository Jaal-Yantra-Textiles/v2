import { MedusaError } from "@medusajs/framework/utils"

import { installPartnerMessageFlows } from "../../../../scripts/seed-partner-message-flows"
import type { MaintenanceChange, MaintenanceJob } from "./registry"

/**
 * Install the "Producer reminders: nightly" and "Partner order email" visual
 * flows from Data Plumbing, with no shell. Both are created INACTIVE: nothing
 * is sent until someone switches a flow on in the flow editor.
 */
export const installPartnerMessageFlowsJob: MaintenanceJob = {
  id: "install-partner-message-flows",
  label: "Install the producer reminders and partner order email flows",
  description:
    "Creates the visual flows 'Producer reminders: nightly' (one batch of reminders to producers a night) and 'Partner order email' (emails an inventory order to the partner it is sent to, with Confirm / Cancel / Ship buttons). Both are created INACTIVE: nothing is sent until you switch one on in the flow editor. Safe to run again: a flow that already exists is left exactly as it is.",
  params: [
    {
      name: "reminders_start_date",
      type: "string",
      required: false,
      description: "Optional. The day producer reminders start from, like 2027-01-05 (India time). Can also be set later on the flow's node. Without one the flow sends nothing.",
    },
    {
      name: "reminders_cron",
      type: "string",
      required: false,
      description: "Optional. When the nightly batch runs, as a cron in the server's time (UTC in production). Left empty: 30 15 * * * = 21:00 in India.",
    },
  ],
  run: async (container, { dry_run, params }) => {
    const start_date = String(params?.reminders_start_date ?? "").trim()
    const cron = String(params?.reminders_cron ?? "").trim()
    if (start_date && !/^\d{4}-\d{2}-\d{2}$/.test(start_date)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "reminders_start_date must be a day like 2027-01-05")
    }
    // One fixed minute and hour, every day: this flow is "once a night".
    if (cron && !/^([0-5]?\d) ([01]?\d|2[0-3]) \* \* \*$/.test(cron)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "reminders_cron must be one time a day, like 30 15 * * *")
    }
    const rows = await installPartnerMessageFlows(container, dry_run, { start_date, cron })
    const changes: MaintenanceChange[] = rows
      .filter((r) => r.created)
      .map((r) => ({ entity: "visual_flow", id: r.id ?? "(new)", field: "created", after: { name: r.name, status: "inactive" } }))
    const lines = rows.map((r) =>
      r.created ? `${dry_run ? "would create" : "created"} "${r.name}" (inactive)` : `"${r.name}" already installed (${r.id})`
    )
    return {
      job_id: installPartnerMessageFlowsJob.id,
      dry_run,
      applied: !dry_run && changes.length > 0,
      summary: `${lines.join("; ")}.${changes.length ? " Flows are inactive until switched on in the editor." : ""}`,
      changes,
    }
  },
}
