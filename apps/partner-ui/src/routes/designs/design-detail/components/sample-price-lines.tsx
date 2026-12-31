import { Photo } from "@medusajs/icons"
import { Badge, RadioGroup, Text, clx } from "@medusajs/ui"
import { useId } from "react"
import { useTranslation } from "react-i18next"

import type { EstimateRequest, MakerEstimate, SampleOption, SamplePrice } from "../../../../hooks/api/partner-estimate-requests"
import { money } from "../../../../lib/payment-submission-money"
import { optionRange, sampleLines, withoutPrice } from "../../../../lib/sample-price"
import { smallPhoto } from "../../../../lib/small-photo"

/** Every line of a sample's price, then the total before the courier. */
export const SampleLines = ({ price, currency }: { price: Omit<SamplePrice, "options">; currency: string }) => {
  const { t } = useTranslation()
  const m = (v: number) => money(v, currency)
  if (!price.job) return null
  const unpriced = withoutPrice(price)
  return (
    <div className="flex flex-col gap-y-2">
      {sampleLines(price).map((l, i) => (
        <div key={i} className="flex items-start justify-between gap-x-4">
          <div className="min-w-0">
            <Text size="small" className="break-words">
              {l.key === "fabric"
                ? t("partner.designs.samplePrice.fabric", {
                    name: String(l.values?.name),
                    metres: l.values?.metres,
                    price: m(Number(l.values?.price)),
                  })
                : l.key === "pattern" && price.pattern_made_before
                  ? t("partner.designs.samplePrice.patternBefore")
                  : t(`partner.designs.samplePrice.${l.key}`, { percent: l.values?.percent })}
            </Text>
            {l.key === "jyt_extra" ? (
              <Text size="xsmall" className="text-ui-fg-subtle">
                {t("partner.designs.samplePrice.jytExtraHelp")}
              </Text>
            ) : null}
            {l.metres_used != null ? (
              <Text size="xsmall" className="text-ui-fg-subtle">
                {t("partner.designs.samplePrice.usesLess", { metres: l.metres_used })}
              </Text>
            ) : null}
          </div>
          <Text size="small" className="shrink-0 tabular-nums">
            {m(l.amount)}
          </Text>
        </div>
      ))}
      {(price.fabric_waiting ?? []).map((w) => (
        <div key={w.inventory_item_id} data-testid={`fabric-waiting-${w.inventory_item_id}`}>
          <Text size="small" className="break-words">
            {t("partner.designs.samplePrice.waiting", { name: w.name, metres: w.metres_needed, price: m(w.price_per_metre) })}
          </Text>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {w.wait_days
              ? t("partner.designs.samplePrice.waitingDays", { days: w.wait_days })
              : t("partner.designs.samplePrice.waitingUnknown")}
          </Text>
        </div>
      ))}
      {unpriced.length ? (
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.designs.samplePrice.notPriced", { names: unpriced.join(", ") })}
        </Text>
      ) : null}
      <div className="border-ui-border-base flex items-start justify-between gap-x-4 border-t pt-2">
        <div>
          <Text size="small" weight="plus">
            {t("partner.designs.samplePrice.total")}
          </Text>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {t("partner.designs.samplePrice.courier")}
          </Text>
        </div>
        <Text size="small" weight="plus" className="shrink-0 tabular-nums">
          {price.total == null ? t("partner.designs.samplePrice.totalUnknown") : m(price.total)}
        </Text>
      </div>
    </div>
  )
}

/** The fabrics a sample could be made from, each with its own full price. One is picked; they are never added up. */
export const FabricChoice = ({
  request,
  options,
  currency,
  value,
  onChange,
}: {
  request: EstimateRequest
  options: SampleOption[]
  currency: string
  value: string | null
  onChange: (id: string) => void
}) => {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="flex flex-col gap-y-3">
      <div>
        <Text size="small" leading="compact" weight="plus" id={`${id}-label`}>
          {t("partner.designs.samplePrice.pick")}
        </Text>
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.designs.samplePrice.pickHint")}
        </Text>
      </div>
      <RadioGroup
        value={value ?? ""}
        onValueChange={onChange}
        aria-labelledby={`${id}-label`}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        {options.map((o) => {
          const photo = request.fabric_pick?.options.find((x) => x.inventory_item_id === o.inventory_item_id)?.photo
          const state = request.fabric?.find((x) => x.inventory_item_id === o.inventory_item_id)?.asked.state
          const on = value === o.inventory_item_id
          return (
            <label
              key={o.inventory_item_id}
              htmlFor={`${id}-${o.inventory_item_id}`}
              data-testid={`fabric-option-${o.inventory_item_id}`}
              className={clx(
                "flex cursor-pointer flex-col gap-y-4 rounded-lg border p-4",
                on ? "border-ui-border-interactive bg-ui-bg-highlight" : "border-ui-border-base"
              )}
            >
              <span className="flex items-start gap-x-3">
                <RadioGroup.Item value={o.inventory_item_id} id={`${id}-${o.inventory_item_id}`} className="mt-0.5" />
                <FabricPhoto url={photo ?? null} />
                <span className="flex min-w-0 flex-1 flex-col items-start gap-y-1">
                  <Text size="small" weight="plus" className="break-words">
                    {o.name}
                  </Text>
                  <FabricState state={state} />
                </span>
              </span>
              <SampleLines price={o} currency={currency} />
            </label>
          )
        })}
      </RadioGroup>
    </div>
  )
}

export const FabricPhoto = ({ url }: { url: string | null }) => (
  <span className="bg-ui-bg-component border-ui-border-base flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border">
    {url ? (
      <img
        src={smallPhoto(url, 480)}
        alt=""
        className="size-full object-cover"
        onError={(e) => {
          if (e.currentTarget.src !== url) e.currentTarget.src = url
        }}
      />
    ) : (
      <Photo className="text-ui-fg-muted" />
    )}
  </span>
)

/** There now, or woven to order. Nothing when the stock could not be read. */
export const FabricState = ({ state }: { state?: string | null }) => {
  const { t } = useTranslation()
  if (state !== "in_stock" && state !== "woven_to_order") return null
  return (
    <Badge size="2xsmall" color={state === "in_stock" ? "green" : "orange"}>
      {t(`partner.designs.samplePrice.state.${state}`)}
    </Badge>
  )
}

/** On a maker's price: what the whole sample comes to, or from what to what while a fabric is still to be picked. */
export const SampleTotalLine = ({ request, estimate: e }: { request: EstimateRequest; estimate: MakerEstimate }) => {
  const { t } = useTranslation()
  const p = e.sample_price
  if (!p) return null
  const m = (v: number) => money(v, e.currency_code)
  const picked = request.fabric_pick?.options.find((o) => o.inventory_item_id === request.fabric_pick?.picked_id)
  const range = picked ? null : optionRange(e)
  const total = p.total
  if (!range && total == null) return null
  return (
    <Text size="small" className="mt-1 break-words">
      {range
        ? range[0] === range[1]
          ? t("partner.designs.samplePrice.lineSame", { total: m(range[0]) })
          : t("partner.designs.samplePrice.lineRange", { from: m(range[0]), to: m(range[1]) })
        : picked
          ? t("partner.designs.samplePrice.linePicked", { total: m(total!), name: picked.name })
          : t("partner.designs.samplePrice.line", { total: m(total!) })}
    </Text>
  )
}
