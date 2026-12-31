import { Plus, XMark } from "@medusajs/icons"
import { Button, Checkbox, Heading, IconButton, Input, Label, RadioGroup, Select, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { CardGridSkeleton } from "../../../components/common/skeleton"
import { StackedFocusModal, useStackedModal } from "../../../components/modals"
import { shortUnit } from "../../../components/jyt-material"
import { previewJytPrice, useDesignJytMaterials, useJytMaterials } from "../../../hooks/api/partner-jyt-materials"
import { AskPurpose, MaterialDraft, MaterialSource, OrderDraft, madeInEach, orderProblem, settleEach, switchPurpose } from "../../../lib/estimate-request-draft"
import { canTakeFromJyt, neededFor } from "../../../lib/material-need"
import { money } from "../../../lib/payment-submission-money"
import { TakeFromJyt } from "../design-add-inventory/components/take-from-jyt"

const TAKE = "take-from-jyt"
const SOURCES: MaterialSource[] = ["jyt", "partner", "own", "maker"]

/**
 * What is being ordered, before any maker is asked: a sample first or the full
 * order, how many, and what it is made from with the metres one piece needs.
 * A stage that carries on from an earlier one gets its pieces, so it is asked
 * for no fabric and stays a sample if the earlier stage was one.
 */
export const OrderStep = ({
  designId,
  order,
  onChange,
  follows,
  sampleFirst,
}: {
  designId: string
  order: OrderDraft
  onChange: (next: OrderDraft) => void
  /** This ask comes after an earlier request: what it is for is already decided. */
  follows: boolean
  /** A sample before a price the producer already has. */
  sampleFirst?: boolean
}) => {
  const { t } = useTranslation()
  const sample = order.purpose === "sample"
  const problem = orderProblem(order)
  const each = !follows && madeInEach(order)
  const set = (change: Partial<OrderDraft>) => onChange(settleEach({ ...order, ...change }))

  return (
    <div className="flex w-full flex-col items-center">
      <div className="flex w-full max-w-[720px] flex-col gap-y-8 px-4 py-8 md:px-2 md:py-12">
        <div className="flex flex-col gap-y-1">
          <Heading>{t("partner.designs.askMakers.order.heading")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t(sampleFirst ? "partner.designs.sampleFirst.order" : follows ? "partner.designs.askMakers.order.follows" : "partner.designs.askMakers.order.intro")}
          </Text>
        </div>

        {!follows && !sampleFirst ? (
          <RadioGroup
            value={order.purpose}
            onValueChange={(v) => onChange(switchPurpose(order, v as AskPurpose))}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            aria-label={t("partner.designs.askMakers.order.heading")}
          >
            {(["production", "sample"] as const).map((p) => (
              <RadioGroup.ChoiceBox
                key={p}
                value={p}
                label={t(`partner.designs.askMakers.order.${p}.title`)}
                description={t(`partner.designs.askMakers.order.${p}.text`)}
              />
            ))}
          </RadioGroup>
        ) : null}

        <div className="flex flex-col gap-y-2">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Count
              id="order-pieces"
              label={t(sample ? "partner.designs.askMakers.order.samplePieces" : "partner.designs.askMakers.fields.quantity")}
              value={order.pieces}
              onChange={(pieces) => set({ pieces })}
              // Each fabric says its own number; this is what they add up to.
              disabled={each}
            />
            {sample ? (
              <Count
                id="order-full"
                label={t("partner.designs.askMakers.order.fullPieces")}
                value={order.full}
                onChange={(full) => set({ full })}
                disabled={follows}
              />
            ) : null}
          </div>
          {problem === "fullTooSmall" ? (
            <Text size="xsmall" className="text-ui-fg-error">
              {t("partner.designs.askMakers.problems.fullTooSmall")}
            </Text>
          ) : null}
        </div>

        {sample && !follows && order.materials.length > 1 ? (
          <RadioGroup
            value={each ? "each" : "all"}
            onValueChange={(v) => set({ each: v === "each" })}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            aria-label={t("partner.designs.askMakers.order.each.label")}
          >
            {(["all", "each"] as const).map((v) => (
              <RadioGroup.ChoiceBox
                key={v}
                value={v}
                label={t(`partner.designs.askMakers.order.each.${v}.title`)}
                description={t(`partner.designs.askMakers.order.each.${v}.text`)}
              />
            ))}
          </RadioGroup>
        ) : null}

        {!follows ? <Materials designId={designId} order={order} onChange={(materials) => set({ materials })} /> : null}
      </div>
    </div>
  )
}

const Count = ({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) => (
  <div className="flex flex-col gap-y-1.5">
    <Label size="xsmall" weight="plus" htmlFor={id}>
      {label}
    </Label>
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      min={1}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  </div>
)

const Materials = ({
  designId,
  order,
  onChange,
}: {
  designId: string
  order: OrderDraft
  onChange: (next: MaterialDraft[]) => void
}) => {
  const { t } = useTranslation()
  const { data, materials: offers, isPending } = useJytMaterials()
  const { materials: lines } = useDesignJytMaterials(designId)
  const { setIsOpen } = useStackedModal()
  const [taking, setTaking] = useState<MaterialDraft | null>(null)
  const change = (key: string, patch: Partial<MaterialDraft>) =>
    onChange(order.materials.map((m) => (m.key === key ? { ...m, ...patch } : m)))
  const each = madeInEach(order)
  /** What JYT asks for the fabric of these samples: its smallest amount can be more than they use. */
  const costOf = (m: MaterialDraft) => {
    const offer = m.on && m.source === "jyt" ? offers.find((o) => o.id === m.inventory_item_id) : undefined
    const now = neededFor(m.perPiece, each ? m.pieces : order.pieces)
    if (!offer || !(now > 0) || !data?.available || now > offer.jyt.available_quantity) return null
    const billed = Math.max(now, offer.jyt.minimum_quantity ?? 0)
    const price = previewJytPrice(offer.unit_price, billed, offer.jyt.fee_bps, offer.jyt.gst_bps, { pack: offer.jyt.pack, available: offer.jyt.available_quantity })
    return { billed, more: billed > now, total: price.total, currency: offer.currency_code }
  }
  const costs = each ? order.materials.map(costOf).filter((c) => !!c) : []
  const take = (m: MaterialDraft | null) => {
    setTaking(m)
    setIsOpen(TAKE, true)
  }

  return (
    <div className="flex flex-col gap-y-3">
      <div className="flex flex-col gap-y-1">
        <Label weight="plus">{t("partner.designs.askMakers.order.materials.label")}</Label>
        <Text size="small" className="text-ui-fg-subtle">
          {t(each ? "partner.designs.askMakers.order.each.hint" : "partner.designs.askMakers.order.materials.hint")}
        </Text>
      </div>

      {order.materials.length ? (
        <div className="shadow-borders-base divide-y rounded-lg">
          {order.materials.map((m) => {
            const offer = m.inventory_item_id ? offers.find((o) => o.id === m.inventory_item_id) : undefined
            const canTake =
              m.on &&
              m.source === "jyt" &&
              !!offer &&
              canTakeFromJyt({ inventory_item_id: offer.id, inventory_item: { title: m.name } }, offers, lines)
            const now = neededFor(m.perPiece, each ? m.pieces : order.pieces)
            // In several fabrics only one of them goes on to the full order.
            const full = order.purpose === "sample" && !each ? neededFor(m.perPiece, order.full) : 0
            const cost = each ? costOf(m) : null
            return (
              <div key={m.key} className="flex flex-col gap-y-3 px-4 py-3">
                <div className="flex items-center gap-x-3">
                  <Checkbox checked={m.on} onCheckedChange={(v) => change(m.key, { on: v === true })} aria-label={m.name} />
                  {m.inventory_item_id ? (
                    <Text size="small" weight="plus" className="min-w-0 flex-1 truncate">
                      {m.name}
                    </Text>
                  ) : (
                    <>
                      <Input
                        size="small"
                        className="min-w-0 flex-1"
                        value={m.name}
                        maxLength={200}
                        aria-label={t("partner.designs.askMakers.order.materials.name")}
                        placeholder={t("partner.designs.askMakers.order.materials.namePlaceholder")}
                        onChange={(e) => change(m.key, { name: e.target.value })}
                      />
                      <IconButton
                        size="small"
                        variant="transparent"
                        aria-label={t("actions.remove")}
                        onClick={() => onChange(order.materials.filter((x) => x.key !== m.key))}
                      >
                        <XMark />
                      </IconButton>
                    </>
                  )}
                </div>
                {m.on ? (
                  <div className="flex flex-col gap-y-2 pl-7">
                    <div className={each ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : "grid grid-cols-2 gap-3"}>
                      {each ? (
                        <div className="flex flex-col gap-y-1">
                          <Label size="xsmall" htmlFor={`pieces-${m.key}`}>
                            {t("partner.designs.askMakers.order.each.pieces")}
                          </Label>
                          <Input
                            id={`pieces-${m.key}`}
                            size="small"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            value={m.pieces ?? ""}
                            onChange={(e) => change(m.key, { pieces: e.target.value })}
                          />
                        </div>
                      ) : null}
                      <div className="flex flex-col gap-y-1">
                        <Label size="xsmall" htmlFor={`per-${m.key}`}>
                          {t("partner.designs.askMakers.order.materials.perPiece")}
                        </Label>
                        <Input
                          id={`per-${m.key}`}
                          size="small"
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="any"
                          value={m.perPiece}
                          onChange={(e) => change(m.key, { perPiece: e.target.value })}
                        />
                      </div>
                      <div className="flex min-w-0 flex-col gap-y-1">
                        <Label size="xsmall">{t("partner.designs.askMakers.order.materials.from")}</Label>
                        <Select size="small" value={m.source} onValueChange={(v) => change(m.key, { source: v as MaterialSource })}>
                          <Select.Trigger aria-label={t("partner.designs.askMakers.order.materials.from")}>
                            <Select.Value />
                          </Select.Trigger>
                          <Select.Content>
                            {SOURCES.filter((s) => s !== "jyt" || m.source === "jyt" || !!offer).map((s) => (
                              <Select.Item key={s} value={s}>
                                {t(`partner.designs.askMakers.order.materials.source.${s}`)}
                              </Select.Item>
                            ))}
                          </Select.Content>
                        </Select>
                      </div>
                    </div>
                    {now > 0 ? (
                      <Text size="xsmall" className="text-ui-fg-subtle">
                        {t("partner.designs.askMakers.order.materials.needNow", { metres: now })}
                        {full > 0 ? ` ${t("partner.designs.askMakers.order.materials.needFull", { metres: full, count: Number(order.full) })}` : ""}
                        {offer
                          ? ` ${t("partner.designs.takeFabric.left", {
                              amount: offer.jyt.available_quantity,
                              unit: shortUnit(offer.unit),
                            })}`
                          : ""}
                      </Text>
                    ) : null}
                    {cost ? (
                      <Text size="xsmall" className="text-ui-fg-subtle" data-testid={`each-cost-${m.key}`}>
                        {t(cost.more ? "partner.designs.askMakers.order.each.minimum" : "partner.designs.askMakers.order.each.cost", {
                          metres: cost.billed,
                          amount: money(cost.total, cost.currency),
                        })}
                      </Text>
                    ) : null}
                    {canTake ? (
                      <Button size="small" variant="secondary" className="w-fit" onClick={() => take(m)}>
                        {t("partner.designs.takeFabric.takeFromJyt")}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : null}

      {costs.length ? (
        <Text size="small" data-testid="each-total">
          {t("partner.designs.askMakers.order.each.total", { amount: money(costs.reduce((n, c) => n + c!.total, 0), costs[0]!.currency) })}
        </Text>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {data?.available ? (
          <Button size="small" variant="secondary" onClick={() => take(null)}>
            <Plus />
            {t("partner.designs.takeFabric.takeFromJyt")}
          </Button>
        ) : null}
        <Button
          size="small"
          variant="secondary"
          onClick={() =>
            onChange([
              ...order.materials,
              { key: `new-${Date.now()}`, inventory_item_id: null, name: "", perPiece: "", source: "own", on: true },
            ])
          }
        >
          <Plus />
          {t("partner.designs.askMakers.order.materials.addOwn")}
        </Button>
      </div>
      {!isPending && !data?.available && data?.reason ? (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {data.reason}
        </Text>
      ) : null}

      {/* On top of the form: closing it comes back to everything typed here. */}
      <StackedFocusModal id={TAKE} onOpenChangeCallback={(open) => !open && setTaking(null)}>
        <StackedFocusModal.Content>
          <StackedFocusModal.Header>
            <StackedFocusModal.Title asChild>
              <Heading>{t("partner.designs.takeFabric.takeFromJyt")}</Heading>
            </StackedFocusModal.Title>
            <StackedFocusModal.Description className="sr-only">
              {t("partner.designs.addInventory.hint")}
            </StackedFocusModal.Description>
          </StackedFocusModal.Header>
          <StackedFocusModal.Body className="size-full overflow-y-auto">
            {data?.available ? (
              <TakeFromJyt
                key={taking?.key ?? "any"}
                designId={designId}
                data={data}
                item={taking?.inventory_item_id}
                perPiece={taking?.perPiece}
                pieces={each && taking ? taking.pieces : order.pieces}
                onDone={() => setIsOpen(TAKE, false)}
              />
            ) : (
              <CardGridSkeleton />
            )}
          </StackedFocusModal.Body>
        </StackedFocusModal.Content>
      </StackedFocusModal>
    </div>
  )
}
