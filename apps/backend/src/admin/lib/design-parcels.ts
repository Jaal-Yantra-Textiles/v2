/** A design's parcel as `GET /admin/designs/:id/parcels` sends it. */
export type DesignParcel = {
  step_id: string
  phase: string
  step: string
  step_state: string
  carrier: string | null
  tracking_number: string | null
  tracking_url: string | null
  state: string
  tracking_available: boolean
  waiting_for_jyt: boolean
  sent_at: string | null
  arrived_at: string | null
}

const WHAT: Record<string, string> = {
  fabric_courier: "Fabric to the maker",
  sample_courier: "Sample",
  stage_courier: "Pieces to the next maker",
  courier: "Finished pieces",
}
const PHASE: Record<string, string> = { sample: "sample", full: "full order" }
const WHERE: Record<string, string> = {
  not_sent: "Not sent yet",
  sent: "Sent",
  on_the_way: "On the way",
  out_for_delivery: "Out for delivery",
  delivered_not_counted: "Delivered, not counted in yet",
  received: "Received",
  lost: "Lost on the way",
}

/** PURE: what one row of the Parcels section says. The same words the producer reads. */
export const describeDesignParcel = (p: DesignParcel): { what: string; number: string | null; href: string | null; where: string; color: "green" | "orange" | "blue" | "grey" | "red" } => {
  const over = p.state === "received" || p.state === "lost"
  const where =
    p.waiting_for_jyt && !over
      ? "Waiting for JYT to book"
      : p.tracking_number && !p.tracking_available && !over
        ? "Tracking not available yet"
        : WHERE[p.state] ?? p.state
  const what = [WHAT[p.step] ?? "Parcel", PHASE[p.phase] ? `(${PHASE[p.phase]})` : null].filter(Boolean).join(" ")
  return {
    what,
    number: p.tracking_number ? [p.carrier, p.tracking_number].filter(Boolean).join(" ") : p.carrier,
    href: p.tracking_number && p.tracking_url?.startsWith("https://") ? p.tracking_url : null,
    where,
    color: p.state === "received" ? "green" : p.state === "lost" ? "red" : p.waiting_for_jyt ? "orange" : p.state === "not_sent" ? "grey" : "blue",
  }
}
