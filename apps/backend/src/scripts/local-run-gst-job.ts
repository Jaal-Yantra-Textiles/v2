// LOCAL ONLY, NOT COMMITTED — #2973 runs the recheck job against the local DB.
import { ExecArgs } from "@medusajs/framework/types"
import { recheckInGstSlabJob } from "../api/admin/ops/maintenance-jobs/recheck-in-gst-slab-job"
export default async function run({ container, args }: ExecArgs) {
  if (process.env.DATABASE_URL?.includes("localhost") !== true) throw new Error("local DB only")
  const [order_id, apply] = args ?? []
  const r = await recheckInGstSlabJob.run(container, { dry_run: apply !== "apply", params: order_id ? { order_id } : {} })
  console.log("JOB " + JSON.stringify({ summary: r.summary, applied: r.applied, changes: r.changes.slice(0, 6) }, null, 1))
}
