import { Button, DatePicker, Input, Label, Select, Text, Textarea } from "@medusajs/ui"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { Skeleton } from "../../components/common/skeleton"
import { StackedModalProvider } from "../../components/modals/stacked-modal-provider"
import { IndiaPostFields } from "../../components/work-orders/india-post-fields"
import { useIndiaPostPrice } from "../../hooks/api/india-post-price"
import { sdk } from "../../lib/client"
import {
  EMPTY_SHIP_FORM,
  OrderLinkCarrier,
  OrderLinkRate,
  OrderLinkShipForm,
  orderLinkShipBody,
  orderLinkShipReady,
  orderLinkShipSummary,
} from "../../lib/order-link"

/**
 * Ship on the no-sign-in order page: the portal's own "Create shipment" form
 * (same couriers, same fields, same server code), then a summary, then the
 * booking. A courier is booked on JYT's account, so nothing is sent until the
 * partner has read the summary and pressed "Book the courier". The server
 * books once per link whatever this page does.
 */

type Carriers = { carriers: OrderLinkCarrier[] }

const toYMD = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

export const OrderLinkShip = ({
  base,
  booking,
  onBook,
}: {
  /** `/partners/order-links/<token>` */
  base: string
  booking: boolean
  onBook: (body: Record<string, unknown>) => void
}) => {
  const [form, setForm] = useState<OrderLinkShipForm>(EMPTY_SHIP_FORM)
  const [rates, setRates] = useState<OrderLinkRate[] | null>(null)
  const [review, setReview] = useState(false)
  const set = (patch: Partial<OrderLinkShipForm>) => setForm((f) => ({ ...f, ...patch }))

  const { data, isPending, error } = useQuery<Carriers>({
    queryKey: ["order-link-carriers", base],
    queryFn: () => sdk.client.fetch<Carriers>(`${base}/shipment-carriers`, { method: "GET" }),
    retry: false,
  })
  const carriers = data?.carriers ?? []
  useEffect(() => {
    if (!form.carrier && carriers[0]) set({ carrier: carriers[0].id })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carriers.length])

  const selected = carriers.find((c) => c.id === form.carrier)
  const indiaPost = selected?.pickup_offer
  const manual = selected?.booking === "manual"
  const { price, asking } = useIndiaPostPrice(indiaPost ? `${base}/india-post-price` : undefined, form.parcel)

  const getRates = useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ rates?: OrderLinkRate[] }>(`${base}/shipment-rates`, {
        method: "GET",
        query: {
          carrier: form.carrier,
          ...(form.weight ? { weight_grams: Number(form.weight) } : {}),
          ...(form.length ? { length: Number(form.length) } : {}),
          ...(form.breadth ? { breadth: Number(form.breadth) } : {}),
          ...(form.height ? { height: Number(form.height) } : {}),
        },
      }),
    onSuccess: (res) => {
      const list = res.rates ?? []
      setRates(list)
      const first = list.find((r) => r.is_recommended) ?? list[0]
      if (first) set({ courier: String(first.courier_id) })
    },
  })

  if (isPending) {
    return (
      <>
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-40" />
      </>
    )
  }
  if (error || !selected) {
    return (
      <Text size="small" className="text-ui-fg-subtle">
        {(error as any)?.message || "The couriers could not be loaded. Please try again, or reply to the email."}
      </Text>
    )
  }

  if (review) {
    return (
      <>
        <Text size="small" weight="plus">
          Please check before you book
        </Text>
        <div className="flex flex-col gap-y-2" data-testid="order-link-ship-summary">
          {orderLinkShipSummary(form, selected, { rates, indiaPostPrice: price?.price }).map((l) => (
            <div key={l.label} className="flex items-start justify-between gap-x-4">
              <Text size="small" className="text-ui-fg-subtle shrink-0">
                {l.label}
              </Text>
              <Text size="small" className="text-right">
                {l.value}
              </Text>
            </div>
          ))}
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {manual
            ? "Our team books this parcel and sends you the tracking number and the label. This page can ask for one booking only."
            : "The courier is booked on Jaal Yantra's account as soon as you press the button. This page can book one courier only."}
        </Text>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" disabled={booking} onClick={() => setReview(false)}>
            Back
          </Button>
          <Button isLoading={booking} onClick={() => onBook(orderLinkShipBody(form, selected))} data-testid="order-link-do-ship">
            Book the courier
          </Button>
        </div>
      </>
    )
  }

  return (
    <StackedModalProvider onOpenChange={() => undefined}>
      <div className="flex flex-col gap-y-1">
        <Label size="small" htmlFor="order-link-carrier">
          Carrier
        </Label>
        <Select
          value={form.carrier}
          onValueChange={(v) => {
            set({ carrier: v, courier: "", pickupDate: "" })
            setRates(null)
          }}
        >
          <Select.Trigger id="order-link-carrier">
            <Select.Value placeholder="Select carrier" />
          </Select.Trigger>
          <Select.Content>
            {carriers.map((c) => (
              <Select.Item key={c.id} value={c.id}>
                {c.label}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      </div>

      {indiaPost && <IndiaPostFields offer={indiaPost} value={form.parcel} onChange={(parcel) => set({ parcel })} price={price} asking={asking} />}

      {manual && !indiaPost && (
        <Text size="small" className="text-ui-fg-subtle">
          {selected.label} is booked by our team. Send the details and we'll book it; the AWB and label will appear on this order, usually within a day.
        </Text>
      )}

      {!indiaPost && (
        <>
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="order-link-weight">
              Weight (grams)
            </Label>
            <Input id="order-link-weight" type="number" inputMode="decimal" min={1} value={form.weight} onChange={(e) => set({ weight: e.target.value })} placeholder="500" />
          </div>
          <div className="grid grid-cols-3 gap-x-2">
            {(
              [
                ["length", "Length (cm)"],
                ["breadth", "Breadth (cm)"],
                ["height", "Height (cm)"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="flex flex-col gap-y-1">
                <Label size="small" htmlFor={`order-link-${key}`}>
                  {label}
                </Label>
                <Input id={`order-link-${key}`} type="number" inputMode="decimal" min={1} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
              </div>
            ))}
          </div>
        </>
      )}

      {selected.rates && (
        <div className="flex flex-col gap-y-1">
          <div className="flex items-center justify-between">
            <Label size="small" htmlFor="order-link-courier">
              Courier
            </Label>
            <Button variant="transparent" size="small" type="button" onClick={() => getRates.mutate()} isLoading={getRates.isPending}>
              Get rates
            </Button>
          </div>
          {rates && rates.length > 0 ? (
            <Select value={form.courier} onValueChange={(v) => set({ courier: v })}>
              <Select.Trigger id="order-link-courier">
                <Select.Value placeholder="Select a courier" />
              </Select.Trigger>
              <Select.Content>
                {rates.map((r) => (
                  <Select.Item key={String(r.courier_id)} value={String(r.courier_id)}>
                    {r.courier_name} — ₹{r.amount}
                    {r.estimated_days ? ` · ${r.estimated_days}d` : ""}
                    {r.is_recommended ? " · recommended" : ""}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          ) : (
            <Text size="xsmall" className="text-ui-fg-subtle">
              {getRates.isError
                ? (getRates.error as any)?.message || "Failed to fetch courier rates"
                : rates
                  ? "No couriers available for this route."
                  : "Optional — click “Get rates” to choose a courier, or leave it for Shiprocket to auto-assign."}
            </Text>
          )}
        </div>
      )}

      {selected.pickup && (
        <div className="flex flex-col gap-y-1">
          <Label size="small" id="order-link-pickup-date">
            Pickup date
          </Label>
          <DatePicker
            aria-labelledby="order-link-pickup-date"
            minValue={new Date()}
            value={form.pickupDate ? new Date(`${form.pickupDate}T00:00:00`) : null}
            onChange={(d) => set({ pickupDate: d ? toYMD(d) : "" })}
          />
          <Text size="xsmall" className="text-ui-fg-subtle">
            Optional — leave blank and our team will arrange the pickup.
          </Text>
        </div>
      )}
      {selected.pickup && form.pickupDate && (
        <div className="flex flex-col gap-y-1">
          <Label size="small" htmlFor="order-link-pickup-time">
            Pickup time
          </Label>
          <Input id="order-link-pickup-time" type="time" value={form.pickupTime} onChange={(e) => set({ pickupTime: e.target.value })} />
          <Text size="xsmall" className="text-ui-fg-subtle">
            When the courier should come. Delhivery needs a time.
          </Text>
        </div>
      )}

      {!manual && (
        <>
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="order-link-declared">
              Declared value (₹)
            </Label>
            <Input id="order-link-declared" type="number" min={1} value={form.declaredValue} onChange={(e) => set({ declaredValue: e.target.value })} placeholder="Order total" />
            <Text size="xsmall" className="text-ui-fg-subtle">
              Optional. Leave blank to declare the order total.
            </Text>
          </div>
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="order-link-eway">
              E-way bill number
            </Label>
            <Input id="order-link-eway" inputMode="numeric" maxLength={20} value={form.ewayBill} onChange={(e) => set({ ewayBill: e.target.value })} placeholder="12 digits" />
            <Text size="xsmall" className="text-ui-fg-subtle">
              Needed when the parcel is worth more than ₹50,000. Or lower the declared value to ₹50,000 or less.
            </Text>
          </div>
        </>
      )}

      {manual && (
        <div className="flex flex-col gap-y-1">
          <Label size="small" htmlFor="order-link-notes">
            Notes
          </Label>
          <Textarea
            id="order-link-notes"
            value={form.notes}
            maxLength={500}
            onChange={(e) => set({ notes: e.target.value })}
            placeholder="Optional — anything our team should know (parcel contents, timing…)"
          />
        </div>
      )}

      <Button
        disabled={!orderLinkShipReady(form, selected) || price?.state === "not_offered"}
        onClick={() => setReview(true)}
        data-testid="order-link-ship-review"
      >
        Check and book
      </Button>
    </StackedModalProvider>
  )
}
