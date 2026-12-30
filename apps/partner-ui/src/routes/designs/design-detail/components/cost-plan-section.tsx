import { Badge, Button, Checkbox, Container, Drawer, Heading, Input, RadioGroup, Text, clx, toast } from "@medusajs/ui"
import { ReactNode, useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { Skeleton } from "../../../../components/common/skeleton"
import { Thumbnail } from "../../../../components/common/thumbnail"
import { shortUnit } from "../../../../components/jyt-material"
import { useRecalculatePartnerDesignCost } from "../../../../hooks/api/partner-design-cost"
import { CostPlan, CostPlanFabric, CostPlanMaker, useDesignCostPlan } from "../../../../hooks/api/partner-design-cost-plan"
import { useUpdatePartnerDesignInventoryLink } from "../../../../hooks/api/partner-design-inventory"
import { fabricLink, typedNumber } from "../../../../lib/cost-plan"
import { money } from "../../../../lib/payment-submission-money"
import { smallPhoto } from "../../../../lib/small-photo"

const short = (v: number) => String(Math.round(v * 1000) / 1000)
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })

const useText = () => {
  const { t } = useTranslation()
  return (key: string, values?: Record<string, unknown>) =>
    t(`partner.designs.costPlan.${key}` as any, values as any) as unknown as string
}

/**
 * What ONE piece costs the design's owner: metres × fabric, plus the maker.
 * The only place on the page that says it. The server adds it up; what is
 * ticked or typed here is saved on the design.
 */
export const CostPlanSection = ({ designId }: { designId: string }) => {
  const tt = useText()
  const [pieces, setPieces] = useState<number | null>(null)
  const [makers, setMakers] = useState<string[]>([])
  const { plan, isPending, isError } = useDesignCostPlan(designId, { pieces, makers })

  if (isPending) return <CostPlanSkeleton />
  // Nothing to add up yet: the page already says what to do first.
  if (isError || !plan || (!plan.fabrics.length && !plan.work.length && !plan.own_work)) return null

  const choose = (m: CostPlanMaker, all: CostPlanMaker[]) =>
    setMakers((now) => [...now.filter((id) => !all.some((x) => x.response_id === id)), m.response_id])

  return (
    <Container className="divide-y p-0" role="region" aria-labelledby="cost-plan-heading" data-testid="cost-plan">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-4">
        <div className="min-w-0 flex-[1_1_240px]">
          <Heading level="h2" id="cost-plan-heading">
            {tt("heading")}
          </Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {tt("hint")}
          </Text>
        </div>
        <Typed
          label={tt("pieces")}
          value={plan.pieces}
          whole
          onSave={(v) => {
            if (v) setPieces(v)
          }}
        />
      </div>

      <Totals plan={plan} />

      {plan.fabrics.length ? (
        <Group title={tt("fabric")} hint={plan.fabrics.length > 1 ? tt("fabricChoose") : null}>
          {plan.fabrics.map((f) => (
            <FabricRow key={f.inventory_item_id} designId={designId} fabric={f} pieces={plan.pieces} choice={plan.fabrics.length > 1} />
          ))}
        </Group>
      ) : null}

      <Group title={tt("making")}>
        {plan.work.map(({ technique, makers: all }, i) => (
          <MakerRows key={`${technique}-${i}`} technique={technique} makers={all} pieces={plan.pieces} onChoose={(m) => choose(m, all)} />
        ))}
        {plan.setup_fees > 0 ? (
          <Line
            title={tt("setup")}
            text={
              plan.pieces
                ? tt("setupSpread", { total: money(plan.setup_fees, plan.currency_code), count: plan.pieces })
                : null
            }
            amount={plan.setup_per_piece == null ? money(plan.setup_fees, plan.currency_code) : money(plan.setup_per_piece, plan.currency_code)}
          />
        ) : null}
        <OwnWork designId={designId} own={plan.own_work} />
      </Group>
    </Container>
  )
}

export const CostPlanSkeleton = () => (
  <Container className="divide-y p-0" aria-hidden="true">
    {[56, 72, 64, 64].map((h, i) => (
      <div key={i} className="px-6 py-4">
        <Skeleton className="w-full" style={{ height: h }} />
      </div>
    ))}
  </Container>
)

