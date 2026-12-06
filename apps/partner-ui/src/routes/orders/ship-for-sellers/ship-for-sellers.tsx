import { Container, Heading, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"

import { SingleColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import { SupplierShipment, useSupplierShipments } from "../../../hooks/api/dropship-shipments"
import { ShipmentStatusBadge } from "./status-badge"

/**
 * Orders → Ship for sellers (#2732).
 *
 * Orders another partner sold on their store that this partner packs and ships
 * straight to the buyer. Only what to pack and where it goes; no prices.
 */
export const ShipForSellers = () => {
  const { getWidgets } = useExtension()
  const { shipments, isPending, isError, error } = useSupplierShipments()
  if (isError) throw error

  return (
    <SingleColumnPage widgets={{
        before: getWidgets("ship-for-sellers.list.before" as any),
        after: getWidgets("ship-for-sellers.list.after" as any),
      }}>
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading>Ship for sellers</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Orders other sellers on JYT made for your products. Pack each one, book the courier label here, and the
            courier collects it from you and delivers it to the buyer.
          </Text>
        </div>
        {isPending ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
          </div>
        ) : !shipments.length ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">Nothing to ship right now.</Text>
          </div>
        ) : (
          shipments.map((s) => <Row key={s.order_id} s={s} />)
        )}
      </Container>
    </SingleColumnPage>
  )
}

const Row = ({ s }: { s: SupplierShipment }) => (
  <Link
    to={`/orders/ship-for-sellers/${s.order_id}`}
    className="flex items-center justify-between gap-x-4 px-6 py-4 hover:bg-ui-bg-base-hover"
  >
    <div className="flex min-w-0 flex-col gap-y-1">
      <div className="flex items-center gap-x-2">
        <Text size="small" weight="plus">
          {s.display_id ? `Order #${s.display_id}` : "Order"}
          {s.seller_name ? ` · for ${s.seller_name}` : ""}
        </Text>
        <ShipmentStatusBadge status={s.status} />
      </div>
      <Text size="small" className="truncate text-ui-fg-subtle">
        {s.items.map((i) => `${i.quantity} × ${i.title}`).join(", ")}
      </Text>
    </div>
    <Text size="small" className="shrink-0 text-ui-fg-subtle">
      {[s.ship_to.city, s.ship_to.postal_code].filter(Boolean).join(" ")}
    </Text>
  </Link>
)
