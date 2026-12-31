import { Button, Drawer, RadioGroup, StatusBadge, Text, clx } from "@medusajs/ui"
import { ReactNode, useId, useRef } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import type { EstimateRequest } from "../../../../../hooks/api/partner-estimate-requests"
import {
  type DesignPlan,
  type PlanActionTarget,
  type PlanFabricOption,
  type PlanPhase,
  type PlanStep,
  type Say,
  fabricLine,
  optionLine,
  piecesLine,
  stepDays,
  stepTitle,
  whoText,
} from "../../../../../lib/design-plan"
import { PayEstimateButton } from "../design-estimates-section"
import { SampleDecision } from "../sample-actions"
import { STATE_COLOR } from "./activity-list"
import { BoardPhoto } from "./board-photo"

const PARCEL = ["not_sent", "sent", "on_the_way", "out_for_delivery", "delivered_not_counted", "received", "lost"]
const ABOUT_FABRIC = ["fabric_choose", "fabric_order", "fabric_weave", "fabric_courier", "fabric_count_in"]

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })

/** One activity in full, with the one thing to do about it. */
export const ActivityDrawer = ({
  designId,
  productType,
  plan,
  phase,
  step,
  target,
  requests,
  choosing,
  onChooseFabric,
  onSeePrices,
  onClose,
}: {
  designId: string
  productType?: string | null
  plan: DesignPlan
  phase: PlanPhase
  step: PlanStep
  target: PlanActionTarget | null
  requests: EstimateRequest[]
  /** Another fabric was picked and the server is working the steps out again. */
  choosing: boolean
  onChooseFabric: (materialId: string) => void
  onSeePrices: (requestId: string) => void
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const say = t as unknown as Say
  // It opens already mounted, so it has to be told where the focus goes back to.
  const cameFrom = useRef(typeof document === "undefined" ? null : document.activeElement)
  const options = step.key === "fabric_choose" ? plan.fabric_options ?? [] : []
  const deciding = target?.type === "decide" ? requests.find((r) => r.id === target.requestId) : null
  const parcel = step.parcel
  const row = (label: string, value: ReactNode) => (value ? { label, value } : null)
  const rows = [
    row(t("partner.designs.activity.drawer.who"), whoText(step.who, say)),
    row(
      t("partner.designs.activity.drawer.time"),
      [
        stepDays(step, say),
        step.days && step.days_source !== "none" ? say(`partner.designs.activity.source.${step.days_source}`) : null,
      ]
        .filter(Boolean)
        .join(". ")
    ),
    row(t("partner.designs.activity.drawer.started"), step.started_at && day(step.started_at)),
    row(t("partner.designs.activity.drawer.finished"), step.done_at && day(step.done_at)),
    row(
      t("partner.designs.activity.drawer.parcel"),
      parcel &&
        (parcel.tracking_number && parcel.tracking_available === false && !["received", "lost"].includes(parcel.state)
          ? t("partner.designs.activity.parcel.noTracking")
          : PARCEL.includes(parcel.state) && say(`partner.designs.activity.parcel.${parcel.state}`))
    ),
    row(
      t("partner.designs.activity.drawer.tracking"),
      parcel?.tracking_number &&
        (parcel.tracking_url?.startsWith("https://") ? (
          <a href={parcel.tracking_url} target="_blank" rel="noreferrer" className="text-ui-fg-interactive hover:underline">
            {[parcel.carrier, parcel.tracking_number].filter(Boolean).join(" ")}
          </a>
        ) : (
          [parcel.carrier, parcel.tracking_number].filter(Boolean).join(" ")
        ))
    ),
  ].filter((r): r is NonNullable<typeof r> => !!r)
  const fabric = ABOUT_FABRIC.includes(step.key) || step.key === "make" || step.key === "sample_make"
  const lines = fabric ? [fabricLine(phase, say), piecesLine(phase, say)].filter(Boolean) : []
  const label = step.action ? say(`partner.designs.activity.action.${step.action}`) : ""

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content
        data-testid="activity-details"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (cameFrom.current instanceof HTMLElement) cameFrom.current.focus({ preventScroll: true })
        }}
      >
        <Drawer.Header>
          <Drawer.Title>{stepTitle(step, phase.pieces, say)}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            {say(`partner.designs.activity.about.${step.key}`)}
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          <StatusBadge color={STATE_COLOR[step.state] ?? "grey"} className="self-start">
            {say(`partner.designs.activity.state.${step.state}`)}
          </StatusBadge>

          {options.length ? (
            <FabricChoice options={options} productType={productType} busy={choosing} onChoose={onChooseFabric} />
          ) : null}

          {lines.length ? (
            <div aria-live="polite">
              {lines.map((line) => (
                <Text key={line} size="small" className="break-words">
                  {line}
                </Text>
              ))}
            </div>
          ) : null}

          <div className="shadow-borders-base divide-y rounded-lg">
            {rows.map((r) => (
              <div key={r.label} className="grid grid-cols-[1fr_2fr] items-start gap-x-3 px-4 py-3">
                <Text size="small" leading="compact" weight="plus">
                  {r.label}
                </Text>
                <Text size="small" leading="compact" className="text-ui-fg-subtle min-w-0 break-words" asChild>
                  <span>{r.value}</span>
                </Text>
              </div>
            ))}
          </div>

          {deciding ? <SampleDecision request={deciding} designId={designId} /> : null}
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.close")}
          </Button>
          {target?.type === "link" ? (
            <Button size="small" asChild>
              <Link to={target.to}>{label}</Link>
            </Button>
          ) : target?.type === "external" ? (
            <Button size="small" asChild>
              <a href={target.href} target="_blank" rel="noreferrer">
                {label}
              </a>
            </Button>
          ) : target?.type === "prices" ? (
            <Button size="small" onClick={() => onSeePrices(target.requestId)}>
              {label}
            </Button>
          ) : target?.type === "pay" ? (
            <PayButton requests={requests} responseId={target.responseId} />
          ) : null}
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

