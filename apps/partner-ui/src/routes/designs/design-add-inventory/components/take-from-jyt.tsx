import { CheckCircleSolid } from "@medusajs/icons"
import { Button, Heading, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { JytMaterialFace, TakeJytMaterialForm } from "../../../../components/jyt-material"
import { useDesignEstimateRequests } from "../../../../hooks/api/partner-estimate-requests"
import { usePartnerDesignInventory } from "../../../../hooks/api/partner-design-inventory"
import { JytAskMaterial, JytMaterialLine, JytMaterialsResponse } from "../../../../hooks/api/partner-jyt-materials"
import { useMaterialAsks } from "../../../../hooks/api/partner-material-asks"
import { fabricGoesWithSample } from "../../../../lib/sample-price"
import { AskJytForm, AskJytSection } from "./ask-jyt"

/** Pick a JYT fabric, say how many metres, take it. `item` opens one straight away. */
export const TakeFromJyt = ({
  designId,
  data,
  item,
  perPiece,
  pieces,
  quantity,
  ask: askFor,
  onDone,
  onOwn,
}: {
  designId: string
  data: JytMaterialsResponse
  item?: string | null
  /** Metres one piece needs; left out, what the design says. */
  perPiece?: string | null
  pieces?: string | null
  /** The amount to take or to ask for. */
  quantity?: string | null
  /** A fabric JYT has too little of now: opens the question straight away. */
  ask?: string | null
  onDone: () => void
  /** To the fabric the partner already has, where that is offered. */
  onOwn?: () => void
}) => {
  const { t } = useTranslation()
  const [picked, setPicked] = useState<string | null>(item ?? null)
  const [taken, setTaken] = useState<{ line: JytMaterialLine | null } | null>(null)
  // Undefined = the list; null = a fabric in the partner's own words.
  const [asking, setAsking] = useState<JytAskMaterial | null | undefined>(() => {
    if (!askFor || !data.ask) return undefined
    const some = data.materials.find((m) => m.id === askFor)
    // Some is left, only not enough: still the same fabric to ask for.
    return data.ask.find((m) => m.id === askFor) ?? (some ? { ...some, why: "no_stock" as const } : null)
  })
  const { asks } = useMaterialAsks(designId, !!data.ask)
  const { inventory_items } = usePartnerDesignInventory(designId)
  const keyOf = (m: (typeof data.materials)[number]) => `${m.id}:${m.jyt.earmark_id ?? m.jyt.location_id}`
  const chosen = data.materials.find((m) => keyOf(m) === picked || m.id === picked)

  const { estimate_requests } = useDesignEstimateRequests(designId, !!chosen)

  if (taken) {
    const link = taken.line?.pay_link
    const toPay = taken.line?.status === "awaiting_payment"
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-y-3 px-4 py-16 text-center">
        <CheckCircleSolid className="text-ui-tag-green-icon" />
        <Heading level="h2">{t(`partner.designs.takeFabric.${toPay ? "doneToPay" : "done"}`)}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {link
            ? t("partner.designs.takeFabric.hold", { count: data.hold_days })
            : t(`partner.designs.takeFabric.${toPay ? "payOnDesign" : "doneHint"}`)}
        </Text>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <Button
            size="small"
            variant="secondary"
            onClick={() => {
              setTaken(null)
              setPicked(null)
            }}
          >
            {t("partner.designs.takeFabric.another")}
          </Button>
          {link ? (
            <Button size="small" asChild>
              <a href={link} target="_blank" rel="noreferrer">
                {t("partner.designs.takeFabric.payNow")}
              </a>
            </Button>
          ) : null}
          <Button size="small" variant={link ? "transparent" : "primary"} onClick={onDone}>
            {t("partner.designs.takeFabric.finish")}
          </Button>
        </div>
      </div>
    )
  }

  if (asking !== undefined) {
    return <AskJytForm designId={designId} material={asking} defaultQuantity={asking?.id === askFor ? quantity : null} onDone={() => setAsking(undefined)} />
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
          defaultQuantity={chosen.id === item?.split(":")[0] ? Number(quantity) || null : null}
          withSample={!chosen.jyt.earmark_id && fabricGoesWithSample(estimate_requests, chosen.id)}
          onTaken={(l) => setTaken({ line: l })}
          onCancel={() => setPicked(null)}
        />
      </div>
    )
  }

  const ask = data.ask ? <AskJytSection materials={data.ask} asks={asks} onAsk={setAsking} /> : null

  if (!data.materials.length) {
    return (
      <>
        <div className="flex flex-col items-center gap-y-3 px-4 py-16 text-center">
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.designs.takeFabric.nothing")}
          </Text>
          {onOwn ? (
            <Button size="small" variant="secondary" onClick={onOwn}>
              {t("partner.designs.addInventory.tabs.own")}
            </Button>
          ) : null}
        </div>
        {ask}
      </>
    )
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3 xl:grid-cols-4">
        {data.materials.map((m) => (
          <JytMaterialFace key={keyOf(m)} m={m}>
            <Button size="small" variant="secondary" className="mt-auto w-full" onClick={() => setPicked(keyOf(m))}>
              {t("partner.designs.takeFabric.choose")}
            </Button>
          </JytMaterialFace>
        ))}
      </div>
      {ask}
    </>
  )
}
