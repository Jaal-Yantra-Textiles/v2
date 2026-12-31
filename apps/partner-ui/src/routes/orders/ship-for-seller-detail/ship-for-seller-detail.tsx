import { Button, Container, Heading, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"

import { WorkMessages } from "../../../components/work-messages"
import { TwoColumnPageSkeleton } from "../../../components/common/skeleton"
import { TwoColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import {
  SupplierShipment,
  fetchSupplierLabel,
  useAcceptSupplierShipment,
  useDeclineSupplierShipment,
  useSupplierShipment,
} from "../../../hooks/api/dropship-shipments"
import { carrierLabel } from "../../../lib/carrier-label"
import { ShipmentStatusBadge, countryName, formatShipDate } from "./status-badge"

/**
 * One drop-ship order, supplier's view (#2732). The retail order page's
 * two-column layout, fed only by the supplier API (no prices, no payment).
 *
 * Actions, in order: Accept order → Create shipment (drawer: courier, weight,
 * box) → Open label / Track.
 */
export const ShipForSellerDetail = () => {
  const { getWidgets } = useExtension()
  const { orderId = "" } = useParams()
  const { shipment, isPending, isError, error } = useSupplierShipment(orderId)
  if (isError) throw error

  if (isPending || !shipment) {
    return <TwoColumnPageSkeleton mainSections={3} sidebarSections={2} showMetadata={false} />
  }

  return (
    <TwoColumnPage
      widgets={{
        before: getWidgets("ship-for-sellers.details.before" as any),
        after: getWidgets("ship-for-sellers.details.after" as any),
        sideBefore: getWidgets("ship-for-sellers.details.side.before" as any),
        sideAfter: getWidgets("ship-for-sellers.details.side.after" as any),
      }}
      data={shipment}
    >
      <TwoColumnPage.Main>
        <GeneralSection s={shipment} />
        <ItemsSection s={shipment} />
        {/* A producer's stock order. A customer's order has nobody to write to. */}
        {orderId.startsWith("order_") ? null : <StockOrderMessages orderId={orderId} />}
        <ActivitySection s={shipment} />
      </TwoColumnPage.Main>
      <TwoColumnPage.Sidebar>
        {shipment.pay && <PaySection pay={shipment.pay} />}
        <ShipToSection s={shipment} />
        <CollectedFromSection s={shipment} />
        {shipment.shipment?.awb && <CourierSection s={shipment} />}
      </TwoColumnPage.Sidebar>
    </TwoColumnPage>
  )
}

const StockOrderMessages = ({ orderId }: { orderId: string }) => (
  <WorkMessages
    about={{ about_type: "maker_order", about_id: orderId }}
    className="bg-ui-bg-base shadow-elevation-card-rest rounded-lg px-6 py-4"
  />
)

/** PURE: the order as the maker names it. An order from a seller's own server carries the seller's number. */
export const shipmentHeading = (s: Pick<SupplierShipment, "display_id" | "display_ref">) =>
  s.display_id ? `Order #${s.display_id}` : s.display_ref ? `Order ${s.display_ref}` : "Order"

const rupees = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n)

/** #3062 — what the maker is paid for an order from a seller's own server, and who pays it. */
const PaySection = ({ pay }: { pay: NonNullable<SupplierShipment["pay"]> }) => (
  <Container className="divide-y p-0">
    <div className="px-6 py-4">
      <Heading level="h2">Your payment</Heading>
    </div>
    <Row label="For this order" value={rupees(pay.amount)} />
    <Row label="Paid by" value={pay.paid_by === "jyt" ? "JYT, after the parcel is picked up" : "The seller, directly to you"} />
    {pay.note && (
      <div className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">{pay.note}</Text>
      </div>
    )}
  </Container>
)

const GeneralSection = ({ s }: { s: SupplierShipment }) => (
  <Container className="divide-y p-0">
    <div className="flex flex-col gap-y-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-y-1">
        <div className="flex items-center gap-x-2">
          <Heading>{shipmentHeading(s)}</Heading>
          <ShipmentStatusBadge status={s.status} />
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {s.seller_name ? `Sold by ${s.seller_name} · ` : ""}
          {formatShipDate(s.created_at)}
        </Text>
      </div>
      <Actions s={s} />
    </div>
    {s.blocked_reason && (
      <div className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">{s.blocked_reason}</Text>
      </div>
    )}
    {s.status === "new" && !s.blocked_reason && (
      <div className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          Accept the order to tell the seller you will pack it. Then create the shipment to book the courier.
        </Text>
      </div>
    )}
  </Container>
)

/**
 * "I can't take this order" — before a label only. The seller reads the
 * reason and gets the order back; nothing is refunded on its own.
 */
const DeclineBox = ({ s }: { s: SupplierShipment }) => {
  const decline = useDeclineSupplierShipment(s.order_id)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  if (s.status !== "new" && s.status !== "accepted") return null
  if (!open) {
    return (
      <Button size="small" variant="transparent" className="w-full sm:w-auto" onClick={() => setOpen(true)}>
        I can't take this order
      </Button>
    )
  }
  return (
    <div className="flex w-full flex-col gap-2">
      <Text size="small" className="text-ui-fg-subtle">
        Tell the seller why. The order goes back to them, and it leaves your list.
      </Text>
      <Textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. Out of indigo until next month"
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          size="small"
          variant="danger"
          disabled={reason.trim().length < 3}
          isLoading={decline.isPending}
          onClick={() =>
            decline.mutate(reason.trim(), {
              onSuccess: () => {
                toast.success("Declined. The seller has been told.")
                navigate("..")
              },
              onError: (e) => toast.error(e.message),
            })
          }
        >
          Decline order
        </Button>
        <Button size="small" variant="secondary" onClick={() => setOpen(false)}>
          Keep it
        </Button>
      </div>
    </div>
  )
}

/** Primary actions as buttons (full width on a phone), one step at a time. */
const Actions = ({ s }: { s: SupplierShipment }) => {
  const accept = useAcceptSupplierShipment(s.order_id)
  const cls = "w-full sm:w-auto"

  if (s.can_accept) {
    return (
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          size="small"
          className={cls}
          isLoading={accept.isPending}
          onClick={() =>
            accept.mutate(undefined, {
              onSuccess: () => toast.success("Order accepted. Create the shipment when it is packed."),
              onError: (e) => toast.error(e.message),
            })
          }
        >
          Accept order
        </Button>
        <DeclineBox s={s} />
      </div>
    )
  }
  if (s.can_book) {
    return (
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button size="small" className={cls} asChild>
          <Link to="create-shipment">Create shipment</Link>
        </Button>
        <DeclineBox s={s} />
      </div>
    )
  }
  if (s.shipment?.awb) {
    return (
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button size="small" variant="secondary" className={cls} onClick={() => openLabel(s.order_id)}>
          Open label
        </Button>
        {s.shipment.tracking_url && (
          <Button size="small" variant="secondary" className={cls} asChild>
            <a href={s.shipment.tracking_url} target="_blank" rel="noreferrer">
              Track
            </a>
          </Button>
        )}
      </div>
    )
  }
  return null
}

const ItemsSection = ({ s }: { s: SupplierShipment }) => (
  <Container className="divide-y p-0">
    <div className="px-6 py-4">
      <Heading level="h2">Items to pack</Heading>
    </div>
    {s.items.map((i, n) => (
      <div key={n} className="flex items-center gap-x-4 px-6 py-4">
        {i.thumbnail ? (
          <img src={i.thumbnail} alt="" className="h-12 w-12 shrink-0 rounded-md border object-cover" />
        ) : (
          <div className="bg-ui-bg-component h-12 w-12 shrink-0 rounded-md border" />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <Text size="small" weight="plus" className="truncate">{i.title}</Text>
          {i.variant_title && (
            <Text size="small" className="text-ui-fg-subtle truncate">{i.variant_title}</Text>
          )}
        </div>
        <Text size="small" className="text-ui-fg-subtle shrink-0">× {i.quantity}</Text>
      </div>
    ))}
  </Container>
)

const ActivitySection = ({ s }: { s: SupplierShipment }) => {
  const steps = [
    { label: "Order placed", at: s.created_at },
    { label: "Accepted by you", at: s.accepted_at },
    { label: "Label booked", at: s.shipment?.booked_at },
    { label: "Picked up by the courier", at: s.shipment?.shipped_at },
    { label: "Delivered", at: s.shipment?.delivered_at },
  ]
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Activity</Heading>
      </div>
      <div className="flex flex-col gap-y-3 px-6 py-4">
        {steps.map((st) => (
          <div key={st.label} className="flex items-center justify-between gap-x-4">
            <div className="flex items-center gap-x-3">
              <span
                className={
                  st.at
                    ? "bg-ui-tag-green-icon h-2 w-2 rounded-full"
                    : "border-ui-border-strong h-2 w-2 rounded-full border"
                }
              />
              <Text size="small" className={st.at ? "" : "text-ui-fg-muted"}>{st.label}</Text>
            </div>
            <Text size="small" className="text-ui-fg-subtle">{formatShipDate(st.at)}</Text>
          </div>
        ))}
      </div>
    </Container>
  )
}

const Row = ({ label, value }: { label: string; value?: React.ReactNode }) => (
  <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
    <Text size="small" weight="plus" leading="compact">{label}</Text>
    <Text size="small" leading="compact" className="whitespace-pre-line">{value || "-"}</Text>
  </div>
)

const ShipToSection = ({ s }: { s: SupplierShipment }) => {
  const a = s.ship_to
  const address = [
    a.company,
    a.address_1,
    a.address_2,
    [a.city, a.postal_code].filter(Boolean).join(" "),
    a.province,
    countryName(a.country_code),
  ]
    .filter(Boolean)
    .join("\n")
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Ship to</Heading>
      </div>
      <Row label="Name" value={a.name} />
      <Row label="Phone" value={a.phone} />
      <Row label="Address" value={address} />
    </Container>
  )
}

const CollectedFromSection = ({ s }: { s: SupplierShipment }) => (
  <Container className="divide-y p-0">
    <div className="px-6 py-4">
      <Heading level="h2">Collected from</Heading>
    </div>
    <Row label="Your address" value={s.ship_from.name} />
    <Row label="Delivery" value="Prepaid — nothing is collected at the door" />
  </Container>
)

const CourierSection = ({ s }: { s: SupplierShipment }) => (
  <Container className="divide-y p-0">
    <div className="px-6 py-4">
      <Heading level="h2">Courier</Heading>
    </div>
    <Row label="Courier" value={carrierLabel(s.shipment?.carrier)} />
    <Row label="AWB" value={s.shipment?.awb} />
    <Row label="Booked" value={formatShipDate(s.shipment?.booked_at)} />
  </Container>
)

const openLabel = async (orderId: string) => {
  try {
    const label = await fetchSupplierLabel(orderId)
    if (label.label_url) {
      window.open(label.label_url, "_blank", "noopener")
      return
    }
    const raw = label.packing_slip
    const b64 = typeof raw === "string" ? raw : (raw as any)?.pdf || (raw as any)?.label
    if (typeof b64 === "string" && b64.length > 100) {
      const bytes = Uint8Array.from(atob(b64.replace(/^data:.*;base64,/, "")), (c) => c.charCodeAt(0))
      window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank", "noopener")
      return
    }
    toast.error("The courier has not made the label yet. Try again in a minute.")
  } catch (e: any) {
    toast.error(e?.message ?? "Could not fetch the label")
  }
}