const PayButton = ({ requests, responseId }: { requests: EstimateRequest[]; responseId: string }) => {
  const bill = requests.flatMap((r) => r.estimates).find((e) => e.response_id === responseId)?.bill
  return bill ? <PayEstimateButton bill={bill} /> : null
}

/** The fabrics to choose from: how much of each is at the maker, and how many pieces that makes. */
const FabricChoice = ({
  options,
  productType,
  busy,
  onChoose,
}: {
  options: PlanFabricOption[]
  productType?: string | null
  busy: boolean
  onChoose: (materialId: string) => void
}) => {
  const { t } = useTranslation()
  const say = t as unknown as Say
  const id = useId()
  return (
    <RadioGroup
      value={options.find((o) => o.chosen)?.material_id ?? ""}
      onValueChange={onChoose}
      aria-label={t("partner.designs.activity.option.heading")}
      aria-busy={busy}
      className="flex flex-col gap-y-2"
    >
      {options.map((o, i) => (
        <label
          key={o.material_id}
          htmlFor={`${id}-${i}`}
          data-testid={`fabric-${o.material_id}`}
          className={clx(
            "flex cursor-pointer items-center gap-x-3 rounded-lg p-3",
            o.chosen ? "shadow-borders-interactive-with-active bg-ui-bg-base" : "shadow-borders-base hover:bg-ui-bg-base-hover"
          )}
        >
          <span className="flex size-16 shrink-0 overflow-hidden rounded-md">
            {o.photo ? (
              <BoardPhoto key={o.photo} url={o.photo} alt="" />
            ) : (
              <span aria-hidden="true" className="jyt-pic jyt-weave-n" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="txt-compact-small-plus text-ui-fg-base block break-words">{o.title}</span>
            <span id={`${id}-${i}-text`} className="txt-small text-ui-fg-subtle block break-words">
              {optionLine(o, productType, say)}
            </span>
            {o.chosen ? (
              <span className="txt-compact-small-plus text-ui-fg-interactive block">
                {t("partner.designs.activity.option.chosen")}
              </span>
            ) : null}
          </span>
          <RadioGroup.Item id={`${id}-${i}`} value={o.material_id} aria-describedby={`${id}-${i}-text`} className="shrink-0" />
        </label>
      ))}
    </RadioGroup>
  )
}
