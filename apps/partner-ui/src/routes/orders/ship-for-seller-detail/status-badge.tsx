import { Badge } from "@medusajs/ui"

import { SupplierShipmentStatus } from "../../../hooks/api/dropship-shipments"

const LABELS: Record<SupplierShipmentStatus, { text: string; color: "orange" | "grey" | "blue" | "purple" | "green" }> = {
  new: { text: "New — accept it", color: "orange" },
  accepted: { text: "To ship", color: "grey" },
  label_booked: { text: "Label booked", color: "blue" },
  shipped: { text: "Shipped", color: "purple" },
  delivered: { text: "Delivered", color: "green" },
}

export const ShipmentStatusBadge = ({ status }: { status: SupplierShipmentStatus }) => {
  const l = LABELS[status] ?? LABELS.new
  return (
    <Badge size="2xsmall" color={l.color}>
      {l.text}
    </Badge>
  )
}

/** "4 Dec 2026", in the viewer's locale. */
export const formatShipDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : ""

/** "India" for "in"; falls back to the code. */
export const countryName = (code?: string | null) => {
  if (!code) return ""
  try {
    return new Intl.DisplayNames(undefined, { type: "region" }).of(code.toUpperCase()) ?? code.toUpperCase()
  } catch {
    return code.toUpperCase()
  }
}
