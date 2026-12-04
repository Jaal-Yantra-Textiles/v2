import { Button, Container, Heading, Input, Label, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useParams } from "react-router-dom"

import { SingleColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import {
  SupplierShipment,
  fetchSupplierLabel,
  useBookSupplierLabel,
  useSupplierShipment,
} from "../../../hooks/api/dropship-shipments"
import { ShipmentStatusBadge } from "../ship-for-sellers/status-badge"

/** Carriers a supplier can book from their own address (domestic, prepaid). */
const CARRIERS = [
  { value: "dtdc", label: "DTDC" },
  { value: "delhivery", label: "Delhivery" },
  { value: "shiprocket", label: "Shiprocket" },
  { value: "bluedart", label: "Blue Dart" },
]

/**
 * One drop-ship order, supplier's view (#2732): what to pack, where it goes,
 * and the label. Booking needs the packed parcel's real weight — without it the
 * courier prices it as 500 g.
 */
export const ShipForSellerDetail = () => {
  const { getWidgets } = useExtension()
  const { orderId = "" } = useParams()
  const { shipment, isPending, isError, error } = useSupplierShipment(orderId)
  if (isError) throw error

  return (
    <SingleColumnPage
      widgets={{
        before: getWidgets("ship-for-sellers.details.before" as any),
        after: getWidgets("ship-for-sellers.details.after" as any),
      }}
    >
      <Container className="divide-y p-0">
        {isPending || !shipment ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-y-1 px-6 py-4">
              <div className="flex items-center gap-x-2">
                <Heading>{shipment.display_id ? `Order #${shipment.display_id}` : "Order"}</Heading>
                <ShipmentStatusBadge status={shipment.status} />
              </div>
              <Text size="small" className="text-ui-fg-subtle">
                {shipment.seller_name ? `Sold by ${shipment.seller_name} · ` : ""}
                {new Date(shipment.created_at).toLocaleDateString()}
              </Text>
            </div>
            <Items s={shipment} />
            <Addresses s={shipment} />
            {shipment.shipment?.awb ? (
              <BookedLabel s={shipment} />
            ) : shipment.can_book ? (
              <BookLabelForm s={shipment} />
            ) : (
              <div className="px-6 py-4">
                <Text size="small" className="text-ui-fg-subtle">{shipment.blocked_reason}</Text>
              </div>
            )}
          </>
        )}
      </Container>
    </SingleColumnPage>
  )
}

const Items = ({ s }: { s: SupplierShipment }) => (
  <div className="flex flex-col gap-y-2 px-6 py-4">
    <Text size="small" weight="plus">Pack</Text>
    {s.items.map((i, n) => (
      <div key={n} className="flex items-center gap-x-3">
        {i.thumbnail && <img src={i.thumbnail} alt="" className="h-10 w-10 rounded-md border object-cover" />}
        <Text size="small">
          {i.quantity} × {i.title}
          {i.variant_title ? ` · ${i.variant_title}` : ""}
        </Text>
      </div>
    ))}
  </div>
)

const Addresses = ({ s }: { s: SupplierShipment }) => {
  const a = s.ship_to
  const lines = [
    a.name,
    a.company,
    a.address_1,
    a.address_2,
    [a.city, a.province, a.postal_code].filter(Boolean).join(", "),
    a.country_code?.toUpperCase(),
    a.phone,
  ].filter(Boolean)
  return (
    <div className="grid grid-cols-1 gap-4 px-6 py-4 sm:grid-cols-2">
      <div className="flex flex-col gap-y-1">
        <Text size="small" weight="plus">Ship to</Text>
        {lines.map((l, n) => (
          <Text key={n} size="small" className="text-ui-fg-subtle">{l}</Text>
        ))}
      </div>
      <div className="flex flex-col gap-y-1">
        <Text size="small" weight="plus">Collected from</Text>
        <Text size="small" className="text-ui-fg-subtle">{s.ship_from.name}</Text>
      </div>
    </div>
  )
}

const num = (v: string) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

const BookLabelForm = ({ s }: { s: SupplierShipment }) => {
  const [carrier, setCarrier] = useState("dtdc")
  const [weight, setWeight] = useState("")
  const [length, setLength] = useState("")
  const [width, setWidth] = useState("")
  const [height, setHeight] = useState("")
  const book = useBookSupplierLabel(s.order_id)

  const weightGrams = num(weight)
  const l = num(length)
  const w = num(width)
  const h = num(height)
  const partialBox = [l, w, h].some(Boolean) && ![l, w, h].every(Boolean)

  const submit = () => {
    if (!weightGrams) return
    book.mutate(
      { carrier, weight_grams: weightGrams, dimensions_cm: l && w && h ? { length: l, width: w, height: h } : undefined },
      {
        onSuccess: ({ shipment }) =>
          toast.success(shipment.shipment?.awb ? `Label booked — AWB ${shipment.shipment.awb}` : "Label booked"),
        onError: (e) => toast.error(e.message),
      }
    )
  }

  return (
    <div className="flex flex-col gap-y-3 px-6 py-4">
      <div>
        <Text size="small" weight="plus">Book the courier label</Text>
        <Text size="small" className="text-ui-fg-subtle">
          Weigh the packed parcel. The buyer has already paid for delivery; nothing is collected at the door.
        </Text>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-y-1">
          <Label size="small">Courier</Label>
          <Select value={carrier} onValueChange={setCarrier}>
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {CARRIERS.map((c) => (
                <Select.Item key={c.value} value={c.value}>
                  {c.label}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="small">Packed weight (grams)</Label>
          <Input type="number" min={1} value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="e.g. 6500" />
        </div>
      </div>
      <div className="flex flex-col gap-y-1">
        <Label size="small">Box size in cm (length × width × height)</Label>
        <div className="grid grid-cols-3 gap-2">
          <Input type="number" min={1} value={length} onChange={(e) => setLength(e.target.value)} placeholder="L" />
          <Input type="number" min={1} value={width} onChange={(e) => setWidth(e.target.value)} placeholder="W" />
          <Input type="number" min={1} value={height} onChange={(e) => setHeight(e.target.value)} placeholder="H" />
        </div>
        {partialBox && (
          <Text size="xsmall" className="text-ui-fg-error">Enter all three sides, or leave them all empty.</Text>
        )}
      </div>
      <div>
        <Button size="small" onClick={submit} disabled={!weightGrams || partialBox} isLoading={book.isPending}>
          Book label
        </Button>
      </div>
    </div>
  )
}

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

const BookedLabel = ({ s }: { s: SupplierShipment }) => (
  <div className="flex flex-col gap-y-2 px-6 py-4">
    <Text size="small" weight="plus">Label</Text>
    <Text size="small" className="text-ui-fg-subtle">
      {(s.shipment?.carrier || "").toUpperCase()} · AWB {s.shipment?.awb}. Print it, stick it on the parcel, and hand
      it to the courier when they come.
    </Text>
    <div className="flex gap-x-2">
      <Button size="small" variant="secondary" onClick={() => openLabel(s.order_id)}>
        Open label
      </Button>
      {s.shipment?.tracking_url && (
        <Button size="small" variant="transparent" asChild>
          <a href={s.shipment.tracking_url} target="_blank" rel="noreferrer">
            Track
          </a>
        </Button>
      )}
    </div>
  </div>
)
