import {
  Badge,
  Button,
  Container,
  DropdownMenu,
  Heading,
  StatusBadge,
  clx,
} from "@medusajs/ui"
import { ButtonHTMLAttributes, ReactNode, forwardRef, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LoadingRegion, Skeleton } from "../../../../../components/common/skeleton"
import { CheckDrawer } from "../../../../../components/work-orders/run-quality-section"
import { RunStagePanel } from "../../../../../components/work-orders/run-stage-panel"
import { usePartnerDesignPlan } from "../../../../../hooks/api/partner-design-plan"
import { PartnerDesign } from "../../../../../hooks/api/partner-designs"
import { useJytMaterials } from "../../../../../hooks/api/partner-jyt-materials"
import {
  EstimateRequest,
  MakerEstimate,
} from "../../../../../hooks/api/partner-estimate-requests"
import {
  BoardTile,
  boardMoney,
  boardQuotes,
  boardRegions,
  boardTiles,
  paidPercent,
  workName,
} from "../../../../../lib/design-board"
import {
  type DesignPlan,
  type PlanStep,
  type Say,
  phaseTime,
  partnerTileKey,
  planActionTarget,
  planSteps,
  readPlanFabric,
  TIME_TILE,
  writePlanFabric,
} from "../../../../../lib/design-plan"
import { stageSteps } from "../../../../../lib/design-next-step"
import { canChangeAsk } from "../../../../../lib/estimate-request-draft"
import { deriveDesignSizes, normalizeColorPalette } from "../../../../../lib/design-spec"
import { summarizeMoodboardScene } from "../../../../../lib/moodboard-scene"
import { ChangeFabric, PayEstimateButton, stageAnchorId, useEstimateActions } from "../design-estimates-section"
import { DesignVersionsDrawer } from "../design-versions-drawer"
import { EstimateDrawer } from "../estimate-drawer"
import { CancelRequest, FullOrderLine, SampleBadge, SampleDecision, SampleFirst } from "../sample-actions"
import { scrollToStage, useDesignNextStep } from "../design-next-step-section"
import { ActivityDrawer } from "./activity-drawer"
import { ActivityList, ActivityListSkeleton } from "./activity-list"
import { BoardPhoto, PhotoViewer } from "./board-photo"
import { MakerQuotes, quotesAnchorId } from "./maker-quotes"
import { MaterialsSection } from "./materials-section"
import { PlanPartners, partnerWork } from "./plan-partners"
import { usePlanHighlight } from "./use-plan-highlight"

import "./design-board.css"

/**
 * #2947 — the partner's OWN design as a board: a "next step" band, the makers'
 * prices to choose from, the design's photos and materials, its colours, sizes
 * and notes, then one card per stage of the work.
 *
 * It is drawn once, when everything on it has been read: until then the places
 * are held by skeletons. After that a refetch changes words, never places.
 *
 * When the server can say how the design gets made, its steps stand beside the
 * photos and materials, and pointing at one keeps the tiles it is about bright.
 *
 * Everything on it is the design's real data; `lib/design-board.ts` decides
 * which tiles exist. The next step is the same rule the list view shows.
 *
 * It is drawn with the app's own Medusa UI and follows its themes; the few
 * layout rules utilities cannot say are in design-board.css.
 */

type Props = {
  design: PartnerDesign
  onShowList: () => void
}

const CARD = "bg-ui-bg-base shadow-elevation-card-rest rounded-lg"

