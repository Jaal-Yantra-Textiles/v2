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
  params: [],
  run: async (container, { dry_run }) => {
    const rows = await installPartnerMessageFlows(container, dry_run)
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
