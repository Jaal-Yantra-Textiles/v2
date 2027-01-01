import { Badge, Button, Checkbox, FocusModal, Heading, Label, RadioGroup, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { InfoLayer } from "../../../../components/common/info-layer"
import { ListSkeleton } from "../../../../components/common/skeleton"
import { StackedModalProvider } from "../../../../components/modals/stacked-modal-provider"
import { InspectionSwitch } from "../../../../components/work-orders/jyt-inspection"
import { RunStepsPicker } from "../../../../components/work-orders/run-steps-picker"
import { useCourierTerms, useFinishedDesignPrice, type EstimateRequest, type MakerEstimate, type SampleFabricLine } from "../../../../hooks/api/partner-estimate-requests"
import { useDesignJytMaterials } from "../../../../hooks/api/partner-jyt-materials"
import { useRequestInspection, useSetInspection } from "../../../../hooks/api/partner-inspection"
import { usePartnerTaskTemplates } from "../../../../hooks/api/partner-task-templates"
import { chosenPrice, fabricRows, startTicked, type FabricRow, type PayMode } from "../../../../lib/finished-price"
import { money } from "../../../../lib/payment-submission-money"
import { resolveRunSteps } from "../../../../lib/run-steps"
import { priceFor, sampleRows, TAKE } from "../../../../lib/sample-price"
import { FabricChoice, FabricSource, SampleLines } from "./sample-price-lines"

export type AcceptChoice = {
  steps: string[] | null
  payment_mode: PayMode
  jyt_material_line_ids?: string[]
  purchase_ids?: string[]
  /** On a sample: the fabric it is made from, when it is a choice. */
  fabric?: string
  /** Made in the maker's own fabric instead. */
  maker_fabric_offer_id?: string
  /** JYT fabric to take for it first. */
  take?: SampleFabricLine[]
  /** The job's amount as shown. */
  expected_amount?: number
  /** They read here that the courier is theirs: of the finished pieces, and of JYT's fabric. */
  courier_terms_shown?: true
  freight_terms_shown?: true
  /** JYT's inspection as shown, 0 for none. */
  expected_inspection_amount?: number
}

/** Taking a maker's estimate: the fabric to pay for with it, what it costs, and the steps the maker works through. */
export const AcceptEstimateModal = ({
  designId,
  request,
  estimate,
  technique,
  laterStage,
  moreStages,
  lastSteps,
  isPending,
  onAccept,
  onClose,
}: {
  designId: string
  request: EstimateRequest
  estimate: MakerEstimate
  technique: string
  /** This stage follows another: its bill is for the work only. */
  laterStage: boolean
  /** Other stages follow this one. */
  moreStages: boolean
  /** The steps picked for this kind of work on the design before; the job starts from them. */
  lastSteps?: string[] | null
  isPending: boolean
  onAccept: (choice: AcceptChoice) => void
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const [steps, setSteps] = useState<string[] | null>(null)
  const { data: templates } = usePartnerTaskTemplates(technique)
  const [reused, setReused] = useState(false)
  useEffect(() => {
    if (!templates || !lastSteps?.length) return
    // Steps removed since are left out; with none left, JYT's own apply.
    const kept = resolveRunSteps(templates.task_templates, templates.default_ids ?? [], lastSteps).steps.map(
      (x) => x.id
    )
    if (!kept.length) return
    setSteps((now) => now ?? kept)
    setReused(true)
    // Once, when the steps arrive: later edits are the producer's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!templates])

  const { price, isPending: reading, isError } = useFinishedDesignPrice(designId, !laterStage)
  // Null until she changes a tick: this design's own fabric is ticked for her.
  const [picked, setPicked] = useState<string[] | null>(null)
  const [mode, setMode] = useState<PayMode>("deposit")
  const { courier, isPending: readingCourier, isFetching: courierMoving } = useCourierTerms(designId, request.id, estimate.response_id)
  const { freight, isLoading: readingFreight } = useDesignJytMaterials(designId, { enabled: !!estimate.sample_price })
  // Never accepted before the courier terms are on the screen.
  const loading = (!laterStage && reading) || readingCourier || readingFreight
  // A sample: its own lines, and maybe a choice of fabrics. One must be picked.
  // The maker's own fabric in place of it: then its price is the rest, without the fabric replaced.
  const own = estimate.maker_fabric ?? null
  const [ownPicked, setOwnPicked] = useState(false)
  const theirs = own && (own.required || ownPicked) ? own : null
  const sample = (theirs ? theirs.sample_price : estimate.sample_price) ?? null
  const [fabric, setFabric] = useState<string | null>(request.fabric_pick?.picked_id ?? null)
  const chosen = sample ? priceFor(sample, fabric) : null
  const changing = estimate.state === "accepted"
  const known = laterStage
    ? []
    : withoutLines(theirs?.replaced_line_ids, fabricRows(
        price?.quotes.find((q) => q.response_id === estimate.response_id),
        price?.fabric ?? []
      ))
  const rows = sample ? sampleRows(known, sample, chosen) : known
  const ticked = picked ?? startTicked(rows)
  // Once accepted it is on the bill and can no longer change.
  const { inspection, isPending: readingInspection } = useRequestInspection(designId, request.id, !changing)
  const setInspection = useSetInspection(designId, request.id)
  const answered = inspection?.quotes.find((q) => q.response_id === estimate.response_id) ?? null
  // The maker's own fabric changes what the order is worth, and so the fee.
  const quote = theirs ? answered?.own_fabric ?? answered : answered
  const inspected = !changing && !!inspection?.wanted
  const sum = chosenPrice({
    making: theirs ? theirs.job_amount : sample ? chosen?.job?.amount ?? 0 : estimate.total,
    pieces: estimate.quantity,
    rows,
    ticked,
    inspection: inspected ? quote?.price?.amount ?? 0 : 0,
  })
  const toggle = (key: string, on: boolean) => setPicked(on ? [...ticked, key] : ticked.filter((k) => k !== key))

  const cur = estimate.currency_code
  const m = (n: number | null) => money(n, cur)
  const name = estimate.maker.name ?? t("partner.designs.acceptEstimate.aMaker")
  const facts: Array<[string, string]> = [
    [t("partner.designs.acceptEstimate.pieces"), String(estimate.quantity ?? "—")],
    ...(estimate.lead_time_days
      ? [
          [
            t("partner.designs.acceptEstimate.time"),
            t("partner.designs.acceptEstimate.days", { count: estimate.lead_time_days }),
          ] as [string, string],
        ]
      : []),
    ...(!sample && (sum.fabric > 0 || sum.inspection > 0 || theirs)
      ? ([
          [t("partner.designs.acceptEstimate.making"), m(sum.making - (theirs?.amount ?? 0))],
          ...(theirs ? [[t("partner.designs.makerFabric.withGst"), m(theirs.amount)]] : []),
        ] as Array<[string, string]>)
      : []),
    ...(!sample && sum.fabric > 0 ? ([[t("partner.designs.acceptEstimate.fabricTotal"), m(sum.fabric)]] as Array<[string, string]>) : []),
    ...(sum.inspection > 0 ? ([[t("partner.designs.inspection.line"), m(sum.inspection)]] as Array<[string, string]>) : []),
    ...(sample && !chosen
      ? []
      : ([[t(sample ? "partner.designs.samplePrice.toPay" : "partner.designs.acceptEstimate.total"), m(sum.total)]] as Array<[string, string]>)),
    ...(!sample && sum.per_piece != null
      ? [
          [
            t(
              sum.elsewhere > 0
                ? "partner.designs.acceptEstimate.perPieceAll"
                : "partner.designs.acceptEstimate.perPiece"
            ),
            m(sum.per_piece),
          ] as [string, string],
        ]
      : []),
  ]
  const now = mode === "full" ? sum.total : sum.deposit_now
  const blocked = theirs?.blocked ?? null
  const waiting = !!blocked || !!sample && (!chosen?.job || (changing && fabric === request.fabric_pick?.picked_id))
  const take = sample && chosen?.job ? chosen.fabric.filter((f) => !f.taken && ticked.includes(`${TAKE}${f.inventory_item_id}`)) : []
  /** Asked for, and nobody can say what it costs yet: the reason stands beside the switch. */
  const inspectionOpen = !changing && (readingInspection || setInspection.isPending || courierMoving || (inspected && !quote?.price))
  const switchInspection = (on: boolean) => setInspection.mutate(on, { onError: (e) => toast.error(e.message) })
  const accept = () =>
    onAccept({
      steps,
      payment_mode: mode,
      ...sum.ids,
      ...(courier?.who_pays === "producer" ? { courier_terms_shown: true } : {}),
      ...(take.length && freight?.producer_share === 1 ? { freight_terms_shown: true } : {}),
      ...(inspection ? { expected_inspection_amount: sum.inspection } : {}),
      ...(sample && chosen?.job
        ? {
            ...(request.fabric_pick && fabric && !theirs ? { fabric } : {}),
            take,
            expected_amount: chosen.job.amount,
          }
        : {}),
      ...(theirs ? { maker_fabric_offer_id: theirs.offer_id, expected_amount: sum.making } : {}),
    })

  return (
    <FocusModal open onOpenChange={(open) => !open && onClose()}>
      <FocusModal.Content>
        <StackedModalProvider onOpenChange={() => {}}>
          <FocusModal.Header />
          <FocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto">
            <div className="flex w-full max-w-[640px] flex-col gap-y-8 px-4 py-10 sm:py-16">
              <div className="flex flex-col gap-y-1">
                <FocusModal.Title asChild>
                  <Heading>{t(changing ? "partner.designs.samplePrice.change" : "partner.designs.acceptEstimate.heading", { name })}</Heading>
                </FocusModal.Title>
                <FocusModal.Description asChild>
                  <Text size="small" className="text-ui-fg-subtle">
                    {t(changing ? "partner.designs.samplePrice.changeText" : "partner.designs.acceptEstimate.text")}
                  </Text>
                </FocusModal.Description>
                <InfoLayer
                  id="how-paying-works"
                  link={t("partner.designs.acceptEstimate.how")}
                  title={t("partner.designs.acceptEstimate.how")}
                >
                  {(["how1", "how2", "how3", "how4", "how5"] as const).map((k) => (
                    <Text key={k} size="small">
                      {t(`partner.designs.acceptEstimate.${k}`)}
                    </Text>
                  ))}
                </InfoLayer>
              </div>

              {own ? (
                <FabricSource
                  own={own}
                  currency={cur}
                  value={!!theirs}
                  onChange={(v) => {
                    setOwnPicked(v)
                    setPicked(null)
                  }}
                />
              ) : null}

              {sample?.options ? (
                <FabricChoice
                  request={request}
                  options={sample.options}
                  currency={cur}
                  value={fabric}
                  onChange={(id) => {
                    setFabric(id)
                    setPicked(null)
                  }}
                />
              ) : sample ? (
                <div className="shadow-borders-base rounded-lg p-4">
                  <SampleLines price={sample} currency={cur} own={theirs} />
                </div>
              ) : null}

              {loading ? <ListSkeleton rows={2} /> : null}
              {!laterStage && (isError || price?.fabric_read === false) ? (
                <Text size="small" className="text-ui-fg-subtle">
                  {t("partner.designs.acceptEstimate.fabricUnread")}
                </Text>
              ) : null}
              {rows.length && !waiting ? (
                <div className="flex flex-col gap-y-3">
                  <div>
                    <Text size="small" leading="compact" weight="plus">
                      {t("partner.designs.acceptEstimate.fabric")}
                    </Text>
                    <Text size="small" className="text-ui-fg-subtle">
                      {t("partner.designs.acceptEstimate.fabricText")}
                    </Text>
                  </div>
                  <div className="shadow-borders-base divide-y rounded-lg">
                    {rows.map((r) => (
                      <FabricLine
                        key={r.key}
                        row={r}
                        amount={m(r.amount)}
                        checked={r.can_add && ticked.includes(r.key)}
                        onChange={(on) => toggle(r.key, on)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {!changing && readingInspection ? <ListSkeleton rows={1} /> : null}
              {!changing && inspection && (inspection.can_change || inspection.wanted) ? (
                <InspectionSwitch
                  checked={inspection.wanted}
                  sentTo={inspection.sent_to}
                  disabled={setInspection.isPending || !inspection.can_change}
                  onChange={switchInspection}
                >
                  <Text size="small" data-testid="inspection-price">
                    {quote?.price
                      ? t("partner.designs.inspection.amount", { amount: m(quote.price.amount) })
                      : quote?.why ?? inspection.blocked}
                  </Text>
                </InspectionSwitch>
              ) : null}

              {loading ? null : (
                <div className="flex flex-col gap-y-4">
                  <div className="shadow-borders-base divide-y rounded-lg">
                    {facts.map(([label, value]) => (
                      <div key={label} className="grid grid-cols-2 items-center px-4 py-3">
                        <Text size="small" leading="compact" weight="plus">
                          {label}
                        </Text>
                        <Text size="small" leading="compact" className="text-ui-fg-subtle">
                          {value}
                        </Text>
                      </div>
                    ))}
                  </div>
                  {waiting ? null : (
                    <RadioGroup value={mode} onValueChange={(v) => setMode(v as PayMode)}>
                      <RadioGroup.ChoiceBox
                        value="deposit"
                        label={t("partner.designs.acceptEstimate.payDeposit")}
                        description={t(
                          sum.inspection > 0
                            ? sum.fabric > 0
                              ? "partner.designs.inspection.depositFabric"
                              : "partner.designs.inspection.deposit"
                            : sum.fabric > 0
                            ? "partner.designs.acceptEstimate.payDepositFabricText"
                            : "partner.designs.acceptEstimate.payDepositText",
                          { now: m(sum.deposit_now), balance: m(sum.balance) }
                        )}
                      />
                      <RadioGroup.ChoiceBox
                        value="full"
                        label={t("partner.designs.acceptEstimate.payNow")}
                        description={t("partner.designs.acceptEstimate.payNowText", { amount: m(sum.total) })}
                      />
                    </RadioGroup>
                  )}
                  {courier ? (
                    <div className="flex flex-col gap-y-1" data-testid="courier-terms">
                      <Text size="small" leading="compact" weight="plus">
                        {t("partner.designs.acceptEstimate.courier")}
                      </Text>
                      <Text size="small" className="text-ui-fg-subtle">
                        {courier.text}
                      </Text>
                      {courier.own_courier_text ? (
                        <Text size="small" className="text-ui-fg-subtle">
                          {courier.own_courier_text}
                        </Text>
                      ) : null}
                      {take.length && freight ? (
                        <Text size="small" className="text-ui-fg-subtle">
                          {t("partner.designs.acceptEstimate.courierFabric")} {freight.text}
                        </Text>
                      ) : null}
                    </div>
                  ) : null}
                  {laterStage || moreStages ? (
                    <Text size="small" className="text-ui-fg-subtle">
                      {t(
                        laterStage
                          ? "partner.designs.acceptEstimate.laterStage"
                          : "partner.designs.acceptEstimate.moreStages"
                      )}
                    </Text>
                  ) : null}
                </div>
              )}

              <div className="flex flex-col gap-y-2">
                <RunStepsPicker technique={technique} value={steps} onChange={setSteps} />
                {reused ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("partner.designs.acceptEstimate.sameSteps")}
                  </Text>
                ) : null}
              </div>
            </div>
          </FocusModal.Body>
          <FocusModal.Footer>
            <Button size="small" variant="secondary" onClick={onClose}>
              {t("actions.cancel")}
            </Button>
            <Button
              size="small"
              isLoading={isPending}
              disabled={loading || waiting || inspectionOpen}
              onClick={accept}
            >
              {waiting && sample?.options
                ? t(changing ? "partner.designs.samplePrice.pickAnother" : "partner.designs.samplePrice.pickFirst")
                : loading || waiting
                ? t("partner.designs.plan.accept")
                : t("partner.designs.acceptEstimate.confirm", { amount: m(now) })}
            </Button>
          </FocusModal.Footer>
        </StackedModalProvider>
      </FocusModal.Content>
    </FocusModal>
  )
}

/** Fabric the maker's own makes unneeded is not offered for this bill. */
const withoutLines = (ids: string[] | undefined, rows: FabricRow[]) =>
  ids?.length ? rows.filter((r) => !r.material_ids.some((id) => ids.includes(id))) : rows

const STATE_WORDS = { part_paid: "partPaid", paid: "paid", on_account: "onAccount" } as const

/** One fabric: a tick box when it can go on this bill, else why it does not. */
const FabricLine = ({
  row,
  amount,
  checked,
  onChange,
}: {
  row: FabricRow
  amount: string
  checked: boolean
  onChange: (on: boolean) => void
}) => {
  const { t } = useTranslation()
  const id = `fabric-${row.key}`
  const about = [
    row.seller.name,
    row.can_add && !row.for_this_design ? t("partner.designs.acceptEstimate.notTied") : null,
  ]
    .filter(Boolean)
    .join(" · ")
  return (
    <div className="flex items-start gap-x-3 px-4 py-3">
      <Checkbox id={id} checked={checked} disabled={!row.can_add} onCheckedChange={(v) => onChange(v === true)} />
      <div className="min-w-0 flex-1">
        <Label htmlFor={id} size="small" weight="plus" className="block break-words leading-5">
          {row.title}
        </Label>
        {about ? (
          <Text size="small" className="text-ui-fg-subtle">
            {about}
          </Text>
        ) : null}
        {row.state === "unpaid" && row.reason ? (
          <Text size="small" className="text-ui-fg-subtle">
            {row.reason}
          </Text>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-y-1">
        <Text size="small" leading="compact">
          {amount}
        </Text>
        {row.state !== "unpaid" ? (
          <Badge size="2xsmall" color="green">
            {t(`partner.designs.acceptEstimate.${STATE_WORDS[row.state]}`)}
          </Badge>
        ) : null}
      </div>
    </div>
  )
}