const look = {
  root: "jyt-wrap flex flex-col gap-y-3",
  head: "flex flex-wrap items-center justify-between gap-4",
  title: "",
  sub: "txt-small text-ui-fg-subtle",
  band: "flex flex-wrap items-center justify-between gap-x-6 gap-y-4",
  bandText: "min-w-0 flex-[1_1_420px]",
  kicker: "txt-compact-small-plus text-ui-fg-interactive",
  bandTitle: "mt-1",
  why: "txt-small text-ui-fg-subtle mt-1",
  bandSide: "flex max-w-full flex-[0_1_420px] flex-col items-start gap-y-3",
  chips: "m-0 flex list-none flex-wrap gap-1.5 p-0",
  row: "flex flex-wrap items-center gap-2",
  tile: `jyt-tile ${CARD} overflow-hidden`,
  tileLink: "transition-shadow hover:shadow-elevation-card-hover focus-visible:shadow-borders-focus outline-none",
  tilePad: `jyt-tile ${CARD} p-4`,
  tileSizes: `jyt-tile ${CARD} p-4`,
  tileDashed:
    "jyt-tile min-h-[140px] items-center justify-center rounded-lg border border-dashed border-ui-border-strong p-4 text-center txt-compact-small-plus text-ui-fg-base hover:bg-ui-bg-base-hover outline-none focus-visible:shadow-borders-focus",
  label: "txt-compact-small-plus text-ui-fg-subtle",
  small: "txt-small text-ui-fg-subtle",
  name: "txt-compact-small-plus text-ui-fg-base break-words",
  sizesBig: "txt-large-plus text-ui-fg-base",
  note: "txt-small text-ui-fg-base whitespace-pre-line",
  workHead: "flex flex-wrap items-center justify-between gap-3 px-1 pt-3",
  workTitle: "",
  stages: "jyt-stages",
  stage: "flex flex-col gap-y-3",
  stageTurn: "flex flex-col gap-y-3 jyt-turn-n",
  stageTitle: "",
  lead: "txt-small text-ui-fg-base",
  bar: "jyt-bar-n",
  offer: "rounded-md bg-ui-bg-subtle px-4 py-3",
  offerWaiting: "rounded-md border border-dashed border-ui-border-strong px-4 py-3",
  error: "txt-small text-ui-fg-error",
}

type Tone = "bandMain" | "bandSecond" | "main" | "second" | "head" | "quiet"

const NATIVE_BTN: Record<Tone, "primary" | "secondary" | "transparent"> = {
  bandMain: "primary",
  bandSecond: "secondary",
  main: "primary",
  second: "secondary",
  head: "secondary",
  quiet: "transparent",
}
type BtnProps = {
  tone: Tone
  /** An in-app link. */
  to?: string
  /** A link that opens outside the app (a payment page). */
  href?: string
} & ButtonHTMLAttributes<HTMLButtonElement>

/** One button, link or not. */
const Btn = forwardRef<HTMLButtonElement, BtnProps>(({ tone, to, href, children, className, ...rest }, ref) => {
  const link = to ? (
    <Link to={to}>{children}</Link>
  ) : href ? (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ) : null
  return (
    <Button
      ref={ref}
      size="small"
      variant={NATIVE_BTN[tone]}
      className={clx("jyt-nbtn whitespace-nowrap", className)}
      asChild={!!link}
      {...(link ? {} : { type: "button" as const })}
      {...rest}
    >
      {link ?? children}
    </Button>
  )
})
Btn.displayName = "BoardButton"

type PillTone = "turn" | "working" | "quiet" | "done"

const Pill = ({ tone, children }: { tone: PillTone; children: ReactNode }) => (
  <StatusBadge
    color={tone === "turn" ? "orange" : tone === "working" ? "blue" : tone === "done" ? "green" : "grey"}
    className="shrink-0 whitespace-nowrap"
  >
    {children}
  </StatusBadge>
)

/** One step of the path under the next step. */
const Chip = ({ done, current, children }: { done: boolean; current: boolean; children: ReactNode }) => (
  <li aria-current={current ? "step" : undefined}>
    <Badge size="2xsmall" color={done ? "green" : current ? "blue" : "grey"}>
      {children}
    </Badge>
  </li>
)

const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : ""