const Totals = ({ plan }: { plan: CostPlan }) => {
  const tt = useText()
  const figure = (label: string, amount: number | null, main?: boolean) => (
    <div className="min-w-0">
      <Text size="small" className="text-ui-fg-subtle">
        {label}
      </Text>
      <Heading level={main ? "h1" : "h2"} className={clx("tabular-nums", { "text-ui-fg-subtle": !main })}>
        {amount == null ? tt("notGiven") : money(amount, plan.currency_code)}
      </Heading>
    </div>
  )
  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-y-2 px-6 py-4" aria-live="polite">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        {figure(tt(plan.complete ? "onePiece" : "onePieceSoFar"), plan.per_piece, true)}
        {plan.pieces ? figure(tt(plan.complete ? "allPieces" : "allPiecesSoFar", { count: plan.pieces }), plan.total) : null}
        {plan.complete ? null : (
          <Badge size="2xsmall" color="orange" className="mb-1">
            {tt("incomplete")}
          </Badge>
        )}
      </div>
      {plan.missing.map((m, i) => (
        <Text key={i} size="small" className="text-ui-fg-subtle break-words">
          {tt(`missing.${m.what}`, { name: m.name })}
        </Text>
      ))}
    </div>
  )
}

const Group = ({ title, hint, children }: { title: string; hint?: string | null; children: ReactNode }) => (
  <div className="flex flex-col gap-y-3 px-6 py-4">
    <div>
      <Heading level="h3">{title}</Heading>
      {hint ? (
        <Text size="small" className="text-ui-fg-subtle">
          {hint}
        </Text>
      ) : null}
    </div>
    <div className="shadow-borders-base divide-y rounded-lg">{children}</div>
  </div>
)

const Amount = ({ children }: { children: ReactNode }) => {
  const tt = useText()
  return (
    <div className="shrink-0 text-right">
      <Text size="small" weight="plus" className="tabular-nums">
        {children}
      </Text>
      <Text size="xsmall" className="text-ui-fg-subtle">
        {tt("aPiece")}
      </Text>
    </div>
  )
}

const Line = ({ title, text, amount }: { title: string; text?: ReactNode; amount: string }) => (
  <div className="flex items-start justify-between gap-x-4 px-4 py-3">
    <div className="min-w-0">
      <Text size="small" weight="plus">
        {title}
      </Text>
      {text ? (
        <Text size="small" className="text-ui-fg-subtle">
          {text}
        </Text>
      ) : null}
    </div>
    <Amount>{amount}</Amount>
  </div>
)

/** A number saved when the partner leaves the field, or presses Enter. */
const Typed = ({
  label,
  value,
  whole,
  disabled,
  onSave,
}: {
  label: string
  value: number | null
  whole?: boolean
  disabled?: boolean
  onSave: (v: number | null) => void
}) => {
  const id = useId()
  const shown = value == null ? "" : short(value)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  const save = () => {
    const v = typedNumber(text)
    if (v === undefined || (whole && v != null && (!Number.isInteger(v) || v < 1))) return setText(shown)
    if (v !== value) onSave(v)
    if (v == null && whole) setText(shown)
  }
  return (
    <div className="flex shrink-0 items-center gap-x-2">
      <label htmlFor={id} className="txt-small text-ui-fg-subtle">
        {label}
      </label>
      <Input
        id={id}
        size="small"
        type="number"
        inputMode={whole ? "numeric" : "decimal"}
        min={whole ? 1 : 0}
        step={whole ? 1 : "any"}
        className="w-20"
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && save()}
      />
    </div>
  )
}

