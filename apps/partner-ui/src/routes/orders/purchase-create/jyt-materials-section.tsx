import { Photo } from "@medusajs/icons"
import { Badge, Button, Input, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useSearchParams } from "react-router-dom"

import { usePartnerDesigns } from "../../../hooks/api/partner-designs"
import {
  JytMaterial,
  JytMaterialsResponse,
  howJytAttachIsPaid,
  previewJytPrice,
  useAttachJytMaterial,
  useJytMaterials,
} from "../../../hooks/api/partner-jyt-materials"
import { formatMoney } from "../common/purchase-format"

const UNIT_LABEL: Record<string, string> = {
  Meter: "metre",
  Yard: "yard",
  Kilogram: "kg",
  Gram: "g",
  Piece: "piece",
  Roll: "roll",
}
const unitLabel = (unit: string | null) => (unit && UNIT_LABEL[unit]) || "unit"
const pct = (bps: number) => `${(bps / 100).toLocaleString("en-IN")}%`

/**
 * #2990 — JYT's own material, shown above the other sellers' catalogue.
 *
 * Not added to a purchase: attached straight to one of your designs. The stock
 * is set aside for you and a line goes on your bill: JYT's cost, JYT's fee
 * (on the material only, never on freight) and GST, each shown. If you pay
 * before your maker starts, the hold lasts a set number of days; a trusted
 * account takes it on account instead.
 */
export const JytMaterialsSection = () => {
  const { data, materials, isPending } = useJytMaterials()
  const { designs } = useDesignsYouOwn()

  if (isPending || !data) return null
  if (!data.available) {
    return data.reason ? (
      <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
        <Text size="small" weight="plus">From JYT</Text>
        <Text size="small" className="text-ui-fg-subtle">{data.reason}</Text>
      </div>
    ) : null
  }
  if (!materials.length) return null

  return (
    <div className="flex flex-col gap-y-3">
      <div>
        <Text size="small" weight="plus">From JYT</Text>
        <Text size="xsmall" className="text-ui-fg-subtle">
          JYT's own material, attached straight to your design. Price = JYT's cost + {pct(data.fee_bps)} fee on the
          material + GST. The price is fixed when you attach.{" "}
          {data.on_account
            ? data.on_account.unlimited
              ? `On account, no limit: ${formatMoney(data.on_account.outstanding, "inr")} owed now.`
              : data.on_account.limit == null
              ? "Your account can take material on account once JYT sets your limit; until then, pay to set it aside."
              : `On account: ${formatMoney(data.on_account.outstanding, "inr")} of ${formatMoney(data.on_account.limit, "inr")} used.`
            : `Pay within ${data.hold_days} days, or the material goes back to JYT. Your maker starts once it is paid.`}
        </Text>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {materials.map((m) => (
          <JytMaterialCard
            key={`${m.id}:${m.jyt.earmark_id ?? m.jyt.location_id}`}
            m={m}
            designs={designs}
            feeBps={data.fee_bps}
            gstBps={data.gst_bps}
            onAccount={data.on_account}
            holdDays={data.hold_days}
          />
        ))}
      </div>
    </div>
  )
}

const useDesignsYouOwn = () => {
  // Only designs you own: attaching to anyone else's is refused by the server.
  const { designs, isPending } = usePartnerDesigns({ bucket: "yours", limit: 100 })
  return { isPending, designs: designs.map((d) => ({ id: d.id, name: d.name || "Untitled design" })) }
}