export const DesignBoardView = ({ design, onShowList }: Props) => {
  const { t } = useTranslation()
  const next = useDesignNextStep(design)
  const [panelFor, setPanelFor] = useState<string | null>(null)
  const base = `/designs/${design.id}`
  // The design itself already says how many materials there are.
  const materialCount = Math.max(next.materials.length, ((design as any)?.inventory_items ?? []).length)
  const { materials: jytOffers, data: jyt, isLoading: offersLoading } = useJytMaterials({
    enabled: !!design.is_owner && materialCount > 0,
  })
  const actions = useEstimateActions(design.id)
  const [fabric, setFabric] = useState(() => readPlanFabric(design.id))
  const planQuery = usePartnerDesignPlan(design.id, fabric)
  const plan = planQuery.plan
  // The steps follow the materials and the requests: when those change, ask again.
  const changed = next.isPending
    ? null
    : JSON.stringify([
        next.requests.map((r) => [r.id, r.estimates.map((e) => [e.state, e.bill?.job_state, e.bill?.paid])]),
        next.materials.map((m) => [m.id, m.planned_quantity]),
        next.jytLines.map((l) => [l.id, l.status]),
      ])
  const seen = useRef<string | null>(null)
  const { refetch: readPlanAgain, isError: planFailed } = planQuery
  useEffect(() => {
    if (changed && seen.current && seen.current !== changed) void readPlanAgain()
    if (changed) seen.current = changed
  }, [changed, readPlanAgain])
  const chooseFabric = (id: string | null) => {
    setFabric(id)
    writePlanFabric(design.id, id)
  }
  // A fabric taken off the design since: ask without it.
  useEffect(() => {
    if (planFailed && fabric) chooseFabric(null)
  }, [planFailed, fabric])
  // Once drawn it stays drawn: a later read never puts the skeletons back.
  const drawn = useRef(false)
  if (!next.isPending && !next.linesLoading && !offersLoading && !actions.priceLoading && !planQuery.isPending) drawn.current = true
  const ready = drawn.current

  const sizes = useMemo(
    () => deriveDesignSizes((design as any)?.size_sets, (design as any)?.custom_sizes),
    [design]
  )
  const tiles = useMemo(
    () =>
      boardTiles({
        photos: ((design as any)?.media_files ?? []) as Array<{ id?: string; url?: string }>,
        materials: next.materials,
        jytLines: next.jytLines,
        jytOffers,
        jytAsk: jyt?.ask,
        colours: normalizeColorPalette((design as any)?.color_palette),
        sizes,
        description: (design as any)?.description,
        notes: (design as any)?.designer_notes || (design as any)?.metadata?.notes,
        moodboard: summarizeMoodboardScene((design as any)?.moodboard),
      }),
    [design, sizes, next.materials, next.jytLines, jytOffers, jyt?.ask]
  )
  const regions = useMemo(() => boardRegions(tiles), [tiles])
  const highlight = usePlanHighlight(plan, tiles)
  const [openStep, setOpenStep] = useState<PlanStep | null>(null)
  // The step as the server says it now; its id may change with the fabric.
  const open = openStep && plan ? planSteps(plan).find((s) => s.id === openStep.id) ?? planSteps(plan).find((s) => s.key === openStep.key) : null
  const openPhase = open && plan ? plan.phases.find((p) => p.steps.includes(open)) : null
  const stages = useMemo(() => stageSteps(next.requests), [next.requests])
  const quotes = useMemo(() => boardQuotes(stages), [stages])
  const quoted = new Set(quotes.map((q) => q.stage.request.id))
  const [versions, setVersions] = useState(false)
  const [viewing, setViewing] = useState<{ url: string; name: string } | null>(null)

  const summary = [
    sizes.length
      ? t("partner.designs.board.summary.sizes", { count: sizes.length, list: sizes.map((s) => s.label).join(", ") })
      : null,
    ready && stages.length
      ? t("partner.designs.board.summary.stages", {
          count: stages.length,
          list: stages
            .map((s) => workName(s.request.facets.technique).toLowerCase())
            .join(t("partner.designs.board.summary.then")),
        })
      : null,
  ]
    .filter(Boolean)
    .join(" ")

  const kicker =
    next.step.kind === "act"
      ? t("partner.designs.board.nextKicker")
      : next.step.kind === "wait"
      ? t("partner.designs.board.waitKicker")
      : t("partner.designs.board.doneKicker")

  const panelStage = stages.find((s) => s.request.id === panelFor)
  const panelRun = panelStage?.request.estimates.find((e) => e.state === "accepted")?.job?.maker_run_id

  return (
    <>
      <div className={look.root} data-testid="design-board">
        <Container className={look.head}>
          <div className="min-w-0 flex-[1_1_320px]">
            <Heading level="h1" className={look.title}>
              {design.name || t("partner.designs.board.untitled")}
            </Heading>
            <div className={look.sub}>{summary || t("partner.designs.board.summary.empty")}</div>
          </div>
          <div className={look.row}>
            <DropdownMenu>
              <DropdownMenu.Trigger asChild>
                <Btn tone="head">{t("partner.designs.board.add")}</Btn>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content align="end">
                <MenuLink to={`${base}/media`}>{t("partner.designs.board.menu.photo")}</MenuLink>
                <MenuLink to={`${base}/add-inventory`}>{t("partner.designs.board.menu.material")}</MenuLink>
                <MenuLink to={`${base}/sizes`}>{t("partner.designs.board.menu.sizes")}</MenuLink>
                <MenuLink to={`${base}/edit`}>{t("partner.designs.board.menu.notes")}</MenuLink>
                <MenuLink to={`${base}/moodboard`}>{t("partner.designs.board.menu.moodboard")}</MenuLink>
                <DropdownMenu.Item onClick={() => setVersions(true)}>
                  {t("partner.designs.versions.heading")}
                </DropdownMenu.Item>
                <DropdownMenu.Separator />
                <MenuLink to={`${base}/production-run-create`}>
                  {t("partner.designs.board.menu.createOrder")}
                </MenuLink>
              </DropdownMenu.Content>
            </DropdownMenu>
            <Btn tone="head" onClick={onShowList}>
              {t("partner.designs.board.showList")}
            </Btn>
          </div>
        </Container>

        {!ready ? (
          <LoadingRegion>
            <div className="flex flex-col gap-y-3" data-testid="design-board-loading">
              <Skeleton className="h-[120px] w-full rounded-lg" />
              <div className="jyt-plan">
                <ActivityListSkeleton />
                <div className="jyt-board">
                  <div className="jyt-grid">
                    {regions.pictures.map((p) => (
                      <Skeleton key={p.key} className={clx("h-full w-full rounded-lg", p.kind === "photo" && p.hero && "jyt-tile--hero")} />
                    ))}
                  </div>
                  <MaterialsSection designId={design.id} loading={materialCount} />
                </div>
              </div>
            </div>
          </LoadingRegion>
        ) : (
          <>
            <Container className={look.band} data-testid="design-next-step" role="region" aria-labelledby="jyt-board-next">
              <div className={look.bandText}>
                <div className={look.kicker}>
                  {next.step.stage != null && next.step.stages > 1
                    ? t("partner.designs.board.kickerStage", {
                        kicker,
                        stage: next.step.stage,
                        stages: next.step.stages,
                      })
                    : kicker}
                </div>
                <Heading level="h2" id="jyt-board-next" className={look.bandTitle}>
                  {next.title}
                </Heading>
                <div className={look.why}>{next.description}</div>
              </div>
              <div className={look.bandSide}>
                {next.actions.length > 0 && (
                  <div className={look.row}>
                    {next.actions.map((a, i) => {
                      const tone: Tone = a.primary ? "bandMain" : "bandSecond"
                      if (a.type === "pay") {
                        const bill = next.billFor(a.responseId)
                        return bill ? <PayEstimateButton key={i} bill={bill} /> : null
                      }
                      const label = t(
                        `partner.designs.nextStep.${next.step.key}.${a.label}` as "partner.designs.nextStep.add_materials.action"
                      )
                      if (a.type === "scroll") {
                        // The prices are right under this band: accepting is the one thing to do.
                        if (quoted.has(a.requestId)) return null
                        return (
                          <Btn key={i} tone={tone} onClick={() => scrollToStage(a.requestId)}>
                            {label}
                          </Btn>
                        )
                      }
                      return a.type === "external" ? (
                        <Btn key={i} tone={tone} href={a.href}>
                          {label}
                        </Btn>
                      ) : (
                        <Btn key={i} tone={tone} to={a.to}>
                          {label}
                        </Btn>
                      )
                    })}
                  </div>
                )}
                {/* The activities say this, and more. */}
                {plan ? null : (
                  <ol className={look.chips}>
                    {next.milestones.map((m) => {
                      const name = t(`partner.designs.nextStep.milestones.${m.key}`)
                      return (
                        <Chip key={m.key} done={m.done} current={m.current}>
                          {m.done ? t("partner.designs.board.chipDone", { step: name }) : name}
                        </Chip>
                      )
                    })}
                  </ol>
                )}
              </div>
            </Container>

            {quotes.map((q) => (
              <MakerQuotes key={q.stage.request.id} quotes={q} actions={actions} designId={design.id} showStage={stages.length > 1} />
            ))}

            <div className="flex flex-col gap-y-3" {...highlight.area}>
              <div className={plan ? "jyt-plan" : undefined}>
                {plan ? <ActivityList plan={plan} highlight={highlight} onOpen={setOpenStep} /> : null}
                <div className={plan ? "jyt-board" : "flex flex-col gap-y-3"}>
                  <div className="jyt-grid">
                    {regions.pictures.map((tile) => (
                      <Tile key={tile.key} tile={tile} base={base} marks={highlight.tile(tile.key)} />
                    ))}
                  </div>
                  <MaterialsSection
                    designId={design.id}
                    materials={regions.materials}
                    onView={setViewing}
                    marks={(m) => highlight.tile(m.key)}
                  />
                  <div className="jyt-facts">
                    {plan ? <PlanTiles plan={plan} marks={highlight.tile} /> : null}
                    {regions.facts.map((tile) => (
                      <Tile key={tile.key} tile={tile} base={base} marks={highlight.tile(tile.key)} />
                    ))}
                    {sizes.length ? null : (
                      <Link to={`${base}/sizes`} className={look.tileDashed} {...highlight.tile("sizes")}>
                        {t("partner.designs.sizesForm.add")}
                      </Link>
                    )}
                  </div>
                </div>
              </div>
              {plan ? <PlanPartners plan={plan} highlight={highlight} /> : null}
            </div>

            <div className={look.workHead}>
              <Heading level="h2" className={look.workTitle}>
                {t("partner.designs.board.work.heading")}
              </Heading>
              <Btn tone="second" to={`${base}/estimate-request`}>
                {stages.length ? t("partner.designs.board.work.addStage") : t("partner.designs.board.work.ask")}
              </Btn>
            </div>

            {stages.length > 0 && (
              <div className={look.stages}>
                {stages.map((s) => (
                  <StageCard
                    key={s.request.id}
                    designId={design.id}
                    request={s.request}
                    stage={s.stage}
                    after={s.after}
                    stepKey={s.step.key}
                    actions={actions}
                    quoted={quoted.has(s.request.id)}
                    turn={s.step.kind === "act"}
                    done={s.step.kind === "done"}
                    blocked={s.blocked}
                    panelOpen={panelFor === s.request.id}
                    onTogglePanel={() => setPanelFor((cur) => (cur === s.request.id ? null : s.request.id))}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {viewing ? <PhotoViewer photo={viewing} onClose={() => setViewing(null)} /> : null}
      {plan && open && openPhase ? (
        <ActivityDrawer
          designId={design.id}
          productType={(design as any)?.product_type}
          plan={plan}
          phase={openPhase}
          step={open}
          target={planActionTarget(open, design.id, next.requests, next.jytLines)}
          requests={next.requests}
          choosing={planQuery.isPlaceholderData}
          onChooseFabric={chooseFabric}
          onSeePrices={(requestId) => {
            setOpenStep(null)
            document.getElementById(quotesAnchorId(requestId))?.scrollIntoView({ block: "center" })
          }}
          onClose={() => setOpenStep(null)}
        />
      ) : null}
      {actions.acceptModal}
      {versions ? <DesignVersionsDrawer design={design} onClose={() => setVersions(false)} /> : null}

      {panelStage && panelRun && (
        <Container className="divide-y p-0">
          <div className="px-6 py-4">
            <Heading level="h2">
              {t("partner.designs.board.work.panelHeading", { n: panelStage.stage })}
            </Heading>
          </div>
          <div className="px-6 py-4">
            <RunStagePanel runId={panelRun} designId={design.id} materials={next.materials} />
          </div>
        </Container>
      )}
    </>
  )
}

const MenuLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <DropdownMenu.Item asChild>
    <Link to={to}>{children}</Link>
  </DropdownMenu.Item>
)

/** One tile. What it shows is decided in `lib/design-board.ts`. */
const Tile = ({
  tile,
  base,
  marks,
}: {
  tile: BoardTile
  base: string
  /** What ties the tile to its activity. */
  marks?: Record<string, string | undefined>
}) => {
  const { t } = useTranslation()

  switch (tile.kind) {
    case "photo": {
      const alt = t("partner.designs.board.tiles.photoAlt", { n: tile.index + 1 })
      return (
        <Link
          {...marks}
          to={`${base}/media-preview`}
          state={{ curr: tile.index }}
          className={clx(look.tile, look.tileLink, tile.hero && "jyt-tile--hero")}
          aria-label={t("partner.designs.board.tiles.openPhoto", { n: tile.index + 1 })}
        >
          <BoardPhoto key={tile.url} url={tile.url} alt={alt} big={tile.hero} />
        </Link>
      )
    }
    case "more_photos":
      return (
        <Link {...marks} to={`${base}/media`} className={look.tileDashed}>
          {t("partner.designs.board.tiles.morePhotos", { count: tile.count })}
        </Link>
      )
    case "add_photo":
      return (
        <Link {...marks} to={`${base}/media`} className={look.tileDashed}>
          <span>{t("partner.designs.board.tiles.addPhoto")}</span>
          <span className={clx(look.small, "font-normal")}>{t("partner.designs.board.tiles.addPhotoHint")}</span>
        </Link>
      )
    case "colours":
      return (
        <div className={look.tilePad} {...marks}>
          <div className={look.label}>{t("partner.designs.board.tiles.colours")}</div>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {tile.colours.map((c, i) => (
              <li key={`${c.name}-${i}`} className="flex min-w-0 items-center gap-2.5">
                <span aria-hidden="true" className="jyt-dot" style={{ background: c.value }} />
                <span className="txt-small text-ui-fg-base min-w-0 break-words">
                  {c.name}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )
    case "sizes":
      return (
        <div className={look.tileSizes} {...marks}>
          <div className={look.label}>{t("partner.designs.board.tiles.sizes")}</div>
          <div className={look.sizesBig}>{tile.sizes.map((s) => s.label).join(" + ")}</div>
          {tile.sizes.some((s) => s.measurements) && (
            <div className={look.small}>
              {tile.sizes
                .filter((s) => s.measurements)
                .map((s) => (
                  <div key={s.label}>
                    {s.label}: {s.measurements}.
                  </div>
                ))}
            </div>
          )}
          <Btn tone="second" to={`${base}/sizes`} className="mt-1 self-start">
            {t("partner.designs.sizesForm.edit")}
          </Btn>
        </div>
      )
    case "notes":
      return (
        <div className={look.tilePad} {...marks}>
          <div className={look.label}>{t("partner.designs.board.tiles.notes")}</div>
          <div className={look.note}>{tile.text}</div>
        </div>
      )
    case "moodboard":
      return (
        <div className={look.tilePad} {...marks}>
          <div className={look.label}>{t("partner.designs.board.tiles.moodboard")}</div>
          <div className={look.small}>
            {tile.started
              ? t("partner.designs.board.tiles.moodboardCount", { frames: tile.frames, elements: tile.elements })
              : t("partner.designs.board.tiles.moodboardEmpty")}
          </div>
          <Btn tone="second" to={`${base}/moodboard`} className="mt-1 self-start">
            {tile.started
              ? t("partner.designs.board.tiles.moodboardOpen")
              : t("partner.designs.board.tiles.moodboardStart")}
          </Btn>
        </div>
      )
  }
}

/** The people and the time, as tiles beside the photos and fabrics. */
const PlanTiles = ({
  plan,
  marks,
}: {
  plan: DesignPlan
  marks: (key: string) => Record<string, string | undefined>
}) => {
  const { t } = useTranslation()
  const say = t as unknown as Say
  const times = plan.phases.filter((p) => p.key !== "design" && p.steps.length)
  return (
    <>
      {plan.partners.map((p) => (
        <div key={p.id} className={look.tilePad} {...marks(partnerTileKey(p.id))}>
          <div className={look.label}>{p.name}</div>
          <div className={look.small}>{partnerWork(p, say)}</div>
        </div>
      ))}
      {times.length ? (
        <div className={look.tilePad} {...marks(TIME_TILE)}>
          <div className={look.label}>{t("partner.designs.activity.time")}</div>
          {times.map((p) => (
            <div key={p.key} className={look.small}>
              {say(`partner.designs.activity.phase.${p.key}`)}: {phaseTime(p, say) ?? t("partner.designs.activity.days.unknown")}
            </div>
          ))}
        </div>
      ) : null}
    </>
  )
}

type StageCardProps = {
  designId: string
  request: EstimateRequest
  stage: number
  after: number | null
  stepKey: string
  turn: boolean
  done: boolean
  blocked: boolean
  panelOpen: boolean
  onTogglePanel: () => void
  actions: ReturnType<typeof useEstimateActions>
  /** Its prices are at the top of the board, with the button to accept one. */
  quoted: boolean
}

/**
 * One stage of the work: what was asked, who has it, the price, how much is
 * paid, and that stage's own actions. The stage that needs the partner is
 * outlined.
 */
const StageCard = ({
  designId,
  request,
  stage,
  after,
  stepKey,
  turn,
  done,
  blocked,
  panelOpen,
  onTogglePanel,
  actions,
  quoted,
}: StageCardProps) => {
  const { t } = useTranslation()
  const { onAccept, onWithdraw, accepting, withdrawing } = actions
  const [checking, setChecking] = useState(false)
  const [reading, setReading] = useState<MakerEstimate | null>(null)
  const makerName = (e: MakerEstimate) => (
    <button
      type="button"
      className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover focus-visible:shadow-borders-focus rounded text-left font-medium outline-none"
      aria-label={t("partner.designs.plan.open", { name: e.maker.name ?? "" })}
      onClick={() => setReading(e)}
    >
      {e.maker.name ?? t("partner.designs.nextStep.maker")}
    </button>
  )
  const f = request.facets
  const accepted = request.estimates.find((e) => e.state === "accepted") ?? null
  const bill = accepted?.bill ?? null
  const job = accepted?.job ?? null
  const ask = [t("partner.designs.board.work.pieces", { count: f.quantity }), f.size, f.material]
    .filter(Boolean)
    .join(" · ")

  const priceLine = (e: MakerEstimate) =>
    [
      e.unit_price != null && e.quantity
        ? t("partner.designs.board.work.priceLine", {
            unit: boardMoney(e.unit_price, e.currency_code),
            per: e.unit ?? "piece",
            total: boardMoney(e.total, e.currency_code),
            count: e.quantity,
          })
        : t("partner.designs.board.work.priceTotalOnly", { total: boardMoney(e.total, e.currency_code) }),
      e.lead_time_days ? t("partner.designs.board.work.days", { count: e.lead_time_days }) : null,
    ]
      .filter(Boolean)
      .join(" ")

  const pillTone: PillTone = turn
    ? "turn"
    : done
    ? "done"
    : stepKey === "wait_for_estimates"
    ? "quiet"
    : "working"

  return (
    <Container
      id={stageAnchorId(request.id)}
      className={turn ? look.stageTurn : look.stage}
      role="region"
      aria-labelledby={`jyt-stage-${request.id}`}
    >
      <div className={clx(look.row, "justify-between")}>
        <Heading level="h3" id={`jyt-stage-${request.id}`} className={look.stageTitle}>
          {t("partner.designs.board.work.stageTitle", { n: stage, work: workName(f.technique) })}
        </Heading>
        <Pill tone={pillTone}>
          {t(`partner.designs.board.work.pill.${stepKey}` as "partner.designs.board.work.pill.done")}
        </Pill>
      </div>

      <div className={look.small}>
        <div className="flex flex-wrap items-center gap-2">
          {ask}
          <SampleBadge request={request} />
        </div>
        {after != null && <div>{t("partner.designs.board.work.after", { n: after })}</div>}
      </div>

      {accepted ? (
        <>
          <div className={look.lead}>
            {makerName(accepted)}{" "}
            {priceLine(accepted)}
          </div>
          {bill && (
            <>
              <div
                role="img"
                className={look.bar}
                aria-label={t("partner.designs.board.work.paidAria", { percent: paidPercent(bill.paid, bill.owed_total ?? bill.total) })}
              >
                <div style={{ width: `${paidPercent(bill.paid, bill.owed_total ?? bill.total)}%` }} />
              </div>
              <div className={look.small}>
                {t("partner.designs.board.work.paid", {
                  paid: boardMoney(bill.paid, accepted.currency_code),
                  total: boardMoney(bill.owed_total ?? bill.total, accepted.currency_code),
                })}
                {(bill.waived ?? 0) > 0
                  ? ` ${t("partner.designs.board.work.waived", { amount: boardMoney(bill.waived, accepted.currency_code) })}`
                  : ""}
                {bill.due_now && bill.balance_on_hold
                  ? ` ${t("partner.designs.board.work.balanceAfterCheck", {
                      amount: boardMoney(bill.due_now.amount, accepted.currency_code),
                    })}`
                  : ""}
                {!job && bill.job_status === "awaiting_payment"
                  ? ` ${t("partner.designs.board.work.awaitingPayment")}`
                  : ""}
              </div>
            </>
          )}
        </>
      ) : (
        request.estimates.map((e) => {
          const firm = e.state === "firm" && e.total != null
          return (
            <div key={e.response_id} className={firm ? look.offer : look.offerWaiting}>
                <div className={look.name}>{makerName(e)}</div>
                <div className={look.small}>
                  {firm
                    ? priceLine(e)
                    : e.state === "awaiting"
                    ? t("partner.designs.board.work.asked", { date: day(request.created_at) })
                    : e.state === "declined"
                    ? t("partner.designs.board.work.declined")
                    : e.state === "expired"
                    ? t("partner.designs.board.work.expired")
                    : e.state === "turned_down"
                    ? t("partner.designs.board.work.turnedDown")
                    : e.state === "waiting_sample" || e.state === "replaced"
                    ? t(`partner.designs.board.work.${e.state}`)
                    : t("partner.designs.board.work.notTaken")}
                </div>
                <FullOrderLine estimate={e} />
            </div>
          )
        })
      )}

      {quoted ? (
        <Btn
          tone="second"
          className="self-start"
          onClick={() => document.getElementById(quotesAnchorId(request.id))?.scrollIntoView({ block: "center" })}
        >
          {t("partner.designs.board.quotes.seeAbove")}
        </Btn>
      ) : null}

      <SampleDecision request={request} designId={designId} />

      <div className={clx(look.row, "mt-1")}>
        {accepted && bill && !job && bill.job_status === "awaiting_payment" && (
          <>
            <PayEstimateButton bill={bill} />
            <Btn tone="second" disabled={withdrawing} onClick={() => onWithdraw(request.id, accepted)}>
              {t("partner.designs.board.work.withdraw")}
            </Btn>
            <ChangeFabric request={request} estimate={accepted} onChange={() => onAccept(request, accepted)} />
          </>
        )}
        {job && bill?.due_now && !bill.balance_on_hold && <PayEstimateButton bill={bill} />}
        {accepted ? <SampleFirst request={request} estimate={accepted} all={actions.all} designId={designId} /> : null}
        {job && stepKey !== "wait_for_answer" && bill?.quality_check_task_id && !bill.quality_checked_at && !bill.rework_task_id && (
          <Btn tone="main" onClick={() => setChecking(true)}>
            {t("partner.designs.board.work.checkWork")}
          </Btn>
        )}
        {job?.producer_run_id && (
          <Btn tone="second" to={`/production-runs/${job.producer_run_id}`}>
            {t("partner.designs.board.work.viewJob")}
          </Btn>
        )}
        {job && (
          <Btn tone="second" aria-expanded={panelOpen} onClick={onTogglePanel}>
            {panelOpen
              ? t("partner.designs.board.work.hidePieces")
              : t("partner.designs.board.work.piecesAndMaterial")}
          </Btn>
        )}
        {stepKey === "ask_again" && (
          <Btn tone="main" to={`/designs/${designId}/estimate-request`}>
            {t("partner.designs.board.work.askOthers")}
          </Btn>
        )}
        {canChangeAsk(request) ? (
          <Btn tone="second" to={`/designs/${designId}/estimate-request/${request.id}/edit`}>
            {t("partner.designs.plan.change")}
          </Btn>
        ) : null}
        <Btn tone="quiet" to={`/designs/${designId}/estimate-request?after=${request.id}`}>
          {t("partner.designs.board.work.addNext")}
        </Btn>
        <CancelRequest request={request} designId={designId} />
      </div>

      {checking && job && bill ? (
        <CheckDrawer
          job={{ id: bill.job_id, reworks_used: bill.reworks_used, reworks_allowed: bill.reworks_allowed, is_sample: request.purpose === "sample" }}
          runId={job.maker_run_id}
          onClose={() => setChecking(false)}
        />
      ) : null}
      {reading ? (
        <EstimateDrawer
          request={request}
          estimate={reading}
          canAccept={!accepted && !blocked && reading.state === "firm" && reading.total != null}
          isPending={accepting}
          onAccept={() => {
            setReading(null)
            onAccept(request, reading)
          }}
          onClose={() => setReading(null)}
        />
      ) : null}
    </Container>
  )
}
