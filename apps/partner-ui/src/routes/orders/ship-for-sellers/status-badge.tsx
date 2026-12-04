import { Badge } from "@medusajs/ui"

import { SupplierShipmentStatus } from "../../../hooks/api/dropship-shipments"

const LABELS: Record<SupplierShipmentStatus, { text: string; color: "orange" | "blue" | "purple" | "green" }> = {
  to_ship: { text: "To ship", color: "orange" },
  label_booked: { text: "Label booked", color: "blue" },
  shipped: { text: "Shipped", color: "purple" },
  delivered: { text: "Delivered", color: "green" },
}

export const ShipmentStatusBadge = ({ status }: { status: SupplierShipmentStatus }) => {
  const l = LABELS[status] ?? LABELS.to_ship
  return (
    <Badge size="2xsmall" color={l.color}>
      {l.text}
    </Badge>
  )
}
