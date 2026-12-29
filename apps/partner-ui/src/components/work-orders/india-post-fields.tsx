import { DatePicker, Input, Label, Skeleton, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import type { IndiaPostPrice } from "../../hooks/api/india-post-price"
import type { IndiaPostParcel, IndiaPostPickupOffer } from "../../lib/india-post-parcel"
import { getStylizedAmount } from "../../lib/money-amount-helpers"
import { InfoLayer } from "../common/info-layer"

/** What it costs, or why it can't go. Nothing until the parcel is measured. */
const PriceLine = ({ price, asking }: { price?: IndiaPostPrice; asking: boolean }) => {
  const { t } = useTranslation()
  if (asking) return <Skeleton className="h-5 w-40" />
  if (!price) return null
  if (price.state === "not_offered") {
    return (
      <Text size="small" className="text-ui-fg-error">
        {price.reason}
      </Text>
    )
  }
  return (
    <Text size="small" weight={price.price == null ? "regular" : "plus"}>
      {price.price == null
        ? t("partner.workOrders.indiaPost.priceUnknown")
        : t(price.by_hand ? "partner.workOrders.indiaPost.priceByHand" : "partner.workOrders.indiaPost.price", {
            amount: getStylizedAmount(price.price, "inr"),
          })}
    </Text>
  )
}

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/**
 * The India Post part of a "send this parcel" form: when the postman
 * comes, how big the parcel is, and what happens next one tap away. Needs a
 * `StackedModalProvider` above it.
 */
export const IndiaPostFields = ({
  offer,
  value,
  onChange,
  price,
  asking = false,
}: {
  offer: IndiaPostPickupOffer
  value: IndiaPostParcel
  onChange: (value: IndiaPostParcel) => void
  price?: IndiaPostPrice
  asking?: boolean
}) => {
  const { t } = useTranslation()
  const set = (patch: Partial<IndiaPostParcel>) => onChange({ ...value, ...patch })
  const sizes = [
    ["weight", t("partner.workOrders.indiaPost.weight")],
    ["length", t("partner.workOrders.indiaPost.length")],
    ["breadth", t("partner.workOrders.indiaPost.breadth")],
    ["height", t("partner.workOrders.indiaPost.height")],
  ] as const

  return (
    <>
      <div className="flex flex-col gap-y-1">
        <Label size="small" id="india-post-date">
          {t("partner.workOrders.indiaPost.pickupDate")}
        </Label>
        <DatePicker
          aria-labelledby="india-post-date"
          minValue={new Date(`${offer.first_date}T00:00:00`)}
          value={new Date(`${value.pickupDate || offer.first_date}T00:00:00`)}
          onChange={(d) => set({ pickupDate: d ? localDay(d) : "" })}
        />
        <Text size="xsmall" className="text-ui-fg-subtle">
          {offer.windows.length
            ? t("partner.workOrders.indiaPost.pickupHint", { window: offer.windows.join(", ") })
            : t("partner.workOrders.indiaPost.pickupPlain")}
        </Text>
      </div>
      <div className="flex flex-col gap-y-1">
        <div className="grid grid-cols-2 gap-3">
          {sizes.map(([key, label]) => (
            <div key={key} className="flex flex-col gap-y-1">
              <Label size="small" htmlFor={`india-post-${key}`}>
                {label}
              </Label>
              <Input
                id={`india-post-${key}`}
                type="number"
                inputMode="decimal"
                min={1}
                value={value[key]}
                onChange={(e) => set({ [key]: e.target.value })}
              />
            </div>
          ))}
        </div>
        <Text size="xsmall" className="text-ui-fg-subtle">
          {t("partner.workOrders.indiaPost.measure")}
        </Text>
      </div>
      <div className="flex flex-col items-start gap-y-1">
        <PriceLine price={price} asking={asking} />
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.workOrders.indiaPost.cost")}
        </Text>
        <InfoLayer
          id="india-post-next"
          link={t("partner.workOrders.indiaPost.whatNext")}
          title={t("partner.workOrders.indiaPost.whatNext")}
        >
          <ol className="flex flex-col gap-y-4">
            {[
              t("partner.workOrders.indiaPost.step1"),
              t("partner.workOrders.indiaPost.step2"),
              t("partner.workOrders.indiaPost.step3"),
              t("partner.workOrders.indiaPost.step4"),
            ].map((step, i) => (
              <li key={i} className="flex gap-x-3">
                <Text size="small" weight="plus">
                  {i + 1}.
                </Text>
                <Text size="small">{step}</Text>
              </li>
            ))}
          </ol>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.workOrders.indiaPost.limits")}
          </Text>
        </InfoLayer>
      </div>
    </>
  )
}
