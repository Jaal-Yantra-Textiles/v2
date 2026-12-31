import {
  Badge,
  Button,
  Checkbox,
  Heading,
  Input,
  Label,
  ProgressStatus,
  ProgressTabs,
  Select,
  Text,
  Textarea,
  clx,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { TFunction } from "i18next"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useParams, useSearchParams } from "react-router-dom"

import { InfoLayer } from "../../../components/common/info-layer"
import { FormSkeleton, ListSkeleton } from "../../../components/common/skeleton"
import { MakerCard } from "../../../components/makers/maker-card"
import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { InspectionSwitch, useInspectionRule } from "../../../components/work-orders/jyt-inspection"
import { usePartnerCapabilityRates } from "../../../hooks/api/partner-capability-rates"
import { usePartnerDesignInventory } from "../../../hooks/api/partner-design-inventory"
import { usePartnerDesign } from "../../../hooks/api/partner-designs"
import {
  useCreateEstimateRequestBatch,
  useDesignEstimateRequests,
} from "../../../hooks/api/partner-estimate-requests"
import { useDraftInspection } from "../../../hooks/api/partner-inspection"
import { useDesignJytMaterials, useJytMaterials } from "../../../hooks/api/partner-jyt-materials"
import { MakerMatch, useSearchMakers } from "../../../hooks/api/partner-makers"
import { lineRawMaterial } from "../../../lib/design-board"
import {
  MAX_MAKERS_PER_STAGE,
  MAX_PHOTOS_PER_STAGE,
  MAX_STAGES,
  StageDraft,
  StageGap,
  OrderDraft,
  againStages,
  designDefaults,
  materialRows,
  materialWords,
  newOrder,
  newStage,
  orderFrom,
  sampleFirstDraft,
  orderProblem,
  stageGaps,
  stageProblem,
  stageQuantity,
  toBatchPayload,
} from "../../../lib/estimate-request-draft"
import { orderRounds, orderStages } from "../../../lib/design-next-step"
import { draftInspectionQuestion } from "../../../lib/inspection"
import { money as rupees } from "../../../lib/payment-submission-money"
import { OrderStep } from "./order-step"

/**
 * #2753 S2c / #2947 — a producer asks makers to price this design.
 *
 * First what is being ordered (a sample or the full order, how many, made from
 * what), then one step per STAGE of the work (stitching, then embroidery, …),
 * then a last step that shows what every maker will get, and one Send. Each
 * stage is still its own estimate request to up to five makers, so their
 * prices compare; the form only stops the partner filling the same things in
 * twice and sending a stage with nothing to price from:
 *
 *  - every stage starts from the design (sizes, materials, description,
 *    photos) and from the stage before it;
 *  - a stage with no material, sizes or photo is named on the last step, and
 *    Send asks first.
 *
 * The ask is FACETS (work, pieces, size, material, …), not a paragraph, so the
 * answers compare and can be remembered.
 */

const ORDER = "order"
const REVIEW = "review"
const stageTab = (i: number) => `stage-${i}`

type Photo = { id: string; url: string }
type Technique = { slug: string; label: string }

const money = (v: number, ccy = "inr") => `${ccy.toUpperCase()} ${Number(v).toLocaleString()}`

const cardPrice = (t: TFunction, m: MakerMatch, technique: string, qty: number) => {
  const rates = m.rates.filter((r) => r.technique === technique)
  const r = rates.find((x) => x.fits_quantity) ?? rates[0]
  if (!r) return t("partner.designs.askMakers.makers.noCard")
  const perPiece = r.unit === "piece" || r.unit === "set"
  const total = perPiece ? r.price_low * qty + (r.setup_fee ?? 0) : null
  return [
    t("partner.designs.askMakers.makers.perUnit", { price: money(r.price_low, r.currency_code), unit: r.unit }),
    r.setup_fee ? t("partner.designs.askMakers.makers.setup", { price: money(r.setup_fee, r.currency_code) }) : null,
    total != null
      ? t("partner.designs.askMakers.makers.approx", { price: money(total, r.currency_code), count: qty })
      : null,
    r.lead_days != null ? t("partner.designs.askMakers.makers.days", { count: r.lead_days }) : null,
  ]
    .filter(Boolean)
    .join(" · ")
}

/** What they usually ask for a piece of this work, in rupees; null when their list does not say. */
const pieceRate = (m: MakerMatch, technique: string, qty: number) => {
  const rates = m.rates.filter((r) => r.technique === technique)
  const r = rates.find((x) => x.fits_quantity) ?? rates[0]
  return r && qty > 0 && ["piece", "set"].includes(r.unit) && r.currency_code.toLowerCase() === "inr"
    ? { each: Number(r.price_low), setup: Number(r.setup_fee ?? 0) }
    : null
}

