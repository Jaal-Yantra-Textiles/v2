/**
 * The no-sign-in order page a partner opens from the order email
 * (`/order-link/:token`). Pure pieces, so they are tested without a browser.
 */
export const ORDER_LINK_ACTIONS = ["confirm", "cancel", "ship"] as const
export type OrderLinkAction = (typeof ORDER_LINK_ACTIONS)[number]

export type OrderLinkOrder = {
  ref: string
  status: string
  is_sample: boolean
  lines: { title: string; amount: string }[]
  total: string | null
  place: string | null
  shipments: { carrier: string; tracking_number: string }[]
  cancellation_reason: string | null
  can: Record<OrderLinkAction, boolean>
}

export type OrderLinkView = {
  state: "live" | "expired" | "revoked" | "gone"
  expires_at: string | null
  order: OrderLinkOrder | null
}

/**
 * Which choice the page opens on. The email's buttons carry `?action=`; it
 * only chooses what is SHOWN. Nothing is sent until the partner presses the
 * button on the page: mail scanners open every link in an email.
 */
export const actionFromQuery = (search: string): OrderLinkAction | null => {
  const v = new URLSearchParams(search).get("action")
  return (ORDER_LINK_ACTIONS as readonly string[]).includes(v ?? "") ? (v as OrderLinkAction) : null
}

/** The order's state in the partner's words. */
export const orderLinkStatus = (status: string): { label: string; color: "orange" | "green" | "blue" | "red" | "grey" } => {
  switch (status) {
    case "Pending":
      return { label: "Waiting for you to confirm", color: "orange" }
    case "Processing":
    case "Ready for Delivery":
      return { label: "Confirmed", color: "green" }
    case "Shipped":
      return { label: "Sent", color: "blue" }
    case "Partial":
      return { label: "Partly delivered", color: "blue" }
    case "Delivered":
      return { label: "Delivered", color: "green" }
    case "Cancelled":
      return { label: "Cancelled", color: "red" }
    default:
      return { label: status, color: "grey" }
  }
}

/** Why a choice is closed, or null when it is open. */
export const orderLinkClosedWhy = (action: OrderLinkAction, order: Pick<OrderLinkOrder, "status" | "can">): string | null => {
  if (order.can[action]) return null
  if (order.status === "Cancelled") return "This order is cancelled."
  if (action === "confirm") return "This order is already confirmed."
  if (action === "cancel") return "This order is already confirmed, so it cannot be cancelled here. Reply to the email and we will help."
  return order.status === "Pending" ? "Please confirm the order first." : "This order has already been delivered."
}
