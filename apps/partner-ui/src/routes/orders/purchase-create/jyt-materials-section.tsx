import { Button, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

import { JytMaterialFace, TakeJytMaterialForm } from "../../../components/jyt-material"
import { usePartnerDesigns } from "../../../hooks/api/partner-designs"
import { JytMaterial, JytMaterialsResponse, useJytMaterials } from "../../../hooks/api/partner-jyt-materials"
import { formatMoney } from "../common/purchase-format"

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
            terms={data}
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
  terms,
}: {
  m: JytMaterial
  designs: { id: string; name: string }[]
  terms: JytMaterialsResponse
}) => {
  const { t } = useTranslation()
  // Opened from a design with ?design=<id>: that design is already chosen.
  const [searchParams] = useSearchParams()
  const [open, setOpen] = useState(false)
  const [payLink, setPayLink] = useState<string | null>(null)

  return (
    <JytMaterialFace m={m}>
      <div className="mt-auto flex flex-col gap-y-2 pt-1">
        {payLink ? (
          <Button size="small" asChild>
            <a href={payLink} target="_blank" rel="noreferrer">
              {t("partner.designs.takeFabric.payNow")}
            </a>
          </Button>
        ) : null}
        {open ? (
          <TakeJytMaterialForm
            m={m}
            terms={terms}
            designs={designs}
            designId={searchParams.get("design") ?? undefined}
            onTaken={(line) => {
              setPayLink(line?.pay_link ?? null)
              setOpen(false)
            }}
            onCancel={() => setOpen(false)}
          />
        ) : (
          <Button size="small" variant="secondary" className="w-full" onClick={() => setOpen(true)}>
            {t("partner.designs.takeFabric.addToDesign")}
          </Button>
        )}
      </div>
    </JytMaterialFace>
  )
}