const workLabel = (techniques: Technique[], slug: string) =>
  techniques.find((x) => x.slug === slug)?.label ?? slug.replace(/_/g, " ")

const gapList = (t: TFunction, gaps: StageGap[]) =>
  gaps.map((g) => t(`partner.designs.askMakers.gaps.${g}`)).join(", ")

export const DesignEstimateRequest = () => {
  const { id } = useParams()
  return <RouteFocusModal>{id && <EstimateRequestForm designId={id} />}</RouteFocusModal>
}

const EstimateRequestForm = ({ designId }: { designId: string }) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const prompt = usePrompt()
  const { techniques } = usePartnerCapabilityRates()

  // #2935 — "Add next stage" opens this form with ?after=<request id>: the
  // first stage here waits for that earlier maker's pieces.
  const [searchParams] = useSearchParams()
  const afterId = searchParams.get("after")
  // "Order again" opens it with ?again=<the producer's run, or a request>.
  const againId = searchParams.get("again")
  // "Ask for a sample first" opens it with ?sample_first=<the maker's full-order price>.
  const firstId = searchParams.get("sample_first")
  const { estimate_requests: earlierRequests, isPending: earlierPending } = useDesignEstimateRequests(
    designId,
    !!afterId || !!againId || !!firstId
  )
  const earlier = afterId ? earlierRequests.find((r) => r.id === afterId) ?? null : null

  // What the design already says: carried into every stage.
  const { design, isPending: designPending } = usePartnerDesign(designId)
  const { inventory_items: bom, isPending: bomPending } = usePartnerDesignInventory(designId)
  const defaults = useMemo(
    () =>
      designDefaults(
        design,
        bom.map((l) => lineRawMaterial(l)?.name || l.inventory_item?.title)
      ),
    [design, bom]
  )
  const photos = useMemo<Photo[]>(
    () =>
      (((design as any)?.media_files ?? []) as Array<{ id?: string; url?: string }>)
        .filter((m): m is Photo => !!m?.id && !!m?.url)
        .slice(0, MAX_PHOTOS_PER_STAGE),
    [design]
  )

  // The design's material lines, and which of them come from JYT.
  const { materials: offers, isPending: offersPending } = useJytMaterials()
  const { materials: jytLines, isPending: jytPending } = useDesignJytMaterials(designId)
  const lines = useMemo(
    () =>
      bom.map((l) => {
        const raw = lineRawMaterial(l)
        const title = l.inventory_item?.title ?? ""
        return {
          inventory_item_id: l.inventory_item_id,
          name: raw?.name || title,
          planned_quantity: l.planned_quantity,
          metres: /^met(er|re)s?$/i.test((raw?.unit_of_measure ?? "").trim()),
          fromJyt:
            offers.some((o) => o.id === l.inventory_item_id) ||
            jytLines.some((x) => ["awaiting_payment", "active"].includes(x.status) && !!title && x.title === title),
        }
      }),
    [bom, offers, jytLines]
  )

  // The first stage is made once, when the design and its materials are in, so
  // a late answer never overwrites what the partner has typed.
  const [stages, setStages] = useState<StageDraft[] | null>(null)
  const [order, setOrder] = useState<OrderDraft>(newOrder())
  const ready =
    !designPending && !bomPending && !offersPending && !jytPending && ((!againId && !afterId && !firstId) || !earlierPending)
  useEffect(() => {
    if (!ready || stages) return
    const sample = firstId ? sampleFirstDraft(earlierRequests, firstId, lines, photos.map((p) => p.id)) : null
    if (sample) {
      setOrder(sample.order)
      setStages([sample.stage])
      return
    }
    const rounds = orderRounds(earlierRequests).map((r) => orderStages(r).map((x) => x.request))
    const again = againId ? againStages(rounds, againId, photos.map((p) => p.id)) : null
    // Carrying on from an earlier stage, or the same again: what that was for.
    const from = earlier ?? (again ? rounds.flat().find((r) => r.facets.technique === again[0].technique && (r.id === againId || r.estimates.some((e) => e.job?.producer_run_id === againId))) : null)
    const first = from ? orderFrom(from, lines) : newOrder(materialRows(lines))
    setOrder(first)
    setStages(again ?? [{ ...newStage(defaults), quantity: first.pieces }])
  }, [ready, stages, defaults, againId, firstId, earlier, earlierRequests, photos, lines])

  // Fabric taken from JYT while the form is open joins the list.
  useEffect(() => {
    if (stages) setOrder((o) => ({ ...o, materials: materialRows(lines, o.materials) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines])

  /** The pieces and the materials are the order's: stages that had the old number follow it. */
  const changeOrder = (next: OrderDraft) => {
    setStages((all) =>
      (all ?? []).map((s, i) => ({
        ...s,
        quantity: !s.quantity || s.quantity === order.pieces ? next.pieces : s.quantity,
        ...(i === 0 && !afterId ? { material: materialWords(next) } : {}),
      }))
    )
    setOrder(next)
  }

  const [tab, setTab] = useState<string>(ORDER)
  const send = useCreateEstimateRequestBatch(designId)

  if (!stages) {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <RouteFocusModal.Header />
        <RouteFocusModal.Body className="flex-1 overflow-hidden">
          <FormSkeleton fields={5} className="mx-auto max-w-[720px] px-6 py-8" />
        </RouteFocusModal.Body>
      </div>
    )
  }

  const last = stages.length - 1
  /** The sample stands before a price: what it is for, the work and the maker are settled. */
  const sampleFirst = !!firstId && earlierRequests.some((r) => r.estimates.some((e) => e.response_id === firstId))
  /** Where a tab stands: the order, then the stages, then the review. */
  const place = (x: string) => (x === ORDER ? -1 : x === REVIEW ? stages.length : Number(x.replace("stage-", "")))
  const current = place(tab)
  const onStage = current >= 0 && current <= last
  const patch = (i: number, change: Partial<StageDraft>) =>
    setStages((all) => (all ?? []).map((s, idx) => (idx === i ? { ...s, ...change } : s)))

  const problemText = (s: StageDraft) => {
    const p = stageProblem(s)
    return p ? t(`partner.designs.askMakers.problems.${p}`) : null
  }

  const orderText = () => {
    const p = orderProblem(order)
    return p ? t(`partner.designs.askMakers.problems.${p}`) : null
  }

  /** Leave a step only when it can be sent: the partner fixes it while it is in front of them. */
  const leave = (i: number) => {
    const p = i < 0 ? orderText() : problemText(stages[i])
    if (p) toast.error(p)
    return !p
  }

  const goTo = (next: string) => {
    // Going BACK is always allowed; going forward checks the stage being left.
    if (current <= last && place(next) > current && !leave(current)) return
    setTab(next)
  }

  const addStage = () => {
    if (!onStage || !leave(current) || stages.length >= MAX_STAGES) return
    setStages([...stages, newStage(defaults, stages[stages.length - 1])])
    setTab(stageTab(stages.length))
  }

  const removeStage = (i: number) => {
    setStages(stages.filter((_, idx) => idx !== i))
    setTab(stageTab(Math.max(0, i - 1)))
  }

  const makerCount = stages.reduce((n, s) => n + s.makers.length, 0)

  const submit = async () => {
    if (orderProblem(order)) {
      toast.error(orderText()!)
      setTab(ORDER)
      return
    }
    const bad = stages.findIndex((s) => stageProblem(s))
    if (bad >= 0) {
      toast.error(problemText(stages[bad])!)
      setTab(stageTab(bad))
      return
    }
    // #2947 — never send a bare request without saying so first.
    const bare = stages
      .map((s, i) => ({ s, i, gaps: stageGaps(s) }))
      .filter((x) => x.gaps.length)
    if (bare.length) {
      const ok = await prompt({
        title: t("partner.designs.askMakers.confirmBare.title"),
        description: t("partner.designs.askMakers.confirmBare.description", {
          lines: bare
            .map((x) =>
              t("partner.designs.askMakers.confirmBare.line", {
                n: x.i + 1,
                work: workLabel(techniques, x.s.technique),
                list: gapList(t, x.gaps),
              })
            )
            .join(" "),
        }),
        confirmText: t("partner.designs.askMakers.confirmBare.confirm"),
        cancelText: t("partner.designs.askMakers.confirmBare.cancel"),
        variant: "confirmation",
      })
      if (!ok) return
    }
    await send.mutateAsync(toBatchPayload(stages, afterId, order, sampleFirst ? firstId : null), {
      onSuccess: (out) => {
        const asked = out.estimate_requests.reduce((n, r) => n + r.estimates.length, 0)
        toast.success(t("partner.designs.askMakers.sent", { count: asked }))
        for (const miss of out.not_sent ?? []) {
          toast.error(t("partner.designs.askMakers.partlySent", { n: miss.stage + 1, message: miss.message }))
        }
        handleSuccess()
      },
      onError: (e) => toast.error(e.message),
    })
  }

  const status = (i: number): ProgressStatus =>
    current === i ? "in-progress" : stageProblem(stages[i]) ? "not-started" : "completed"

  return (
    <ProgressTabs value={tab} onValueChange={goTo} className="flex h-full flex-col overflow-hidden">
      <RouteFocusModal.Header>
        <div className="-my-2 w-full min-w-0 border-l">
          {/* Stages are added as the partner goes, so the tabs scroll sideways
              on a phone instead of squeezing. */}
          <ProgressTabs.List className="flex w-full overflow-x-auto">
            <ProgressTabs.Trigger
              value={ORDER}
              status={tab === ORDER ? "in-progress" : orderProblem(order) ? "not-started" : "completed"}
              className="shrink-0"
            >
              {t("partner.designs.askMakers.tabOrder")}
            </ProgressTabs.Trigger>
            {stages.map((s, i) => (
              <ProgressTabs.Trigger key={i} value={stageTab(i)} status={status(i)} className="shrink-0">
                {t("partner.designs.askMakers.tabStage", { n: i + 1 })}
                {s.technique ? ` · ${workLabel(techniques, s.technique)}` : ""}
              </ProgressTabs.Trigger>
            ))}
            <ProgressTabs.Trigger
              value={REVIEW}
              status={tab === REVIEW ? "in-progress" : "not-started"}
              className="shrink-0"
            >
              {t("partner.designs.askMakers.tabReview")}
            </ProgressTabs.Trigger>
          </ProgressTabs.List>
        </div>
      </RouteFocusModal.Header>

      {/* The body does not scroll by itself: each step scrolls on its own. */}
      <RouteFocusModal.Body className="size-full overflow-hidden">
        <ProgressTabs.Content value={ORDER} className="size-full overflow-y-auto">
          <OrderStep designId={designId} order={order} onChange={changeOrder} follows={!!afterId} sampleFirst={sampleFirst} />
        </ProgressTabs.Content>
        {stages.map((s, i) => (
          <ProgressTabs.Content key={i} value={stageTab(i)} className="size-full overflow-y-auto">
            <StageStep
              index={i}
              total={stages.length}
              stage={s}
              onChange={(change) => patch(i, change)}
              onRemove={() => removeStage(i)}
              techniques={techniques}
              photos={photos}
              designId={designId}
              copied={!!againId || sampleFirst}
              fixed={sampleFirst}
              materialHere={i > 0 || !!afterId}
              intro={
                sampleFirst
                  ? t("partner.designs.sampleFirst.stage")
                  : i === 0 && againId
                  ? t("partner.designs.askMakers.againText")
                  : i === 0 && afterId
                  ? t("partner.designs.askMakers.afterExisting", {
                      work: earlier
                        ? workLabel(techniques, earlier.facets.technique)
                        : t("partner.designs.askMakers.afterExistingFallback"),
                    })
                  : null
              }
              heading={
                i === 0
                  ? againId
                    ? t("partner.designs.askMakers.headingAgain")
                    : afterId
                    ? t("partner.designs.askMakers.headingNext")
                    : t("partner.designs.askMakers.heading")
                  : null
              }
            />
          </ProgressTabs.Content>
        ))}
        <ProgressTabs.Content value={REVIEW} className="size-full overflow-y-auto">
          <ReviewStep
            stages={stages}
            order={order}
            designId={designId}
            afterId={afterId}
            onInspect={(inspect) => setOrder((o) => ({ ...o, inspect }))}
            techniques={techniques}
            onEdit={(i) => setTab(i < 0 || (i === 0 && !afterId && stageGaps(stages[0])[0] === "material") ? ORDER : stageTab(i))}
          />
        </ProgressTabs.Content>
      </RouteFocusModal.Body>

      <RouteFocusModal.Footer>
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <RouteFocusModal.Close asChild>
            <Button variant="secondary" size="small">
              {t("partner.designs.askMakers.actions.cancel")}
            </Button>
          </RouteFocusModal.Close>
          {tab !== ORDER && (
            <Button
              variant="secondary"
              size="small"
              onClick={() => setTab(current ? stageTab(current - 1) : ORDER)}
            >
              {t("partner.designs.askMakers.actions.back")}
            </Button>
          )}
          {current === last && stages.length < MAX_STAGES && !sampleFirst && (
            <Button variant="secondary" size="small" onClick={addStage}>
              {t("partner.designs.askMakers.actions.addStage")}
            </Button>
          )}
          {current <= last ? (
            <Button size="small" onClick={() => goTo(current === last ? REVIEW : stageTab(current + 1))}>
              {current === last
                ? t("partner.designs.askMakers.tabReview")
                : t("partner.designs.askMakers.actions.next")}
            </Button>
          ) : (
            <Button size="small" onClick={submit} isLoading={send.isPending} disabled={!makerCount}>
              {t("partner.designs.askMakers.actions.send", { count: makerCount })}
            </Button>
          )}
        </div>
      </RouteFocusModal.Footer>
    </ProgressTabs>
  )
}

/** One stage: what needs doing, what the maker is shown, and who is asked. */
const StageStep = ({
  index,
  total,
  stage,
  onChange,
  onRemove,
  techniques,
  photos,
  designId,
  heading,
  intro,
  copied,
  fixed,
  materialHere,
}: {
  index: number
  total: number
  stage: StageDraft
  onChange: (change: Partial<StageDraft>) => void
  onRemove: () => void
  techniques: Technique[]
  photos: Photo[]
  designId: string
  heading: string | null
  intro: string | null
  /** Filled in from an earlier order, not from the design. */
  copied?: boolean
  /** The work and the maker cannot be changed. */
  fixed?: boolean
  /** The first stage's fabric is on the first step; a later one may name its own. */
  materialHere?: boolean
}) => {
  const { t } = useTranslation()
  const qty = stageQuantity(stage)
  const { design } = usePartnerDesign(designId)
  const { producer, makers, hasFilter, isFetching } = useSearchMakers({
    technique: stage.technique || undefined,
    // Shows a maker's rate for this product, not every rate they have for the work.
    product_type: (stage.technique && design?.product_type) || undefined,
    // Material only ranks makers for a kind of work; alone it would filter them out.
    material: (stage.technique && stage.material.trim()) || undefined,
    quantity: qty || undefined,
  })
  const chosen = stage.makers.map((m) => m.id)

  const toggleMaker = (m: MakerMatch) =>
    onChange({
      makers: chosen.includes(m.partner.id)
        ? stage.makers.filter((x) => x.id !== m.partner.id)
        : chosen.length >= MAX_MAKERS_PER_STAGE
        ? stage.makers
        : [...stage.makers, { id: m.partner.id, name: m.partner.name, rate: pieceRate(m, stage.technique, qty) }],
    })

  const togglePhoto = (id: string) =>
    onChange({
      photoIds: stage.photoIds.includes(id) ? stage.photoIds.filter((x) => x !== id) : [...stage.photoIds, id],
    })

  const gaps = stageGaps(stage)

  return (
    <div className="flex w-full flex-col items-center">
      <div className="flex w-full max-w-[720px] flex-col gap-y-8 px-4 py-8 md:px-2 md:py-12">
        <div className="flex flex-col gap-y-1">
          {heading && <Heading>{heading}</Heading>}
          <div className="flex items-start justify-between gap-x-3">
            <Heading level="h2">{t("partner.designs.askMakers.stageHeading", { n: index + 1 })}</Heading>
            {total > 1 && (
              <Button size="small" variant="transparent" className="shrink-0" onClick={onRemove}>
                {t("partner.designs.askMakers.actions.removeStage")}
              </Button>
            )}
          </div>
          {index === 0 && !copied && (
            <Text size="small" className="text-ui-fg-subtle">
              {t("partner.designs.askMakers.intro")}
            </Text>
          )}
          {intro && (
            <Text size="small" className="text-ui-fg-subtle">
              {intro}
            </Text>
          )}
          {copied ? null : (
            <Text size="small" className="text-ui-fg-subtle">
              {index === 0
                ? t("partner.designs.askMakers.fromDesign")
                : t("partner.designs.askMakers.fromPrevious", { n: index })}
            </Text>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={t("partner.designs.askMakers.fields.technique")}>
            <Select value={stage.technique} disabled={fixed} onValueChange={(v) => onChange({ technique: v, makers: [] })}>
              <Select.Trigger>
                <Select.Value placeholder={t("partner.designs.askMakers.fields.techniquePlaceholder")} />
              </Select.Trigger>
              <Select.Content>
                {techniques.map((x) => (
                  <Select.Item key={x.slug} value={x.slug}>
                    {x.label}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </Field>
          <Field label={t("partner.designs.askMakers.fields.quantity")}>
            <Input
              type="number"
              min={1}
              value={stage.quantity}
              onChange={(e) => onChange({ quantity: e.target.value })}
            />
          </Field>
          <Field label={t("partner.designs.askMakers.fields.size")} optional>
            <Input
              value={stage.size}
              maxLength={200}
              onChange={(e) => onChange({ size: e.target.value })}
              placeholder={t("partner.designs.askMakers.fields.sizePlaceholder")}
            />
          </Field>
          {materialHere ? (
            <Field label={t("partner.designs.askMakers.fields.material")} optional>
              <Input
                value={stage.material}
                maxLength={200}
                onChange={(e) => onChange({ material: e.target.value })}
                placeholder={t("partner.designs.askMakers.fields.materialPlaceholder")}
              />
            </Field>
          ) : null}
          <Field label={t("partner.designs.askMakers.fields.complexity")} optional>
            <Select
              value={stage.complexity}
              onValueChange={(v) => onChange({ complexity: v as StageDraft["complexity"] })}
            >
              <Select.Trigger>
                <Select.Value placeholder={t("partner.designs.askMakers.fields.complexityPlaceholder")} />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="simple">{t("partner.designs.askMakers.fields.simple")}</Select.Item>
                <Select.Item value="moderate">{t("partner.designs.askMakers.fields.moderate")}</Select.Item>
                <Select.Item value="complex">{t("partner.designs.askMakers.fields.complex")}</Select.Item>
              </Select.Content>
            </Select>
          </Field>
          <Field label={t("partner.designs.askMakers.fields.finishes")} optional>
            <Input
              value={stage.finishes}
              onChange={(e) => onChange({ finishes: e.target.value })}
              placeholder={t("partner.designs.askMakers.fields.finishesPlaceholder")}
            />
          </Field>
        </div>

        <Field label={t("partner.designs.askMakers.fields.style")} optional>
          <Textarea
            value={stage.style}
            maxLength={2000}
            onChange={(e) => onChange({ style: e.target.value })}
            placeholder={t("partner.designs.askMakers.fields.stylePlaceholder")}
          />
        </Field>

        <div className="flex flex-col gap-y-2">
          <Label size="xsmall" weight="plus">
            {t("partner.designs.askMakers.photos.label", { count: stage.photoIds.length })}
          </Label>
          {photos.length ? (
            <div className="flex flex-wrap gap-2">
              {photos.map((p) => {
                const on = stage.photoIds.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => togglePhoto(p.id)}
                    className={clx(
                      "relative size-16 shrink-0 overflow-hidden rounded-md border-2",
                      on ? "border-ui-border-interactive" : "border-transparent opacity-50"
                    )}
                  >
                    <img src={p.url} alt={t("partner.designs.askMakers.photos.alt")} className="size-full object-cover" />
                    {on && (
                      <span className="bg-ui-bg-interactive text-ui-fg-on-color txt-compact-xsmall absolute right-0.5 top-0.5 rounded px-1">
                        ✓
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="bg-ui-bg-subtle flex flex-col gap-y-1 rounded-lg px-4 py-3">
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.designs.askMakers.photos.none")}
              </Text>
              <Link to={`/designs/${designId}/media`} className="text-ui-fg-interactive txt-compact-small-plus">
                {t("partner.designs.askMakers.photos.add")}
              </Link>
            </div>
          )}
        </div>

        <Field label={t("partner.designs.askMakers.fields.note")} optional>
          <Textarea
            value={stage.note}
            maxLength={2000}
            onChange={(e) => onChange({ note: e.target.value })}
            placeholder={t("partner.designs.askMakers.fields.notePlaceholder")}
          />
        </Field>

        {index > 0 && (
          <label className="flex cursor-pointer items-start gap-x-3">
            <Checkbox
              checked={stage.waitsForPrevious}
              onCheckedChange={(v) => onChange({ waitsForPrevious: v === true })}
              className="mt-0.5"
            />
            <div className="flex flex-col">
              <Text size="small" weight="plus">
                {t("partner.designs.askMakers.waits.label", { n: index })}
              </Text>
              <Text size="xsmall" className="text-ui-fg-subtle">
                {t("partner.designs.askMakers.waits.hint", { n: index })}
              </Text>
            </div>
          </label>
        )}

        {gaps.length > 0 && <GapNote gaps={gaps} />}

        <div className="flex flex-col gap-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <Label weight="plus">
              {t("partner.designs.askMakers.makers.label", { count: chosen.length, max: MAX_MAKERS_PER_STAGE })}
            </Label>
            <Text size="xsmall" className="text-ui-fg-subtle">
              {t("partner.designs.askMakers.makers.seen")}
            </Text>
          </div>
          {!hasFilter && <Hint>{t("partner.designs.askMakers.makers.chooseTechnique")}</Hint>}
          {hasFilter && isFetching && !makers.length && <ListSkeleton rows={2} />}
          {/* Chosen before, but not in this search: still asked, and can be taken off. */}
          {stage.makers
            .filter((m) => !isFetching && !makers.some((x) => x.partner.id === m.id))
            .map((m) => (
              <label
                key={m.id}
                className="border-ui-border-interactive bg-ui-bg-highlight flex cursor-pointer items-center gap-x-3 rounded-lg border p-3"
              >
                <Checkbox checked disabled={fixed} onCheckedChange={() => onChange({ makers: stage.makers.filter((x) => x.id !== m.id) })} />
                <Text size="small" weight="plus">
                  {m.name}
                </Text>
                <Badge size="2xsmall" color="blue">
                  {t("partner.designs.askMakers.makers.asking")}
                </Badge>
              </label>
            ))}
          {hasFilter && producer === false && <Hint>{t("partner.designs.askMakers.makers.notProducer")}</Hint>}
          {hasFilter && producer && !isFetching && makers.length === 0 && (
            <Hint>{t("partner.designs.askMakers.makers.nobody")}</Hint>
          )}
          {makers.filter((m) => !fixed || chosen.includes(m.partner.id)).map((m) => {
            const selected = chosen.includes(m.partner.id)
            const shots = m.evidence.flatMap((e) => e.media).slice(0, 3)
            const full = !selected && chosen.length >= MAX_MAKERS_PER_STAGE
            return (
              <label
                key={m.partner.id}
                className={clx(
                  "flex cursor-pointer items-start gap-x-3 rounded-lg border p-3",
                  selected
                    ? "border-ui-border-interactive bg-ui-bg-highlight"
                    : "border-ui-border-base hover:bg-ui-bg-base-hover",
                  full && "cursor-not-allowed opacity-50"
                )}
              >
                <Checkbox checked={selected} disabled={full || fixed} onCheckedChange={() => toggleMaker(m)} className="mt-1" />
                <div className="flex shrink-0 gap-x-1">
                  {shots.length ? (
                    shots.map((p) => <img key={p.id} src={p.url} alt="" className="h-12 w-12 rounded object-cover" />)
                  ) : (
                    <div className="bg-ui-bg-subtle h-12 w-12 rounded" />
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-y-0.5">
                  <div className="flex items-center gap-x-2">
                    <Text size="small" weight="plus">
                      {m.partner.name}
                    </Text>
                    {selected && (
                      <Badge size="2xsmall" color="blue">
                        {t("partner.designs.askMakers.makers.asking")}
                      </Badge>
                    )}
                  </div>
                  <Text size="small">{stage.technique ? cardPrice(t, m, stage.technique, qty || 1) : ""}</Text>
                  <InfoLayer
                    id={`maker-${index}-${m.partner.id}`}
                    link={t("partner.designs.maker.see")}
                    title={m.partner.name}
                    description={t("partner.designs.askMakers.makers.ownRate")}
                  >
                    <MakerCard makerId={m.partner.id} />
                  </InfoLayer>
                </div>
              </label>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** The last step: every stage as the maker will get it, and what it lacks. */
const ReviewStep = ({
  stages,
  order,
  designId,
  afterId,
  onInspect,
  techniques,
  onEdit,
}: {
  stages: StageDraft[]
  order: OrderDraft
  designId: string
  afterId: string | null
  onInspect: (on: boolean) => void
  techniques: Technique[]
  onEdit: (index: number) => void
}) => {
  const { t } = useTranslation()
  return (
    <div className="flex w-full flex-col items-center">
      <div className="flex w-full max-w-[720px] flex-col gap-y-6 px-4 py-8 md:px-2 md:py-12">
        <div className="flex flex-col gap-y-1">
          <Heading>{t("partner.designs.askMakers.review.heading")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.designs.askMakers.review.intro")}
          </Text>
          {order.purpose === "sample" ? (
            <Text size="small">
              {t("partner.designs.askMakers.order.sampleReview", { pieces: order.pieces, full: order.full })}
            </Text>
          ) : null}
        </div>
        {stages.map((s, i) => {
          const problem = stageProblem(s)
          const gaps = stageGaps(s)
          const facts = [
            t("partner.designs.askMakers.review.pieces", { count: stageQuantity(s) }),
            s.size.trim() || null,
            s.material.trim() || null,
            s.photoIds.length ? t("partner.designs.askMakers.review.photos", { count: s.photoIds.length }) : null,
          ].filter(Boolean)
          return (
            <div key={i} className="border-ui-border-base flex flex-col gap-y-2 rounded-lg border p-4">
              <div className="flex items-start justify-between gap-x-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge size="2xsmall" color="blue">
                    {t("partner.designs.askMakers.tabStage", { n: i + 1 })}
                  </Badge>
                  <Text size="small" weight="plus">
                    {s.technique ? workLabel(techniques, s.technique) : "—"}
                  </Text>
                  {i > 0 && s.waitsForPrevious && (
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      {t("partner.designs.askMakers.review.afterStage", { n: i })}
                    </Text>
                  )}
                </div>
                <Button size="small" variant="transparent" className="shrink-0" onClick={() => onEdit(i)}>
                  {t("partner.designs.askMakers.review.edit")}
                </Button>
              </div>
              <Text size="small">{facts.join(" · ")}</Text>
              {s.style.trim() && (
                <Text size="small" className="text-ui-fg-subtle line-clamp-3 whitespace-pre-line">
                  {s.style.trim()}
                </Text>
              )}
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.designs.askMakers.review.to", { makers: s.makers.map((m) => m.name).join(", ") || "—" })}
              </Text>
              {problem && (
                <Text size="small" className="text-ui-fg-error">
                  {t("partner.designs.askMakers.review.notReady", {
                    problem: t(`partner.designs.askMakers.problems.${problem}`),
                  })}
                </Text>
              )}
              {gaps.length > 0 && <GapNote gaps={gaps} onFix={() => onEdit(i)} />}
            </div>
          )
        })}
        <AskInspection stages={stages} order={order} designId={designId} afterId={afterId} onChange={onInspect} />
      </div>
    </div>
  )
}

/** JYT's inspection, with what it costs, before anything is sent. */
const AskInspection = ({
  stages,
  order,
  designId,
  afterId,
  onChange,
}: {
  stages: StageDraft[]
  order: OrderDraft
  designId: string
  afterId: string | null
  onChange: (on: boolean) => void
}) => {
  const { t } = useTranslation()
  const ruleText = useInspectionRule()
  const question = useMemo(() => draftInspectionQuestion(stages, order, afterId), [stages, order, afterId])
  const { inspection, isLoading, isError } = useDraftInspection(designId, question)
  if (isLoading) return <ListSkeleton rows={1} />
  // Not to be had now, or its price cannot be read: it can still be switched on before a price is accepted.
  if (isError || !inspection) return null
  if (!inspection.available) {
    return order.inspect ? (
      <InspectionSwitch checked onChange={onChange}>
        <Text size="small">{inspection.blocked}</Text>
      </InspectionSwitch>
    ) : null
  }
  const names = new Map(stages[stages.length - 1].makers.map((m) => [m.id, m.name]))
  const priced = inspection.quotes.flatMap((q) => (q.price ? [{ name: names.get(q.maker_id) ?? "", amount: q.price.amount }] : []))
  const sample = order.purpose === "sample"
  return (
    <InspectionSwitch checked={!!order.inspect} sentTo={inspection.sent_to} onChange={onChange}>
      {sample && priced.length ? (
        <Text size="small">{t("partner.designs.inspection.amount", { amount: rupees(priced[0].amount, "inr") })}</Text>
      ) : (
        <>
          {priced.map((p) => (
            <Text key={p.name} size="small">
              {t("partner.designs.inspection.about", { name: p.name, amount: rupees(p.amount, "inr") })}
            </Text>
          ))}
          <Text size="small" className={priced.length ? "text-ui-fg-subtle" : undefined}>
            {ruleText(inspection.rule, order.purpose)} {sample ? "" : t("partner.designs.inspection.exact")}
          </Text>
        </>
      )}
      {stages.length > 1 ? (
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.designs.inspection.lastMaker")}
        </Text>
      ) : null}
    </InspectionSwitch>
  )
}

/** "This stage would go out with no sizes, no photo." */
const GapNote = ({ gaps, onFix }: { gaps: StageGap[]; onFix?: () => void }) => {
  const { t } = useTranslation()
  return (
    <div
      role="status"
      className="bg-ui-tag-orange-bg border-ui-tag-orange-border flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
    >
      <Text size="small" className="text-ui-tag-orange-text">
        {t("partner.designs.askMakers.gaps.inline", { list: gapList(t, gaps) })}
      </Text>
      {onFix && (
        <Button size="small" variant="secondary" onClick={onFix}>
          {t("partner.designs.askMakers.gaps.fix")}
        </Button>
      )}
    </div>
  )
}

const Hint = ({ children }: { children: React.ReactNode }) => (
  <Text size="small" className="text-ui-fg-subtle">
    {children}
  </Text>
)

const Field = ({ label, optional, children }: { label: string; optional?: boolean; children: React.ReactNode }) => {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-y-1.5">
      <Label size="xsmall" weight="plus">
        {label}{" "}
        {optional && (
          <span className="text-ui-fg-muted font-normal">{t("partner.designs.askMakers.fields.optional")}</span>
        )}
      </Label>
      {children}
    </div>
  )
}
