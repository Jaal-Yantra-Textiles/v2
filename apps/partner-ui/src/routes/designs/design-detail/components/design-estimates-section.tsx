import { Badge, Button, Container, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { ListSkeleton } from "../../../../components/common/skeleton"
import { InspectionOnJob } from "../../../../components/work-orders/jyt-inspection"
import { CheckDrawer } from "../../../../components/work-orders/run-quality-section"
import { ParcelLine } from "../../../../components/work-orders/parcel-line"
import { RunStagePanel } from "../../../../components/work-orders/run-stage-panel"
import { usePartnerDesignInventory, type PartnerDesignInventoryItem } from "../../../../hooks/api/partner-design-inventory"
import { PartnerDesign } from "../../../../hooks/api/partner-designs"
import {
  EstimateBill,
  EstimateRequest,
  EstimateState,
  MakerEstimate,
  useAcceptEstimate,
  useDesignEstimateRequests,
  useFinishedDesignPrice,
  usePickSampleFabric,
  useWithdrawEstimate,
} from "../../../../hooks/api/partner-estimate-requests"
import { useAttachJytMaterial } from "../../../../hooks/api/partner-jyt-materials"
import { usePayPurchaseBill } from "../../../../hooks/api/partner-purchases"
import { orderRounds, orderStages } from "../../../../lib/design-next-step"
import type { FinishedQuote } from "../../../../lib/finished-price"
import { canChangeAsk, lastSteps } from "../../../../lib/estimate-request-draft"
import { money } from "../../../../lib/payment-submission-money"
import { stepsPayload } from "../../../../lib/run-steps"
import { AcceptEstimateModal, type AcceptChoice } from "./accept-estimate-modal"
import { EstimateDrawer } from "./estimate-drawer"
import { CancelRequest, FullOrderLine, SampleBadge, SampleDecision, SampleFirst } from "./sample-actions"
import { MakerFabricLine, SampleTotalLine } from "./sample-price-lines"

// #2947 — the stage order and the "what next" rule live in the pure lib; the
// path that used to sit here as a row of badges is now the next-step card at
// the top of the page (DesignNextStepSection).
export { orderStages }

/** The DOM id of a stage's block, so the next-step card can scroll to it. */
export const stageAnchorId = (requestId: string) => `stage-${requestId}`

/**
 * #2753 S2c — the producer's estimate requests for this design, each maker's
 * answer side by side. Owner only. S2d/S2e: accepting a firm estimate bills
 * it (50% deposit now, balance later); once the deposit is confirmed the maker
 * gets the job at that price and accepts it.
 */

const openPayLink = (url: string | null, reason?: string | null) => {
  if (url) {
    window.open(url, "_blank", "noopener,noreferrer")
    return
  }
  toast.error(reason ?? "We could not create the payment link. Please try again.")
}

const stepLabel = (kind: string) => (kind === "deposit" ? "deposit" : kind === "balance" ? "balance" : "full amount")

/** Pay what is due on an estimate's bill: reuse the open link, or ask for a fresh one. */
export const PayEstimateButton = ({ bill, currency = "inr" }: { bill: EstimateBill; currency?: string }) => {
  const { mutateAsync, isPending } = usePayPurchaseBill(bill.id)
  if (!bill.due_now) return null
  const pay = async () => {
    if (bill.pay_link) return openPayLink(bill.pay_link)
    await mutateAsync(undefined, {
      onSuccess: ({ bill: b }) => openPayLink(b.pay_link, b.pay_link_reason),
      onError: (e) => toast.error(e.message),
    })
  }
  const label = `Pay ${stepLabel(bill.due_now.kind)} · ${money(bill.due_now.amount, currency)}`
  return (
    <Button size="small" isLoading={isPending} onClick={pay}>
      {label}
    </Button>
  )
}

const STATE_COLOR: Record<EstimateState, "grey" | "green" | "red" | "orange"> = {
  awaiting: "grey",
  firm: "green",
  declined: "red",
  expired: "orange",
  accepted: "green",
  turned_down: "red",
  waiting_sample: "orange",
  replaced: "grey",
}

/**
 * Accepting a maker's estimate and taking an acceptance back, each behind its
 * confirmation. One hook, so the plan table and the board's stage cards ask
 * the same question and do the same thing.
 */
export const useEstimateActions = (designId: string) => {
  const { estimate_requests } = useDesignEstimateRequests(designId)
  const { mutateAsync: accept, isPending: accepting } = useAcceptEstimate(designId)
  const { mutateAsync: pickFabric, isPending: picking } = usePickSampleFabric(designId)
  const { mutateAsync: takeFabric, isPending: takingFabric } = useAttachJytMaterial()
  const { mutateAsync: withdraw, isPending: withdrawing } = useWithdrawEstimate(designId)
  const prompt = usePrompt()
  const { t } = useTranslation()
  // Only a price that can still be accepted has a finished price to show.
  const open = estimate_requests.some(
    (r) => !r.estimates.some((e) => e.state === "accepted") && r.estimates.some((e) => e.state === "firm")
  )
  const { price, isLoading: priceLoading } = useFinishedDesignPrice(designId, open)
  /** With this maker: fabric and making together. Null when there is no fabric to add up. */
  const finishedOf = (e: MakerEstimate): FinishedQuote | null => {
    // A sample's price is shown line by line instead.
    const q = open && e.state === "firm" && !e.sample_price ? price?.quotes.find((x) => x.response_id === e.response_id) : null
    return q && q.fabric_total + q.fabric_elsewhere > 0 ? q : null
  }

  // Accepting opens a modal: the price, the deposit, and the maker's steps.
  const [open_, setOpen] = useState<{ request: EstimateRequest; estimate: MakerEstimate } | null>(null)
  const onAccept = (request: EstimateRequest, estimate: MakerEstimate) => setOpen({ request, estimate })
  // As it stands now: a fabric taken a moment ago must not be taken again.
  const liveRequest = estimate_requests.find((r) => r.id === open_?.request.id)
  const taking = open_
    ? {
        request: liveRequest ?? open_.request,
        estimate: liveRequest?.estimates.find((e) => e.response_id === open_.estimate.response_id) ?? open_.estimate,
      }
    : null

  const confirmAccept = async ({ steps, fabric, take = [], freight_terms_shown, ...choice }: AcceptChoice) => {
    if (!taking) return
    try {
      const stateOf = (r: EstimateRequest) => r.fabric?.find((f) => f.inventory_item_id === fabric)?.asked.state
      // Said again when it is woven to order: the producer saw that and wants it anyway.
      if (fabric && (fabric !== taking.request.fabric_pick?.picked_id || stateOf(taking.request) === "woven_to_order")) {
        const { estimate_request: now } = await pickFabric({ request_id: taking.request.id, inventory_item_id: fabric })
        if (stateOf(taking.request) === "in_stock" && stateOf(now) === "woven_to_order") {
          toast.error(t("partner.designs.samplePrice.ranOut"))
          return
        }
      }
      const lineIds = [...(choice.jyt_material_line_ids ?? [])]
      for (const f of take) {
        const { material } = await takeFabric({
          design_id: designId,
          inventory_item_id: f.inventory_item_id,
          quantity: f.metres_billed,
          terms: "prepaid",
          sample_response_id: taking.estimate.response_id,
          ...(freight_terms_shown ? { freight_terms_shown } : {}),
          ...(f.earmark_id ? { earmark_id: f.earmark_id } : f.location_id ? { location_id: f.location_id } : {}),
        })
        if (material) lineIds.push(material.id)
      }
      const { bill, fabric_waiting = [] } = await accept({
        request_id: taking.request.id,
        response_id: taking.estimate.response_id,
        ...choice,
        ...(lineIds.length ? { jyt_material_line_ids: lineIds } : {}),
        ...stepsPayload(steps),
      })
      setOpen(null)
      // Ran out while they were reading: said before any payment page opens. Pay stays on the estimate.
      const known = taking.estimate.sample_price?.options?.find((o) => o.inventory_item_id === fabric) ?? taking.estimate.sample_price
      const news = fabric_waiting.filter((w) => !known?.fabric_waiting?.some((k) => k.inventory_item_id === w.inventory_item_id))
      if (news.length) {
        toast.warning(t("partner.designs.samplePrice.acceptedWaiting", { names: news.map((w) => w.name).join(", ") }))
        return
      }
      toast.success("Estimate accepted. Pay to send the job to the maker.")
      openPayLink(bill.pay_link, bill.pay_link_reason)
    } catch (err: any) {
      toast.error(err?.message ?? "Could not accept the estimate")
    }
  }

  const acceptModal = taking ? (
    <AcceptEstimateModal
      designId={designId}
      request={taking.request}
      estimate={taking.estimate}
      technique={taking.request.facets.technique}
      laterStage={!!taking.request.after_request_id}
      moreStages={estimate_requests.some((r) => r.after_request_id === taking.request.id)}
      lastSteps={lastSteps(estimate_requests, taking.request.facets.technique)}
      isPending={picking || takingFabric || accepting}
      onAccept={(choice) => void confirmAccept(choice)}
      onClose={() => setOpen(null)}
    />
  ) : null

  const onWithdraw = async (requestId: string, e: MakerEstimate) => {
    const ok = await prompt({
      title: "Withdraw this acceptance?",
      description: `${e.maker.name ?? "The maker"} has not been sent the job yet. Your request opens again so you can accept another estimate. Any fabric on this bill can be paid for on its own again.`,
      confirmText: "Withdraw",
      cancelText: "Keep it",
    })
    if (!ok) return
    try {
      await withdraw({ request_id: requestId })
      toast.success("Acceptance withdrawn")
    } catch (err: any) {
      toast.error(err?.message ?? "Could not withdraw")
    }
  }

  return { onAccept, onWithdraw, accepting, withdrawing, acceptModal, finishedOf, priceLoading, all: estimate_requests }
}

/** "Finished design ₹18,575, ₹464 per piece, fabric included", under a maker's price. */
export const FinishedLine = ({ quote, currency }: { quote: FinishedQuote | null; currency: string }) => {
  const { t } = useTranslation()
  if (!quote) return null
  const total = money(quote.finished_total, currency)
  return (
    <Text size="small" className="mt-1">
      {quote.per_piece != null
        ? t("partner.designs.plan.finished", { total, perPiece: money(quote.per_piece, currency) })
        : t("partner.designs.plan.finishedNoPiece", { total })}
    </Text>
  )
}

export const DesignEstimatesSection = ({ design }: { design: PartnerDesign }) => {
  const { t } = useTranslation()
  const { estimate_requests, isPending } = useDesignEstimateRequests(design.id, !!design.is_owner)
  const actions = useEstimateActions(design.id)
  const { inventory_items: materials } = usePartnerDesignInventory(design.id, { enabled: !!design.is_owner })
  if (!design.is_owner) return null

  const rounds = orderRounds(estimate_requests)
  const cancelled = estimate_requests.filter((r) => r.cancelled_at)

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <div>
          <Heading level="h2">{t("partner.designs.plan.heading")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.designs.plan.text")}
          </Text>
        </div>
        <Button size="small" variant="secondary" className="shrink-0" asChild>
          <Link to="estimate-request">
            {t(estimate_requests.length ? "partner.designs.plan.addStage" : "partner.designs.plan.ask")}
          </Link>
        </Button>
      </div>

      {isPending ? <ListSkeleton rows={2} /> : null}
      {!isPending && !rounds.length ? (
        <Text size="small" className="text-ui-fg-subtle px-6 py-4">
          {t("partner.designs.plan.empty")}
        </Text>
      ) : null}

      {/* The order in hand first; the same design's earlier orders under it. */}
      {rounds
        .map((round, i) => ({ round, n: i + 1 }))
        .reverse()
        .flatMap(({ round, n }) => [
          rounds.length > 1 ? (
            <div key={`round-${n}`} className="bg-ui-bg-subtle px-6 py-2">
              <Text size="small" leading="compact" weight="plus">
                {t("partner.designs.plan.order", { n })}
              </Text>
            </div>
          ) : null,
          ...orderStages(round).map(({ request, stage, after }) => (
            <StageBlock
              key={request.id}
              design={design}
              request={request}
              stage={stage}
              after={after}
              materials={materials}
              actions={actions}
            />
          )),
        ])}
      {cancelled.length ? (
        <div className="flex flex-col gap-y-1 px-6 py-4">
          {cancelled.map((r) => (
            <Text key={r.id} size="small" className="text-ui-fg-muted">
              {t("partner.designs.sample.cancelledLine", {
                count: r.facets.quantity,
                work: r.facets.technique.replace(/_/g, " "),
              })}
              {r.cancel_reason ? ` ${r.cancel_reason}` : ""}
            </Text>
          ))}
        </div>
      ) : null}
      {actions.acceptModal}
    </Container>
  )
}

type EstimateActions = ReturnType<typeof useEstimateActions>

/** One stage: what was asked, each maker's answer in a line, and the job once it is one. */
const StageBlock = ({
  design,
  request: r,
  stage,
  after,
  materials,
  actions,
}: {
  design: PartnerDesign
  request: EstimateRequest
  stage: number
  after: number | null
  materials: PartnerDesignInventoryItem[]
  actions: EstimateActions
}) => {
  const { t } = useTranslation()
  const [reading, setReading] = useState<MakerEstimate | null>(null)
  const f = r.facets
  const firm = r.estimates.filter((e) => e.state === "firm" && e.total != null)
  const taken = r.estimates.find((e) => e.state === "accepted")
  const cheapest = firm.length > 1 ? Math.min(...firm.map((e) => Number(e.total))) : null
  const canAccept = (e: MakerEstimate) => e.state === "firm" && !taken && e.total != null
  // Once a maker is chosen, the others are history.
  const rows = taken ? [taken] : r.estimates

  return (
    <div id={stageAnchorId(r.id)} className="flex scroll-mt-4 flex-col gap-y-4 px-6 py-4">
      <div className="flex flex-col gap-x-4 gap-y-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge size="2xsmall" color="blue">
              {t("partner.designs.askMakers.tabStage", { n: stage })}
            </Badge>
            <Text size="small" leading="compact" weight="plus">
              {f.quantity} × {f.technique.replace(/_/g, " ")}
            </Text>
            <SampleBadge request={r} />
            {r.jyt_inspection ? (
              <Badge size="2xsmall" color="blue">
                {t("partner.designs.inspection.badge")}
              </Badge>
            ) : null}
          </div>
          <Text size="small" className="text-ui-fg-subtle mt-1">
            {[f.size, f.material, after != null ? t("partner.designs.askMakers.review.afterStage", { n: after }) : null]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </div>
        <div className="-ml-2 flex shrink-0 flex-wrap sm:ml-0 sm:justify-end">
          <CancelRequest request={r} designId={design.id} />
          <Button size="small" variant="transparent" asChild>
            {canChangeAsk(r) ? (
              <Link to={`estimate-request/${r.id}/edit`}>{t("partner.designs.plan.change")}</Link>
            ) : (
              <Link to={`estimate-request?after=${r.id}`}>{t("partner.designs.plan.next")}</Link>
            )}
          </Button>
        </div>
      </div>

      <div className="shadow-borders-base divide-y rounded-lg">
        {rows.map((e) => (
          <div
            key={e.response_id}
            data-testid={`estimate-${e.response_id}`}
            className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <button
              type="button"
              className="focus-visible:shadow-borders-focus min-w-0 rounded text-left outline-none"
              aria-label={t("partner.designs.plan.open", { name: e.maker.name ?? "" })}
              onClick={() => setReading(e)}
            >
              <span className="flex flex-wrap items-center gap-2">
                <Text size="small" leading="compact" weight="plus" className="text-ui-fg-interactive">
                  {e.maker.name ?? e.maker.id}
                </Text>
                <Badge size="2xsmall" color={STATE_COLOR[e.state]}>
                  {t(`partner.designs.plan.state.${e.state}`)}
                </Badge>
                {canAccept(e) && cheapest != null && Number(e.total) === cheapest ? (
                  <Badge size="2xsmall" color="blue">
                    {t("partner.designs.plan.lowest")}
                  </Badge>
                ) : null}
              </span>
              {e.total != null ? (
                <Text size="small" className="text-ui-fg-subtle mt-1">
                  {[
                    money(e.total, e.currency_code),
                    e.quantity !== f.quantity && e.quantity != null
                      ? t("partner.designs.plan.forPieces", { count: e.quantity })
                      : null,
                    e.lead_time_days ? t("partner.designs.acceptEstimate.days", { count: e.lead_time_days }) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              ) : null}
              <FullOrderLine estimate={e} />
              <SampleTotalLine request={r} estimate={e} />
              <MakerFabricLine estimate={e} />
              {e.state === "turned_down" && e.turned_down_reason ? (
                <Text size="small" className="text-ui-fg-subtle mt-1 break-words">
                  {t("partner.designs.plan.turnedDownReason", { reason: e.turned_down_reason })}
                </Text>
              ) : null}
            </button>
            <div className="flex shrink-0 flex-wrap items-start gap-2 sm:justify-end">
              <SampleFirst request={r} estimate={e} all={actions.all} designId={design.id} />
              <EstimateAction request={r} estimate={e} canAccept={canAccept(e)} actions={actions} />
            </div>
          </div>
        ))}
      </div>

      <InspectionOnJob inspection={taken?.bill?.inspection} />

      <SampleDecision request={r} designId={design.id} />

      {(taken?.job?.delivery?.parcels ?? [])
        .filter((p) => p.state !== "received" && p.state !== "lost")
        .map((p, i) => (
          <ParcelLine key={i} parcel={p} className="text-ui-fg-subtle txt-small break-words" />
        ))}

      {taken?.job ? (
        <RunStagePanel runId={taken.job.maker_run_id} designId={design.id} materials={materials} />
      ) : null}

      {reading ? (
        <EstimateDrawer
          request={r}
          estimate={reading}
          canAccept={canAccept(reading)}
          isPending={actions.accepting}
          onAccept={() => {
            setReading(null)
            actions.onAccept(r, reading)
          }}
          onClose={() => setReading(null)}
        />
      ) : null}
    </div>
  )
}

/** Until a sample is paid for, another of its fabrics can be picked. */
export const ChangeFabric = ({
  request,
  estimate,
  onChange,
}: {
  request: EstimateRequest
  estimate: MakerEstimate
  onChange: () => void
}) => {
  const { t } = useTranslation()
  if (!request.fabric_pick?.can_change || (estimate.sample_price?.options?.length ?? 0) < 2) return null
  return (
    <Button size="small" variant="secondary" onClick={onChange}>
      {t("partner.designs.samplePrice.changeButton")}
    </Button>
  )
}

/** The one thing to do on an estimate: accept it, pay for it, check the work, or open the job. */
const EstimateAction = ({
  request,
  estimate: e,
  canAccept,
  actions,
}: {
  request: EstimateRequest
  estimate: MakerEstimate
  canAccept: boolean
  actions: EstimateActions
}) => {
  const { t } = useTranslation()
  const [checking, setChecking] = useState(false)
  if (canAccept) {
    return (
      <Button
        size="small"
        variant="secondary"
        className="shrink-0"
        isLoading={actions.accepting}
        onClick={() => actions.onAccept(request, e)}
      >
        {t("partner.designs.plan.accept")}
      </Button>
    )
  }
  if (e.state !== "accepted") return null
  const bill = e.bill

  if (!e.job) {
    if (bill?.job_status !== "awaiting_payment") return null
    return (
      <div className="flex shrink-0 flex-col gap-2 sm:items-end">
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.designs.plan.payFirst")}
        </Text>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="small"
            variant="transparent"
            isLoading={actions.withdrawing}
            onClick={() => actions.onWithdraw(request.id, e)}
          >
            {t("partner.designs.plan.withdraw")}
          </Button>
          <ChangeFabric request={request} estimate={e} onChange={() => actions.onAccept(request, e)} />
          <PayEstimateButton bill={bill} currency={e.currency_code} />
        </div>
      </div>
    )
  }

  const status = e.job.maker_run_status
  const step = JOB_STEPS.find((k) => k === status)
  const fault = bill?.job_state === "fault_asked" || bill?.job_state === "fault_with_jyt" ? bill.job_state : null
  const toCheck = !fault && !!bill?.balance_on_hold && !!bill.quality_check_task_id && !bill.rework_task_id
  return (
    <div className="flex shrink-0 flex-col gap-2 sm:items-end">
      <Text size="small" className="text-ui-fg-subtle sm:text-right">
        {fault
          ? t(`partner.workOrders.quality.fault.producer.${fault}`)
          : bill?.rework_task_id
          ? t("partner.workOrders.quality.makerReworking", { n: bill.reworks_used, max: bill.reworks_allowed })
          : step
            ? t(`partner.designs.plan.job.${step}`)
            : null}
        {bill?.due_now && bill.balance_on_hold ? (
          <span className="block">
            {t("partner.designs.plan.balanceLater", { amount: money(bill.due_now.amount, e.currency_code) })}
          </span>
        ) : null}
      </Text>
      <div className="flex flex-wrap items-center gap-2">
        {e.job.producer_run_id ? (
          <Button size="small" variant={toCheck ? "transparent" : "secondary"} asChild>
            <Link to={`/production-runs/${e.job.producer_run_id}`}>{t("partner.designs.plan.viewJob")}</Link>
          </Button>
        ) : null}
        {toCheck ? (
          <Button size="small" onClick={() => setChecking(true)}>
            {t("partner.workOrders.quality.check")}
          </Button>
        ) : bill?.due_now && !bill.balance_on_hold ? (
          <PayEstimateButton bill={bill} currency={e.currency_code} />
        ) : null}
      </div>
      {checking && bill ? (
        <CheckDrawer
          job={{ id: bill.job_id, reworks_used: bill.reworks_used, reworks_allowed: bill.reworks_allowed, is_sample: request.purpose === "sample", inspection: bill.inspection }}
          runId={e.job.maker_run_id}
          onClose={() => setChecking(false)}
        />
      ) : null}
    </div>
  )
}

const JOB_STEPS = [
  "sent_to_partner",
  "approved",
  "in_progress",
  "completed",
  "cancelled",
  "awaiting_reassignment",
] as const