const JytMaterialCard = ({
  m,
  designs,
  feeBps,
  gstBps,
  onAccount,
  holdDays,
}: {
  m: JytMaterial
  designs: { id: string; name: string }[]
  feeBps: number
  gstBps: number
  onAccount: JytMaterialsResponse["on_account"]
  holdDays: number
}) => {
  const unit = unitLabel(m.unit)
  const [open, setOpen] = useState(false)
  // #2947 — the design page's "Take fabric from JYT" opens this page with
  // ?design=<id>, so the design is already chosen.
  const [searchParams] = useSearchParams()
  const [designId, setDesignId] = useState<string>(searchParams.get("design") ?? "")
  const [quantity, setQuantity] = useState<number>(0)
  const [perPiece, setPerPiece] = useState("")
  const [payLink, setPayLink] = useState<string | null>(null)
  const { mutateAsync, isPending } = useAttachJytMaterial()
  const price = previewJytPrice(m.unit_price, quantity, feeBps, gstBps)
  // Said before confirming: on account, or paid now.
  const payment = howJytAttachIsPaid(onAccount, price.total)
  const minimum = m.jyt.minimum_quantity ?? null
  // Under 3 m left: only the whole remainder may go.
  const wholeOnly = minimum !== null && minimum >= m.jyt.available_quantity
  const belowMinimum = minimum !== null && quantity > 0 && quantity + 1e-9 < minimum
  const tooMuch = quantity > m.jyt.available_quantity + 1e-9
  const details = [m.color, m.composition, m.width ? `${m.width}" wide` : null].filter(Boolean).join(" · ")

  const attach = async () => {
    if (!designId) return toast.error("Choose the design this material is for.")
    if (!(quantity > 0)) return toast.error(`Enter how many ${unit}s you need.`)
    if (tooMuch) return toast.error(`Only ${m.jyt.available_quantity} ${unit} is available.`)
    if (belowMinimum) return toast.error(`The smallest amount you can take is ${minimum} ${unit}.`)
    await mutateAsync(
      {
        design_id: designId,
        inventory_item_id: m.id,
        quantity,
        ...(Number(perPiece) > 0 ? { per_piece_quantity: Number(perPiece) } : {}),
        ...(m.jyt.earmark_id ? { earmark_id: m.jyt.earmark_id } : m.jyt.location_id ? { location_id: m.jyt.location_id } : {}),
        // A trusted account whose attach does not fit on account pays now;
        // unsaid, the server would refuse it.
        ...(onAccount?.enabled && payment.terms === "prepaid" ? { terms: "prepaid" as const } : {}),
      },
      {
        onSuccess: ({ material }) => {
          if (material?.status === "awaiting_payment") {
            toast.success("Set aside for your design. Pay for it to hold it and let your maker start.")
            setPayLink(material.pay_link ?? null)
          } else {
            toast.success("Attached to your design on account.")
            setOpen(false)
          }
          setQuantity(0)
          setPerPiece("")
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  return (
    <div className="bg-ui-bg-base shadow-elevation-card-rest flex flex-col overflow-hidden rounded-lg">
      <div className="bg-ui-bg-subtle relative aspect-[4/3] w-full">
        {m.photos.length ? (
          <img src={m.photos[0]} alt={m.title} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="text-ui-fg-muted flex h-full w-full flex-col items-center justify-center gap-y-1">
            <Photo />
            <Text size="xsmall">No photo yet</Text>
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-y-2 p-3">
        <div>
          <Text size="small" weight="plus" className="line-clamp-2">{m.title}</Text>
          {details ? <Text size="xsmall" className="text-ui-fg-subtle">{details}</Text> : null}
        </div>
        <Text size="small" weight="plus">
          {formatMoney(m.unit_price, "inr")}
          <span className="text-ui-fg-subtle font-normal"> / {unit} + fee + GST</span>
        </Text>
        <div className="flex flex-wrap gap-1">
          <Badge size="2xsmall">{m.jyt.available_quantity} {unit} available</Badge>
          {minimum !== null ? (
            <Badge size="2xsmall">{wholeOnly ? `Whole ${minimum} ${unit} only` : `Min ${minimum} ${unit}`}</Badge>
          ) : null}
          {m.jyt.at_maker ? <Badge size="2xsmall" color="green">Already at your maker</Badge> : null}
        </div>

        <div className="mt-auto flex flex-col gap-y-2 pt-1">
          {payLink ? (
            <Button size="small" asChild>
              <a href={payLink} target="_blank" rel="noreferrer">Pay now</a>
            </Button>
          ) : null}
          {!open ? (
            <Button
              size="small"
              variant="secondary"
              className="w-full"
              onClick={() => {
                setOpen(true)
                // Start at the smallest amount allowed.
                if (!quantity && minimum !== null) setQuantity(minimum)
              }}
            >
              Add to a design
            </Button>
          ) : (
            <>
              {designs.length ? (
                <Select size="small" value={designId} onValueChange={setDesignId}>
                  <Select.Trigger>
                    <Select.Value placeholder="Choose your design" />
                  </Select.Trigger>
                  <Select.Content>
                    {designs.map((d) => (
                      <Select.Item key={d.id} value={d.id}>{d.name}</Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              ) : (
                <Text size="xsmall" className="text-ui-fg-subtle">Create a design first, then attach material to it.</Text>
              )}
              <div className="flex items-center gap-x-2">
                <Input
                  type="number"
                  min={0}
                  step="any"
                  size="small"
                  aria-label={`Quantity of ${m.title} in ${unit}`}
                  className="w-[96px] text-right"
                  value={quantity || ""}
                  onChange={(e) => setQuantity(Math.max(0, Number(e.target.value || 0)))}
                />
                <Text size="xsmall" className="text-ui-fg-subtle">{unit} in total</Text>
              </div>
              <div className="flex items-center gap-x-2">
                <Input
                  type="number"
                  min={0}
                  step="any"
                  size="small"
                  aria-label={`${m.title} one piece needs, in ${unit} (optional)`}
                  className="w-[96px] text-right"
                  value={perPiece}
                  onChange={(e) => setPerPiece(e.target.value)}
                />
                <Text size="xsmall" className="text-ui-fg-subtle">{unit} for one piece (optional)</Text>
              </div>
              {belowMinimum ? (
                <Text size="xsmall" className="text-ui-fg-error">
                  {wholeOnly
                    ? `Only ${minimum} ${unit} is left. Take all of it, or choose another material.`
                    : `The smallest amount you can take is ${minimum} ${unit}.`}
                </Text>
              ) : null}
              {quantity > 0 ? (
                <div className="text-ui-fg-subtle flex flex-col text-xs">
                  <span>Material {formatMoney(price.cost, "inr")}</span>
                  <span>JYT fee ({pct(feeBps)}) {formatMoney(price.fee, "inr")}</span>
                  <span>GST ({pct(gstBps)}) {formatMoney(price.gst, "inr")}</span>
                  <span className="text-ui-fg-base font-medium">Total {formatMoney(price.total, "inr")}</span>
                </div>
              ) : null}
              {quantity > 0 ? (
                <div className="bg-ui-bg-subtle rounded-md px-2 py-1.5">
                  {payment.terms === "on_account" ? (
                    <>
                      <Text size="xsmall" weight="plus">On account: nothing to pay now</Text>
                      <Text size="xsmall" className="text-ui-fg-subtle">
                        {formatMoney(price.total, "inr")} is added to what you owe JYT. You will owe{" "}
                        {formatMoney(payment.owed_after, "inr")}
                        {payment.limit !== null ? ` of your ${formatMoney(payment.limit, "inr")} limit` : ""}.
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text size="xsmall" weight="plus">You pay {formatMoney(price.total, "inr")} now</Text>
                      <Text size="xsmall" className="text-ui-fg-subtle">
                        {payment.why === "over_limit"
                          ? `This is more than the ${formatMoney(payment.room ?? 0, "inr")} left on your account, so it is paid now. `
                          : payment.why === "limit_not_set"
                          ? "JYT has not set your account limit yet, so it is paid now. "
                          : ""}
                        You get a pay link. It is set aside for {holdDays} days; unpaid, it goes back to JYT. Your maker
                        starts once it is paid.
                      </Text>
                    </>
                  )}
                </div>
              ) : null}
              <div className="flex gap-x-2">
                <Button
                  size="small"
                  className="flex-1"
                  isLoading={isPending}
                  disabled={!designs.length || !(quantity > 0) || belowMinimum || tooMuch}
                  onClick={attach}
                >
                  {payment.terms === "on_account" ? "Attach on account" : "Attach and pay"}
                </Button>
                <Button size="small" variant="transparent" onClick={() => setOpen(false)}>
                  Close
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
