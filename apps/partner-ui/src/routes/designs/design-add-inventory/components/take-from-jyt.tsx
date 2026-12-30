import { CheckCircleSolid } from "@medusajs/icons"
import { Button, Heading, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { JytMaterialFace, TakeJytMaterialForm } from "../../../../components/jyt-material"
import { usePartnerDesignInventory } from "../../../../hooks/api/partner-design-inventory"
import { JytMaterialLine, JytMaterialsResponse } from "../../../../hooks/api/partner-jyt-materials"

/** Pick a JYT fabric, say how many metres, take it. `item` opens one straight away. */
export const TakeFromJyt = ({
  designId,
  data,
  item,
  perPiece,
  pieces,
  onDone,
  onOwn,
}: {
  designId: string
  data: JytMaterialsResponse
  item?: string | null
  /** Metres one piece needs; left out, what the design says. */
  perPiece?: string | null
  pieces?: string | null
  onDone: () => void
  /** To the fabric the partner already has, where that is offered. */
  onOwn?: () => void
}) => {
  const { t } = useTranslation()
  const [picked, setPicked] = useState<string | null>(item ?? null)
  const [taken, setTaken] = useState<{ line: JytMaterialLine | null } | null>(null)
  const { inventory_items } = usePartnerDesignInventory(designId)
  const keyOf = (m: (typeof data.materials)[number]) => `${m.id}:${m.jyt.earmark_id ?? m.jyt.location_id}`
  const chosen = data.materials.find((m) => keyOf(m) === picked || m.id === picked)

  if (taken) {
    const link = taken.line?.pay_link
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-y-3 px-4 py-16 text-center">
        <CheckCircleSolid className="text-ui-tag-green-icon" />
        <Heading level="h2">{t(`partner.designs.takeFabric.${link ? "doneToPay" : "done"}`)}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {link
            ? t("partner.designs.takeFabric.hold", { count: data.hold_days })
            : t("partner.designs.takeFabric.doneHint")}
        </Text>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <Button size="small" variant="secondary" onClick={() => { setTaken(null); setPicked(null) }}>
            {t("partner.designs.takeFabric.another")}
          </Button>
          {link ? (
            <Button size="small" asChild>
              <a href={link} target="_blank" rel="noreferrer">{t("partner.designs.takeFabric.payNow")}</a>
            </Button>
          ) : null}
          <Button size="small" variant={link ? "transparent" : "primary"} onClick={onDone}>
            {t("partner.designs.takeFabric.finish")}
          </Button>
        </div>
      </div>
    )
  }

  if (chosen) {
    const line = inventory_items.find((l) => l.inventory_item_id === chosen.id)
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-y-4 px-4 py-6">
        <JytMaterialFace m={chosen} wide />
        <TakeJytMaterialForm
          key={line?.id ?? "new"}
          m={chosen}
          terms={data}
          designId={designId}
          defaultPerPiece={Number(perPiece) || line?.planned_quantity}
          defaultPieces={Number(pieces) || null}
          onTaken={(l) => setTaken({ line: l })}
          onCancel={() => setPicked(null)}
        />
      </div>
    )
  }

  if (!data.materials.length) {
    return (
      <div className="flex flex-col items-center gap-y-3 px-4 py-16 text-center">
        <Text size="small" className="text-ui-fg-subtle">{t("partner.designs.takeFabric.nothing")}</Text>
        {onOwn ? (
          <Button size="small" variant="secondary" onClick={onOwn}>{t("partner.designs.addInventory.tabs.own")}</Button>
        ) : null}
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3 xl:grid-cols-4">
      {data.materials.map((m) => (
        <JytMaterialFace key={keyOf(m)} m={m}>
          <Button size="small" variant="secondary" className="mt-auto w-full" onClick={() => setPicked(keyOf(m))}>
            {t("partner.designs.takeFabric.choose")}
          </Button>
        </JytMaterialFace>
      ))}
    </div>
  )
}