const FabricRow = ({
  designId,
  fabric: f,
  pieces,
  choice,
}: {
  designId: string
  fabric: CostPlanFabric
  pieces: number | null
  choice: boolean
}) => {
  const tt = useText()
  const [packs, setPacks] = useState(false)
  const { mutate, isPending } = useUpdatePartnerDesignInventoryLink(designId, f.inventory_item_id, {
    onError: (e) => {
      toast.error(e.message)
    },
  })
  const unit = shortUnit(f.unit)
  const link = f.counted ? fabricLink(designId, f, pieces) : null
  const compare = f.instead?.per_piece != null ? tt(f.instead.complete ? "withThis" : "withThisSoFar", { amount: money(f.instead.per_piece, f.currency_code) }) : null

  return (
    <div className="flex flex-col gap-y-2 px-4 py-3" data-testid={`plan-fabric-${f.inventory_item_id}`}>
      <div className="flex items-start gap-x-3">
        {choice ? (
          <Checkbox
            className="mt-2"
            checked={f.counted}
            disabled={isPending}
            aria-label={tt("inPiece", { name: f.name })}
            onCheckedChange={(v) => mutate({ inPiece: v === true })}
          />
        ) : null}
        <Thumbnail src={f.photo ? smallPhoto(f.photo, 96) : null} alt="" />
        <div className="min-w-0 flex-1">
          <Text size="small" weight="plus" className="break-words">
            {f.name}
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            {[
              f.offer
                ? tt("pricePer", { price: money(f.offer.unit_price, f.offer.currency_code), unit })
                : tt("priceNotGiven"),
              f.made_by ? tt("madeBy", { name: f.made_by }) : tt("makerNotKnown"),
            ].join(" · ")}
          </Text>
        </div>
        {f.counted ? (
          <Amount>{f.amount_per_piece == null ? tt("notGiven") : money(f.amount_per_piece, f.currency_code)}</Amount>
        ) : compare ? (
          <Text size="small" className="text-ui-fg-subtle shrink-0 max-w-[40%] text-right">
            {compare}
          </Text>
        ) : null}
      </div>

      <div className={clx("flex flex-wrap items-center justify-between gap-x-4 gap-y-2", { "pl-7": choice })}>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <Typed label={tt("perPiece", { unit })} value={f.per_piece} disabled={isPending} onSave={(v) => mutate({ plannedQuantity: v || null })} />
          {f.counted && f.needed != null && pieces ? (
            <Text size="small" className="text-ui-fg-subtle">
              {tt("needed", { amount: short(f.needed), unit, count: pieces })}
              {f.bought ? ` ${tt("bought", { amount: short(f.bought.quantity), unit })}` : ""}
              {f.buy?.minimum ? ` ${tt("minimum", { amount: short(f.buy.quantity), unit })}` : ""}
            </Text>
          ) : null}
        </div>
        {link ? (
          <div className="flex flex-wrap items-center gap-2">
            {f.whole_packs ? (
              <Button size="small" variant="transparent" onClick={() => setPacks(true)}>
                {tt("packs.open")}
              </Button>
            ) : null}
            <Button size="small" variant="secondary" asChild>
              <Link to={link.to}>{tt(link.action)}</Link>
            </Button>
          </div>
        ) : null}
      </div>
      {f.counted && f.buy?.action === "ask" ? (
        <Text size="small" className={clx("text-ui-fg-subtle", { "pl-7": choice })}>
          {tt("askWhy", { free: short(f.offer?.available ?? 0), unit })}
        </Text>
      ) : null}
      {packs && f.whole_packs && f.buy ? <PacksDrawer designId={designId} fabric={f} pieces={pieces} onClose={() => setPacks(false)} /> : null}
    </div>
  )
}

