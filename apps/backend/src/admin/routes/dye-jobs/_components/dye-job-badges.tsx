import { StatusBadge } from "@medusajs/ui"

/** Amounts are stored as rupees (660 = ₹660), never paise. */
export const formatInr = (n: number | null | undefined) =>
  n == null ? "—" : `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

export const formatMetres = (n: number | null | undefined) =>
  n == null ? "—" : `${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })} m`

type StatusLike = { status: string; settled_at: string | null | undefined; settle_problem?: string | null; settling?: boolean }

/**
 * One badge for where the job stands. A completed run whose stock swap did not
 * happen is NOT "Done": the dyed metres are not on the books yet.
 */
export const DyeJobStatusBadge = ({ job }: { job: StatusLike }) => {
  if (job.status === "draft") return <StatusBadge color="grey">Draft</StatusBadge>
  if (job.status === "cancelled") return <StatusBadge color="grey">Cancelled</StatusBadge>
  if (job.status === "completed") {
    if (job.settled_at) return <StatusBadge color="green">Done</StatusBadge>
    if (job.settling) return <StatusBadge color="red">Stock swap stuck</StatusBadge>
    if (job.settle_problem) return <StatusBadge color="red">Stock not swapped</StatusBadge>
    return <StatusBadge color="orange">Swapping stock</StatusBadge>
  }
  if (job.status === "in_progress") return <StatusBadge color="blue">Dyeing</StatusBadge>
  if (job.status === "sent_to_partner") return <StatusBadge color="blue">With the dyer</StatusBadge>
  return <StatusBadge color="grey">{job.status.replace(/_/g, " ")}</StatusBadge>
}
