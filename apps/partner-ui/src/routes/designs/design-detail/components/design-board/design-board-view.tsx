import {
  Badge,
  Button,
  Container,
  DropdownMenu,
  Heading,
  StatusBadge,
  Textarea,
  clx,
  toast,
} from "@medusajs/ui"
import {
  ButtonHTMLAttributes,
  CSSProperties,
  HTMLAttributes,
  ReactNode,
  createContext,
  forwardRef,
  useContext,
  useMemo,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { Link, useSearchParams } from "react-router-dom"

import { RunStagePanel } from "../../../../../components/work-orders/run-stage-panel"
import { PartnerDesign } from "../../../../../hooks/api/partner-designs"
import {
  EstimateBill,
  EstimateRequest,
  MakerEstimate,
  useEstimateJobCheck,
} from "../../../../../hooks/api/partner-estimate-requests"
import {
  BoardTile,
  BoardVariant,
  boardMoney,
  boardRegions,
  boardTiles,
  paidPercent,
  readBoardVariant,
  workName,
} from "../../../../../lib/design-board"
import { stageSteps } from "../../../../../lib/design-next-step"
import { deriveDesignSizes, normalizeColorPalette } from "../../../../../lib/design-spec"
import { summarizeMoodboardScene } from "../../../../../lib/moodboard-scene"
import { PayEstimateButton, stageAnchorId, useEstimateActions } from "../design-estimates-section"
import { scrollToStage, useDesignNextStep } from "../design-next-step-section"

import "./design-board.css"

/**
 * #2947 — the partner's OWN design as a board: a "next step" band, the
 * design's photos, materials, colours, sizes and notes as image-led tiles,
 * then one card per stage of the work.
 *
 * Everything on it is the design's real data; `lib/design-board.ts` decides
 * which tiles exist. The next step is the same rule the list view shows.
 *
 * ONE markup, two looks (`LOOK` below and the small `Btn` / `Pill` / `Chip` /
 * `Surface` pieces switch between them):
 *  - "native", the default: the app's own Medusa UI, following its themes.
 *  - "paper", only with `?board=paper`: the pinned-paper mock-up, which keeps
 *    its own light surface in dark mode.
 */

type Props = {
  design: PartnerDesign
  onShowList: () => void
}

const CARD = "bg-ui-bg-base shadow-elevation-card-rest rounded-lg"

const LOOK = {
  native: {
    root: "jyt-wrap jyt-wrap--native flex flex-col gap-y-3",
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
    caption: "px-3 pb-3 pt-1",
    picture: "bg-ui-bg-component",
    weave: "jyt-weave-n",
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
    offer: "flex flex-wrap items-center justify-between gap-3 rounded-md bg-ui-bg-subtle px-4 py-3",
    offerWaiting:
      "flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-ui-border-strong px-4 py-3",
    error: "txt-small text-ui-fg-error",
  },
  paper: {
    root: "jyt-wrap jyt-board",
    head: "jyt-board__head",
    title: "jyt-board__display jyt-board__title",
    sub: "jyt-board__sub",
    band: "jyt-board__band",
    bandText: "jyt-board__band-text",
    kicker: "jyt-board__band-kicker",
    bandTitle: "jyt-board__display jyt-board__band-title",
    why: "jyt-board__band-why",
    bandSide: "jyt-board__band-side",
    chips: "jyt-board__chips",
    row: "jyt-board__row",
    tile: "jyt-tile jyt-board__tile",
    tileLink: "",
    tilePad: "jyt-tile jyt-board__tile jyt-board__tile--pad",
    tileSizes: "jyt-tile jyt-board__tile jyt-board__tile--sticky",
    tileDashed: "jyt-tile jyt-board__tile jyt-board__tile--dashed min-h-[140px]",
    caption: "px-1 pb-1",
    picture: "jyt-board__picture",
    weave: "jyt-board__weave",
    label: "jyt-board__label",
    small: "jyt-board__small",
    name: "jyt-board__name",
    sizesBig: "jyt-board__hand jyt-board__sizes-big",
    note: "jyt-board__hand jyt-board__note",
    workHead: "jyt-board__work-head",
    workTitle: "jyt-board__display jyt-board__work-title",
    stages: "jyt-stages",
    stage: "jyt-board__stage",
    stageTurn: "jyt-board__stage jyt-board__stage--turn",
    stageTitle: "jyt-board__display jyt-board__stage-title",
    lead: "text-[16px]",
    bar: "jyt-board__bar",
    offer: "jyt-board__offer",
    offerWaiting: "jyt-board__offer jyt-board__offer--waiting",
    error: "jyt-board__error",
  },
} satisfies Record<BoardVariant, Record<string, string>>

const VariantContext = createContext<BoardVariant>("native")
const useLook = () => {
  const variant = useContext(VariantContext)
  return { variant, look: LOOK[variant], native: variant === "native" }
}

/** A card: the app's `Container` in the native look, the board's own paper otherwise. */
const Surface = ({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) => {
  const { native } = useLook()
  return native ? (
    <Container className={className} {...rest}>
      {children}
    </Container>
  ) : (
    <div className={className} {...rest}>
      {children}
    </div>
  )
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
const PAPER_BTN: Record<Tone, string> = {
  bandMain: "jyt-btn jyt-btn--gold",
  bandSecond: "jyt-btn jyt-btn--on-ink",
  main: "jyt-btn jyt-btn--ink",
  second: "jyt-btn jyt-btn--white",
  head: "jyt-btn",
  quiet: "jyt-btn jyt-btn--quiet",
}

type BtnProps = {
  tone: Tone
  /** An in-app link. */
  to?: string
  /** A link that opens outside the app (a payment page). */
  href?: string
} & ButtonHTMLAttributes<HTMLButtonElement>

/** One button, link or not, in the look of the board it sits on. */
const Btn = forwardRef<HTMLButtonElement, BtnProps>(({ tone, to, href, children, className, ...rest }, ref) => {
  const { native } = useLook()
  const link = to ? (
    <Link to={to}>{children}</Link>
  ) : href ? (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ) : null

  if (native) {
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
  }
  const cls = clx(PAPER_BTN[tone], className)
  if (to) {
    return (
      <Link className={cls} to={to}>
        {children}
      </Link>
    )
  }
  if (href) {
    return (
      <a className={cls} href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    )
  }
  return (
    <button ref={ref} type="button" className={cls} {...rest}>
      {children}
    </button>
  )
})
Btn.displayName = "BoardButton"

/** Pay now. The same action and words everywhere; only the button's look differs. */
const PayBtn = ({ bill, tone }: { bill: EstimateBill; tone: Tone }) => {
  const { native } = useLook()
  return native ? <PayEstimateButton bill={bill} /> : <PayEstimateButton bill={bill} className={PAPER_BTN[tone]} />
}

type PillTone = "turn" | "working" | "quiet" | "done"

const Pill = ({ tone, children }: { tone: PillTone; children: ReactNode }) => {
  const { native } = useLook()
  if (native) {
    const color = tone === "turn" ? "orange" : tone === "working" ? "blue" : tone === "done" ? "green" : "grey"
    return (
      <StatusBadge color={color} className="shrink-0 whitespace-nowrap">
        {children}
      </StatusBadge>
    )
  }
  return (
    <span
      className={
        tone === "turn"
          ? "jyt-board__pill jyt-board__pill--turn"
          : tone === "working"
          ? "jyt-board__pill"
          : "jyt-board__pill jyt-board__pill--quiet"
      }
    >
      {children}
    </span>
  )
}

/** One step of the path under the next step. */
const Chip = ({ done, current, children }: { done: boolean; current: boolean; children: ReactNode }) => {
  const { native } = useLook()
  if (native) {
    return (
      <li aria-current={current ? "step" : undefined}>
        <Badge size="2xsmall" color={done ? "green" : current ? "blue" : "grey"}>
          {children}
        </Badge>
      </li>
    )
  }
  return (
    <li
      aria-current={current ? "step" : undefined}
      className={
        done
          ? "jyt-board__chip jyt-board__chip--done"
          : current
          ? "jyt-board__chip jyt-board__chip--now"
          : "jyt-board__chip"
      }
    >
      {children}
    </li>
  )
}

const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : ""

export const DesignBoardView = ({ design, onShowList }: Props) => {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const variant = readBoardVariant(searchParams)
  const look = LOOK[variant]
  const next = useDesignNextStep(design)
  const [panelFor, setPanelFor] = useState<string | null>(null)
  const base = `/designs/${design.id}`

  const sizes = useMemo(
    () => deriveDesignSizes((design as any)?.size_sets, (design as any)?.custom_sizes),
    [design]
  )
  const regions = useMemo(
    () =>
      boardRegions(
        boardTiles({
          photos: ((design as any)?.media_files ?? []) as Array<{ id?: string; url?: string }>,
          materials: next.materials,
          jytLines: next.jytLines,
          colours: normalizeColorPalette((design as any)?.color_palette),
          sizes,
          description: (design as any)?.description,
          notes: (design as any)?.designer_notes || (design as any)?.metadata?.notes,
          moodboard: summarizeMoodboardScene((design as any)?.moodboard),
        })
      ),
    [design, sizes, next.materials, next.jytLines]
  )
  const stages = useMemo(() => stageSteps(next.requests), [next.requests])

  const summary = [
    sizes.length
      ? t("partner.designs.board.summary.sizes", { count: sizes.length, list: sizes.map((s) => s.label).join(", ") })
      : null,
    stages.length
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
    <VariantContext.Provider value={variant}>
      <div className={look.root} data-testid="design-board" data-board-variant={variant}>
        <Surface className={look.head}>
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
                <MenuLink to={`/orders/purchases/create?design=${design.id}`}>
                  {t("partner.designs.board.menu.fromJyt")}
                </MenuLink>
                <MenuLink to={`${base}/edit`}>{t("partner.designs.board.menu.sizes")}</MenuLink>
                <MenuLink to={`${base}/edit`}>{t("partner.designs.board.menu.notes")}</MenuLink>
                <MenuLink to={`${base}/moodboard`}>{t("partner.designs.board.menu.moodboard")}</MenuLink>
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
        </Surface>

        {!next.isPending && (
          <Surface className={look.band} data-testid="design-next-step" role="region" aria-labelledby="jyt-board-next">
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
                      return bill ? <PayBtn key={i} bill={bill} tone={tone} /> : null
                    }
                    const label = t(
                      `partner.designs.nextStep.${next.step.key}.${a.label}` as "partner.designs.nextStep.add_materials.action"
                    )
                    if (a.type === "scroll") {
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
            </div>
          </Surface>
        )}

        <div className="jyt-grid">
          {regions.lead.length > 0 && (
            <div className="jyt-lead">
              {regions.lead.map((tile) => (
                <Tile key={tile.key} tile={tile} base={base} />
              ))}
            </div>
          )}
          <div className="jyt-rest">
            {regions.rest.map((tile) => (
              <Tile key={tile.key} tile={tile} base={base} />
            ))}
          </div>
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
                turn={s.step.kind === "act"}
                done={s.step.kind === "done"}
                blocked={s.blocked}
                panelOpen={panelFor === s.request.id}
                onTogglePanel={() => setPanelFor((cur) => (cur === s.request.id ? null : s.request.id))}
              />
            ))}
          </div>
        )}
      </div>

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
    </VariantContext.Provider>
  )
}

const MenuLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <DropdownMenu.Item asChild>
    <Link to={to}>{children}</Link>
  </DropdownMenu.Item>
)

/** The paper look tilts and tapes its tiles; the native look does neither. */
const Tape = ({ tile }: { tile: BoardTile }) => {
  const { native } = useLook()
  return !native && tile.layout.tape ? (
    <span
      aria-hidden="true"
      className={tile.layout.tape === "teal" ? "jyt-board__tape jyt-board__tape--teal" : "jyt-board__tape"}
    />
  ) : null
}

/** One tile. What it shows is decided in `lib/design-board.ts`. */
const Tile = ({ tile, base }: { tile: BoardTile; base: string }) => {
  const { t } = useTranslation()
  const { look, native } = useLook()
  const style = native ? undefined : ({ "--jb-tilt": `${tile.layout.tilt}deg` } as CSSProperties)

  switch (tile.kind) {
    case "photo": {
      const alt = t("partner.designs.board.tiles.photoAlt", { n: tile.index + 1 })
      return (
        <Link
          to={`${base}/media-preview`}
          state={{ curr: tile.index }}
          className={clx(look.tile, look.tileLink, tile.hero && "jyt-tile--hero")}
          style={style}
          aria-label={t("partner.designs.board.tiles.openPhoto", { n: tile.index + 1 })}
        >
          <Tape tile={tile} />
          {tile.hero ? (
            <span className={clx("jyt-pic-frame", look.picture)}>
              <img src={tile.url} alt={alt} />
            </span>
          ) : (
            <img className={clx("jyt-pic", look.picture)} src={tile.url} alt={alt} loading="lazy" />
          )}
        </Link>
      )
    }
    case "more_photos":
      return (
        <Link to={`${base}/media`} className={look.tileDashed} style={style}>
          {t("partner.designs.board.tiles.morePhotos", { count: tile.count })}
        </Link>
      )
    case "add_photo":
      return (
        <Link to={`${base}/media`} className={look.tileDashed} style={style}>
          <span>{t("partner.designs.board.tiles.addPhoto")}</span>
          <span className={clx(look.small, "font-normal")}>{t("partner.designs.board.tiles.addPhotoHint")}</span>
        </Link>
      )
    case "material":
      return (
        <div className={look.tile} style={style}>
          <Tape tile={tile} />
          {tile.photoUrl ? (
            <img className={clx("jyt-pic jyt-pic--swatch", look.picture)} src={tile.photoUrl} alt="" loading="lazy" />
          ) : (
            <div aria-hidden="true" className={clx("jyt-pic jyt-pic--swatch", look.weave)} />
          )}
          <div className={look.caption}>
            <div className={look.name}>{tile.name}</div>
            {(tile.quantity || tile.fromJyt) && (
              <div className={clx(look.small, "mt-0.5")}>
                {[
                  tile.quantity ? t("partner.designs.board.tiles.needed", { quantity: tile.quantity }) : null,
                  tile.fromJyt ? t("partner.designs.board.tiles.fromJyt") : null,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </div>
            )}
          </div>
        </div>
      )
    case "more_materials":
      return (
        <Link to={`${base}/add-inventory`} className={look.tileDashed} style={style}>
          {t("partner.designs.board.tiles.moreMaterials", { count: tile.count })}
        </Link>
      )
    case "colours":
      return (
        <div className={look.tilePad} style={style}>
          <Tape tile={tile} />
          <div className={look.label}>{t("partner.designs.board.tiles.colours")}</div>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {tile.colours.map((c, i) => (
              <li key={`${c.name}-${i}`} className="flex min-w-0 items-center gap-2.5">
                <span aria-hidden="true" className="jyt-dot" style={{ background: c.value }} />
                <span className={clx(native ? "txt-small text-ui-fg-base" : "text-[14px]", "min-w-0 break-words")}>
                  {c.name}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )
    case "sizes":
      return (
        <div className={look.tileSizes} style={style}>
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
        </div>
      )
    case "notes":
      return (
        <div className={look.tilePad} style={style}>
          <Tape tile={tile} />
          <div className={look.label}>{t("partner.designs.board.tiles.notes")}</div>
          <div className={look.note}>{tile.text}</div>
        </div>
      )
    case "moodboard":
      return (
        <div className={look.tilePad} style={style}>
          <Tape tile={tile} />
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
}: StageCardProps) => {
  const { t } = useTranslation()
  const { look } = useLook()
  const { onAccept, onWithdraw, accepting, withdrawing } = useEstimateActions(designId)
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
    <Surface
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
        <div>{ask}</div>
        {after != null && <div>{t("partner.designs.board.work.after", { n: after })}</div>}
      </div>

      {accepted ? (
        <>
          <div className={look.lead}>
            <strong className="font-medium">{accepted.maker.name ?? t("partner.designs.nextStep.maker")}.</strong>{" "}
            {priceLine(accepted)}
          </div>
          {bill && (
            <>
              <div
                role="img"
                className={look.bar}
                aria-label={t("partner.designs.board.work.paidAria", { percent: paidPercent(bill.paid, bill.total) })}
              >
                <div style={{ width: `${paidPercent(bill.paid, bill.total)}%` }} />
              </div>
              <div className={look.small}>
                {t("partner.designs.board.work.paid", {
                  paid: boardMoney(bill.paid, accepted.currency_code),
                  total: boardMoney(bill.total, accepted.currency_code),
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
              <div className="min-w-0 flex-[1_1_180px]">
                <div className={look.name}>{e.maker.name ?? e.maker.id}</div>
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
                    : t("partner.designs.board.work.notTaken")}
                </div>
                {e.notes && <div className={look.small}>“{e.notes}”</div>}
              </div>
              {firm &&
                (blocked ? (
                  <span className={look.small}>
                    {t("partner.designs.board.work.acceptBlocked", { n: after ?? stage - 1 })}
                  </span>
                ) : (
                  <Btn tone="main" disabled={accepting} onClick={() => onAccept(request.id, e)}>
                    {t("partner.designs.board.work.accept")}
                  </Btn>
                ))}
            </div>
          )
        })
      )}

      <div className={clx(look.row, "mt-1")}>
        {accepted && bill && !job && bill.job_status === "awaiting_payment" && (
          <>
            <PayBtn bill={bill} tone="main" />
            <Btn tone="second" disabled={withdrawing} onClick={() => onWithdraw(request.id, accepted)}>
              {t("partner.designs.board.work.withdraw")}
            </Btn>
          </>
        )}
        {job && bill?.due_now && !bill.balance_on_hold && <PayBtn bill={bill} tone="main" />}
        {job && bill?.quality_check_task_id && !bill.quality_checked_at && !bill.rework_task_id && (
          <Btn tone="main" to={`/tasks/${bill.quality_check_task_id}`}>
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
        <Btn tone="quiet" to={`/designs/${designId}/estimate-request?after=${request.id}`}>
          {t("partner.designs.board.work.addNext")}
        </Btn>
      </div>

      {job && bill?.quality_check_task_id && !bill.quality_checked_at && !bill.rework_task_id && (
        <ReportProblem bill={bill} />
      )}
    </Surface>
  )
}

/**
 * The work is not right: the maker reworks it (up to the allowed tries); one
 * more failure after that returns the money. Same action as the plan table's.
 */
const ReportProblem = ({ bill }: { bill: EstimateBill }) => {
  const { t } = useTranslation()
  const { look, native } = useLook()
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState("")
  const { mutateAsync, isPending } = useEstimateJobCheck(bill.job_id)
  const last = bill.reworks_used >= bill.reworks_allowed
  const fieldId = `jyt-problem-${bill.job_id}`

  if (!open) {
    return (
      <div>
        <Btn tone="quiet" onClick={() => setOpen(true)}>
          {t("partner.designs.board.work.reportProblem")}
        </Btn>
      </div>
    )
  }

  const send = async () => {
    await mutateAsync(
      { result: "failed", notes: notes.trim() },
      {
        onSuccess: () => {
          toast.success(
            last
              ? t("partner.designs.board.work.problem.sentLast")
              : t("partner.designs.board.work.problem.sent")
          )
          setOpen(false)
          setNotes("")
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={fieldId} className={look.label}>
        {t("partner.designs.board.work.problem.label")}
      </label>
      {native ? (
        <Textarea id={fieldId} value={notes} onChange={(e) => setNotes(e.target.value)} />
      ) : (
        <textarea
          id={fieldId}
          className="jyt-board__textarea"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      )}
      <div className={look.small}>
        {last
          ? t("partner.designs.board.work.problem.last")
          : t("partner.designs.board.work.problem.rework", {
              n: bill.reworks_used + 1,
              max: bill.reworks_allowed,
            })}
      </div>
      <div className={look.row}>
        <Btn tone="second" onClick={() => setOpen(false)}>
          {t("partner.designs.board.work.problem.cancel")}
        </Btn>
        <Btn tone="main" disabled={isPending || !notes.trim()} onClick={send}>
          {last
            ? t("partner.designs.board.work.problem.sendLast")
            : t("partner.designs.board.work.problem.send")}
        </Btn>
      </div>
    </div>
  )
}
