import { Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { usePartnerMaker } from "../../hooks/api/partner-makers"
import { money } from "../../lib/payment-submission-money"
import { ListSkeleton } from "../common/skeleton"
import { PhotoStrip } from "../common/photo-strip"

/** A maker's work and their own prices, read before asking or choosing them. */
export const MakerCard = ({ makerId }: { makerId: string }) => {
  const { t } = useTranslation()
  const { data, isPending, isError } = usePartnerMaker(makerId)
  if (isPending) return <ListSkeleton rows={3} />
  if (isError) {
    return (
      <Text size="small" className="text-ui-fg-subtle">
        {t("partner.designs.maker.closed")}
      </Text>
    )
  }
  const photos = data.samples.flatMap((s) => s.media.map((m) => ({ id: m.id, url: m.url, alt: s.title })))
  return (
    <div className="flex flex-col gap-y-6" data-testid="maker-card">
      <div className="flex flex-col gap-y-2">
        <Text size="small" leading="compact" weight="plus">
          {t("partner.designs.maker.work")}
        </Text>
        {photos.length ? (
          <PhotoStrip photos={photos.slice(0, 12)} />
        ) : (
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.designs.maker.noWork")}
          </Text>
        )}
      </div>
      <div className="flex flex-col gap-y-2">
        <Text size="small" leading="compact" weight="plus">
          {t("partner.designs.maker.prices")}
        </Text>
        {data.rates.length ? (
          <div className="shadow-borders-base divide-y rounded-lg">
            {data.rates.map((r) => (
              <div key={r.id} className="flex items-start justify-between gap-x-4 px-4 py-3">
                <div className="flex min-w-0 flex-col">
                  <Text size="small" leading="compact" weight="plus" className="capitalize">
                    {r.technique.replace(/_/g, " ")}
                  </Text>
                  <Text size="small" className="text-ui-fg-subtle">
                    {[
                      r.min_qty || r.max_qty
                        ? t("partner.designs.maker.pieces", { range: [r.min_qty ?? 1, r.max_qty].filter(Boolean).join("–") })
                        : null,
                      r.setup_fee
                        ? t("partner.designs.askMakers.makers.setup", { price: money(r.setup_fee, r.currency_code) })
                        : null,
                      r.lead_days != null ? t("partner.designs.askMakers.makers.days", { count: r.lead_days }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </div>
                <Text size="small" leading="compact" className="shrink-0">
                  {t("partner.designs.askMakers.makers.perUnit", {
                    price: money(r.price_low, r.currency_code),
                    unit: r.unit,
                  })}
                </Text>
              </div>
            ))}
          </div>
        ) : (
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.designs.askMakers.makers.noCard")}
          </Text>
        )}
      </div>
    </div>
  )
}
