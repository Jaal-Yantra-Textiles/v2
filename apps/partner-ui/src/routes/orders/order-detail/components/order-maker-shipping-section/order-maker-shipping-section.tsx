import { Badge, Button, Container, Heading, Text, toast } from "@medusajs/ui"
import { Link } from "react-router-dom"

import {
  type MakerHubOrder,
  type MakerShipping,
  useCheckOrderMakerShipping,
  useOrderMakerShipping,
} from "../../../../../hooks/api/maker-fulfilment"
import { useInstanceState } from "../../../../../lib/client/instance"
import { carrierLabel } from "../../../../../lib/carrier-label"

const rupees = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n)

type Shown = Extract<MakerShipping, { ships_from_maker: true }>

const STATUS: Record<MakerHubOrder["status"], string> = {
  awaiting_funds: "Waiting for your JYT balance",
  released: "With the maker",
  accepted: "Accepted by the maker",
  label_booked: "Label booked",
  shipped: "Picked up by the courier",
  delivered: "Delivered",
  canceled: "Cancelled",
}

/** PURE: the one line that says what the seller should do now, or nothing. */
export const makerShippingNotice = (s: Shown): { tone: "orange" | "red"; text: string; addMoney?: boolean } | null => {
  if (s.state === "refused") {
    return { tone: "red", text: `JYT could not take this order: ${s.last_error || "no reason given"}. Ship it yourself or ask JYT.` }
  }
  if (s.state === "pending") {
    return { tone: "orange", text: "Not sent to JYT yet. It is tried again every 10 minutes; nothing is lost." }
  }
  if (s.waiting_for_balance) {
    return {
      tone: "orange",
      text: `The maker cannot see this order yet. Your JYT balance is short by ${rupees(s.balance_needed)} for the courier.`,
      addMoney: true,
    }
  }
  if (s.pay_the_maker) {
    return { tone: "orange", text: "Pay the maker for this order. They ship once they are paid." }
  }
  if (s.fulfilment_error) {
    return { tone: "red", text: `The parcel could not be put on this order: ${s.fulfilment_error}` }
  }
  return null
}

/**
 * #3062 — where an order that a JYT maker ships stands, on the seller's order
 * page (dedicated server only). Shows nothing for an ordinary order.
 */
export const OrderMakerShippingSection = ({ orderId }: { orderId: string }) => {
  const onOwnServer = useInstanceState().status === "connected"
  const { data } = useOrderMakerShipping(orderId, onOwnServer)
  const check = useCheckOrderMakerShipping(orderId)
  const s = data?.maker_shipping
  if (!onOwnServer || !s || !s.ships_from_maker) return null
  const notice = makerShippingNotice(s)

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <Heading level="h2">Shipped by a JYT maker</Heading>
        <Button
          size="small"
          variant="secondary"
          isLoading={check.isPending}
          onClick={() => check.mutate(undefined, { onError: (e) => toast.error(e.message) })}
        >
          Check now
        </Button>
      </div>
      {notice && (
        <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-x-2">
            <Badge color={notice.tone} size="2xsmall">Action</Badge>
            <Text size="small">{notice.text}</Text>
          </div>
          {notice.addMoney && (
            <Button size="small" className="w-full sm:w-auto" asChild>
              <Link to="/settings/jyt-balance">Add money</Link>
            </Button>
          )}
        </div>
      )}
      {s.mixed && (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            Part of this order is yours to ship. The maker's parcel is not added here by itself: enter its tracking
            number on your own fulfilment.
          </Text>
        </div>
      )}
      {s.orders.map((o) => (
        <div key={o.id} className="flex flex-col gap-1 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Text size="small" weight="plus">{STATUS[o.status] ?? o.status}</Text>
          <Text size="small" className="text-ui-fg-subtle">
            {o.awb ? (
              o.tracking_url ? (
                <a href={o.tracking_url} target="_blank" rel="noreferrer" className="text-ui-fg-interactive">
                  {carrierLabel(o.carrier)} · {o.awb}
                </a>
              ) : (
                `${carrierLabel(o.carrier)} · ${o.awb}`
              )
            ) : o.maker_paid_by === "jyt" ? (
              "JYT pays the maker"
            ) : o.maker_paid_confirmed_at ? (
              "Maker paid"
            ) : (
              "You pay the maker"
            )}
          </Text>
        </div>
      ))}
    </Container>
  )
}