/** The exact length next to whole packs. Says which is cheaper; the partner chooses. */
const PacksDrawer = ({
  designId,
  fabric: f,
  pieces,
  onClose,
}: {
  designId: string
  fabric: CostPlanFabric
  pieces: number | null
  onClose: () => void
}) => {
  const tt = useText()
  const { t } = useTranslation()
  const unit = shortUnit(f.unit)
  const packs = f.whole_packs!
  const buy = f.buy!
  const ways = [
    {
      key: "exact",
      title: tt("packs.exact", { amount: short(buy.quantity), unit }),
      amount: buy.amount,
      perPiece: f.amount_per_piece,
      left: f.left_over,
      link: fabricLink(designId, f, pieces),
      cheaper: packs.saves < 0,
      note: null as string | null,
    },
    {
      key: "packs",
      title: tt("packs.whole", { count: packs.packs, amount: short(packs.quantity), unit, percent: f.offer?.pack?.discount_percent }),
      amount: packs.amount,
      perPiece: packs.per_piece,
      left: packs.left_over,
      link: fabricLink(designId, f, pieces, packs),
      cheaper: packs.saves > 0,
      note: packs.in_stock ? null : tt("packs.notInStock"),
    },
  ]
  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{f.name}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            {tt("packs.hint", { size: short(f.offer?.pack?.size ?? 0), unit, percent: f.offer?.pack?.discount_percent })}
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-4 overflow-y-auto">
          {ways.map((w) => (
            <div key={w.key} className="shadow-elevation-card-rest flex flex-col gap-y-2 rounded-lg p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Text size="small" weight="plus">
                  {w.title}
                </Text>
                {w.cheaper ? (
                  <Badge size="2xsmall" color="green">
                    {tt("packs.cheaper", { amount: money(Math.abs(packs.saves), f.currency_code) })}
                  </Badge>
                ) : null}
              </div>
              <Heading level="h2" className="tabular-nums">
                {money(w.amount, f.currency_code)}
              </Heading>
              <Text size="small" className="text-ui-fg-subtle">
                {[
                  w.perPiece != null ? tt("packs.perPiece", { amount: money(w.perPiece, f.currency_code) }) : null,
                  w.left > 0 ? tt("packs.left", { amount: short(w.left), unit }) : tt("packs.noneLeft"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
              {w.note ? (
                <Text size="small" className="text-ui-fg-subtle">
                  {w.note}
                </Text>
              ) : null}
              {w.link ? (
                <Button size="small" variant="secondary" className="w-fit" asChild>
                  <Link to={w.link.to}>{tt(w.link.action)}</Link>
                </Button>
              ) : null}
            </div>
          ))}
          <Text size="xsmall" className="text-ui-fg-subtle">
            {tt("packs.withFees")}
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.close")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

/** One kind of work: the makers who priced it; one of them counts. */
const MakerRows = ({
  technique,
  makers,
  pieces,
  onChoose,
}: {
  technique: string
  makers: CostPlanMaker[]
  pieces: number | null
  onChoose: (m: CostPlanMaker) => void
}) => {
  const tt = useText()
  const id = useId()
  const work = technique.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())
  const words = (m: CostPlanMaker) =>
    [
      m.kind === "estimate" ? tt("estimate") : m.kind === "accepted" ? tt("accepted") : null,
      m.for_quantity && pieces && m.for_quantity !== pieces ? tt("pricedFor", { count: m.for_quantity }) : null,
      m.kind === "firm" && m.firm_until ? tt("until", { date: day(m.firm_until) }) : null,
    ]
      .filter(Boolean)
      .join(" · ")

  if (makers.length === 1) {
    const [m] = makers
    return <Line title={`${work} · ${m.maker.name ?? tt("aMaker")}`} text={words(m)} amount={money(m.unit_price, m.currency_code)} />
  }
  return (
    <RadioGroup
      className="flex flex-col gap-y-3 px-4 py-3"
      aria-label={tt("chooseMaker", { work })}
      value={makers.find((m) => m.counted)?.response_id}
      onValueChange={(v) => onChoose(makers.find((m) => m.response_id === v)!)}
    >
      <Text size="small" weight="plus">
        {work}
      </Text>
      {makers.map((m) => (
        <div key={m.response_id} className="flex items-start gap-x-3">
          <RadioGroup.Item value={m.response_id} id={`${id}-${m.response_id}`} />
          <label htmlFor={`${id}-${m.response_id}`} className="min-w-0 flex-1 cursor-pointer">
            <Text size="small" className="break-words">
              {m.maker.name ?? tt("aMaker")}
            </Text>
            {words(m) ? (
              <Text size="small" className="text-ui-fg-subtle">
                {words(m)}
              </Text>
            ) : null}
          </label>
          <Amount>{money(m.unit_price, m.currency_code)}</Amount>
        </div>
      ))}
    </RadioGroup>
  )
}

/** What the partner does themselves, for one piece. */
const OwnWork = ({ designId, own }: { designId: string; own: CostPlan["own_work"] }) => {
  const tt = useText()
  const { mutate, isPending } = useRecalculatePartnerDesignCost(designId, {
    onError: (e) => {
      toast.error(e.message)
    },
  })
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0">
        <Text size="small" weight="plus">
          {tt("ownWork")}
        </Text>
        <Text size="small" className="text-ui-fg-subtle">
          {tt("ownWorkHint")}
        </Text>
      </div>
      <Typed label={tt("aPiece")} value={own?.per_piece ?? null} disabled={isPending} onSave={(v) => mutate({ production_cost: v || null })} />
    </div>
  )
}
