import { Container, DropdownMenu, Heading, toast } from "@medusajs/ui"
import { CSSProperties, ReactNode, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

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
  boardMoney,
  boardTiles,
  paidPercent,
  workName,
} from "../../../../../lib/design-board"
import { stageSteps } from "../../../../../lib/design-next-step"
import { deriveDesignSizes, normalizeColorPalette } from "../../../../../lib/design-spec"
import { summarizeMoodboardScene } from "../../../../../lib/moodboard-scene"
import { PayEstimateButton, stageAnchorId, useEstimateActions } from "../design-estimates-section"
import { scrollToStage, useDesignNextStep } from "../design-next-step-section"

import "./design-board.css"

/**
 * #2947 — the partner's OWN design as a pinned board (the founder's approved
 * mock-up): a dark "next step" band, the design's photos, materials, colours,
 * sizes and notes as tiles, then one card per stage of the work.
 *
 * Everything on it is the design's real data; `lib/design-board.ts` decides
 * which tiles exist. The next step is the same rule the list view shows.
 *
 * Nothing theme-following is drawn inside `.jyt-board`: the board keeps its
 * light surface in dark mode, so its buttons and pills are its own. The one
 * heavy, theme-following piece (sending pieces and material) opens BELOW the
 * board, in an ordinary card.
 */

type Props = {
  design: PartnerDesign
  onShowList: () => void
}

const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : ""

export const DesignBoardView = ({ design, onShowList }: Props) => {
  const { t } = useTranslation()
  const next = useDesignNextStep(design)
  const [panelFor, setPanelFor] = useState<string | null>(null)
  const base = `/designs/${design.id}`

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
        colours: normalizeColorPalette((design as any)?.color_palette),
        sizes,
        description: (design as any)?.description,
        notes: (design as any)?.designer_notes || (design as any)?.metadata?.notes,
        moodboard: summarizeMoodboardScene((design as any)?.moodboard),
      }),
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
    <>
      <div className="jyt-board" data-testid="design-board">
        <div className="jyt-board__head">
          <div style={{ minWidth: 0, flex: "1 1 320px" }}>
            <h1 className="jyt-board__display jyt-board__title">
              {design.name || t("partner.designs.board.untitled")}
            </h1>
            <div className="jyt-board__sub">{summary || t("partner.designs.board.summary.empty")}</div>
          </div>
          <div className="jyt-board__row">
            <DropdownMenu>
              <DropdownMenu.Trigger asChild>
                <button type="button" className="jyt-btn">
                  {t("partner.designs.board.add")}
                </button>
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
            <button type="button" className="jyt-btn" onClick={onShowList}>
              {t("partner.designs.board.showList")}
            </button>
          </div>
        </div>

        {!next.isPending && (
          <section className="jyt-board__band" data-testid="design-next-step" aria-labelledby="jyt-board-next">
            <div className="jyt-board__band-text">
              <div className="jyt-board__band-kicker">
                {next.step.stage != null && next.step.stages > 1
                  ? t("partner.designs.board.kickerStage", {
                      kicker,
                      stage: next.step.stage,
                      stages: next.step.stages,
                    })
                  : kicker}
              </div>
              <h2 id="jyt-board-next" className="jyt-board__display jyt-board__band-title">
                {next.title}
              </h2>
              <div className="jyt-board__band-why">{next.description}</div>
            </div>
            <div className="jyt-board__band-side">
              {next.actions.length > 0 && (
                <div className="jyt-board__row">
                  {next.actions.map((a, i) => {
                    const cls = a.primary ? "jyt-btn jyt-btn--gold" : "jyt-btn jyt-btn--on-ink"
                    if (a.type === "pay") {
                      const bill = next.billFor(a.responseId)
                      return bill ? <PayEstimateButton key={i} bill={bill} className={cls} /> : null
                    }
                    const label = t(
                      `partner.designs.nextStep.${next.step.key}.${a.label}` as "partner.designs.nextStep.add_materials.action"
                    )
                    if (a.type === "scroll") {
                      return (
                        <button key={i} type="button" className={cls} onClick={() => scrollToStage(a.requestId)}>
                          {label}
                        </button>
                      )
                    }
                    if (a.type === "external") {
                      return (
                        <a key={i} className={cls} href={a.href} target="_blank" rel="noreferrer">
                          {label}
                        </a>
                      )
                    }
                    return (
                      <Link key={i} className={cls} to={a.to}>
                        {label}
                      </Link>
                    )
                  })}
                </div>
              )}
              <ol className="jyt-board__chips">
                {next.milestones.map((m) => {
                  const name = t(`partner.designs.nextStep.milestones.${m.key}`)
                  return (
                    <li
                      key={m.key}
                      aria-current={m.current ? "step" : undefined}
                      className={
                        m.done
                          ? "jyt-board__chip jyt-board__chip--done"
                          : m.current
                          ? "jyt-board__chip jyt-board__chip--now"
                          : "jyt-board__chip"
                      }
                    >
                      {m.done ? t("partner.designs.board.chipDone", { step: name }) : name}
                    </li>
                  )
                })}
              </ol>
            </div>
          </section>
        )}

        <div className="jyt-board__grid">
          {tiles.map((tile) => (
            <Tile key={tile.key} tile={tile} base={base} designId={design.id} />
          ))}
        </div>

        <div className="jyt-board__work-head">
          <h2 className="jyt-board__display jyt-board__work-title">{t("partner.designs.board.work.heading")}</h2>
          <Link className="jyt-btn jyt-btn--white" to={`${base}/estimate-request`}>
            {stages.length ? t("partner.designs.board.work.addStage") : t("partner.designs.board.work.ask")}
          </Link>
        </div>

        {stages.length > 0 && (
          <div className="jyt-board__stages">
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
    </>
  )
}

const MenuLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <DropdownMenu.Item asChild>
    <Link to={to}>{children}</Link>
  </DropdownMenu.Item>
)

const tileStyle = (tile: BoardTile): CSSProperties =>
  ({
    "--jb-cols": tile.layout.cols,
    "--jb-rows": tile.layout.rows,
    "--jb-tilt": `${tile.layout.tilt}deg`,
  } as CSSProperties)

const Tape = ({ tile }: { tile: BoardTile }) =>
  tile.layout.tape ? (
    <span
      aria-hidden="true"
      className={tile.layout.tape === "teal" ? "jyt-board__tape jyt-board__tape--teal" : "jyt-board__tape"}
    />
  ) : null

/** One pinned tile. What it shows is decided in `lib/design-board.ts`. */
const Tile = ({ tile, base, designId }: { tile: BoardTile; base: string; designId: string }) => {
  const { t } = useTranslation()
  const style = tileStyle(tile)

  switch (tile.kind) {
    case "photo":
      return (
        <Link
          to={`${base}/media-preview`}
          state={{ curr: tile.index }}
          className="jyt-board__tile"
          style={style}
          aria-label={t("partner.designs.board.tiles.openPhoto", { n: tile.index + 1 })}
        >
          <Tape tile={tile} />
          <img
            className="jyt-board__picture"
            src={tile.url}
            alt={t("partner.designs.board.tiles.photoAlt", { n: tile.index + 1 })}
            loading="lazy"
          />
        </Link>
      )
    case "more_photos":
      return (
        <Link to={`${base}/media`} className="jyt-board__tile jyt-board__tile--dashed jyt-board__tile--small jyt-board__tile--short" style={style}>
          {t("partner.designs.board.tiles.morePhotos", { count: tile.count })}
        </Link>
      )
    case "add_photo":
      return (
        <Link to={`${base}/media`} className="jyt-board__tile jyt-board__tile--dashed jyt-board__tile--short" style={style}>
          <span>{t("partner.designs.board.tiles.addPhoto")}</span>
          <span className="jyt-board__small" style={{ fontWeight: 400 }}>
            {t("partner.designs.board.tiles.addPhotoHint")}
          </span>
        </Link>
      )
    case "material":
      return (
        <div className="jyt-board__tile" style={style}>
          <Tape tile={tile} />
          {tile.photoUrl ? (
            <img className="jyt-board__picture" src={tile.photoUrl} alt="" loading="lazy" />
          ) : (
            <div aria-hidden="true" className="jyt-board__weave" />
          )}
          <div style={{ padding: "0 4px 4px" }}>
            <div className="jyt-board__name jyt-board__clamp">{tile.name}</div>
            {(tile.quantity || tile.fromJyt) && (
              <div className="jyt-board__small" style={{ marginTop: 2 }}>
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
        <Link to={`${base}/add-inventory`} className="jyt-board__tile jyt-board__tile--dashed jyt-board__tile--small jyt-board__tile--short" style={style}>
          {t("partner.designs.board.tiles.moreMaterials", { count: tile.count })}
        </Link>
      )
    case "colours":
      return (
        <div className="jyt-board__tile jyt-board__tile--pad jyt-board__tile--small jyt-board__tile--short" style={style}>
          <Tape tile={tile} />
          <div className="jyt-board__label">{t("partner.designs.board.tiles.colours")}</div>
          <ul className="jyt-board__swatches">
            {tile.colours.map((c, i) => (
              <li key={`${c.name}-${i}`}>
                <span aria-hidden="true" className="jyt-board__dot" style={{ background: c.value }} />
                <span className="jyt-board__clamp" style={{ "--jb-lines": 1 } as CSSProperties}>
                  {c.name}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )
    case "sizes":
      return (
        <div className="jyt-board__tile jyt-board__tile--sticky jyt-board__tile--short" style={style}>
          <div className="jyt-board__label">{t("partner.designs.board.tiles.sizes")}</div>
          <div className="jyt-board__hand jyt-board__sizes-big">{tile.sizes.map((s) => s.label).join(" + ")}</div>
          {tile.sizes.some((s) => s.measurements) && (
            <div className="jyt-board__small">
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
        <div className="jyt-board__tile jyt-board__tile--pad jyt-board__tile--short" style={style}>
          <Tape tile={tile} />
          <div className="jyt-board__label">{t("partner.designs.board.tiles.notes")}</div>
          <div className="jyt-board__hand jyt-board__note">{tile.text}</div>
        </div>
      )
    case "moodboard":
      return (
        <div className="jyt-board__tile jyt-board__tile--pad jyt-board__tile--short" style={style}>
          <Tape tile={tile} />
          <div className="jyt-board__label">{t("partner.designs.board.tiles.moodboard")}</div>
          <div className="jyt-board__small" style={{ flex: 1 }}>
            {tile.started
              ? t("partner.designs.board.tiles.moodboardCount", { frames: tile.frames, elements: tile.elements })
              : t("partner.designs.board.tiles.moodboardEmpty")}
          </div>
          <Link className="jyt-btn jyt-btn--white" to={`/designs/${designId}/moodboard`} style={{ alignSelf: "flex-start" }}>
            {tile.started
              ? t("partner.designs.board.tiles.moodboardOpen")
              : t("partner.designs.board.tiles.moodboardStart")}
          </Link>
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
 * One stage of the work, in the mock-up's card: what was asked, who has it,
 * the price, how much is paid, and that stage's own actions. The stage that
 * needs the partner carries the marigold outline.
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

  return (
    <section
      id={stageAnchorId(request.id)}
      className={turn ? "jyt-board__stage jyt-board__stage--turn" : "jyt-board__stage"}
      aria-labelledby={`jyt-stage-${request.id}`}
    >
      <div className="jyt-board__row" style={{ justifyContent: "space-between" }}>
        <h3 id={`jyt-stage-${request.id}`} className="jyt-board__display jyt-board__stage-title">
          {t("partner.designs.board.work.stageTitle", { n: stage, work: workName(f.technique) })}
        </h3>
        <span
          className={
            turn
              ? "jyt-board__pill jyt-board__pill--turn"
              : done || stepKey === "wait_for_estimates"
              ? "jyt-board__pill jyt-board__pill--quiet"
              : "jyt-board__pill"
          }
        >
          {t(`partner.designs.board.work.pill.${stepKey}` as "partner.designs.board.work.pill.done")}
        </span>
      </div>

      <div className="jyt-board__small">
        <div>{ask}</div>
        {after != null && <div>{t("partner.designs.board.work.after", { n: after })}</div>}
      </div>

      {accepted ? (
        <>
          <div style={{ fontSize: 16 }}>
            <strong>{accepted.maker.name ?? t("partner.designs.nextStep.maker")}.</strong> {priceLine(accepted)}
          </div>
          {bill && (
            <>
              <div
                role="img"
                className="jyt-board__bar"
                aria-label={t("partner.designs.board.work.paidAria", { percent: paidPercent(bill.paid, bill.total) })}
              >
                <div style={{ width: `${paidPercent(bill.paid, bill.total)}%` }} />
              </div>
              <div className="jyt-board__small">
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
            <div
              key={e.response_id}
              className={firm ? "jyt-board__offer" : "jyt-board__offer jyt-board__offer--waiting"}
            >
              <div>
                <div className="jyt-board__name">{e.maker.name ?? e.maker.id}</div>
                <div className="jyt-board__small">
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
                {e.notes && <div className="jyt-board__small">“{e.notes}”</div>}
              </div>
              {firm &&
                (blocked ? (
                  <span className="jyt-board__small">
                    {t("partner.designs.board.work.acceptBlocked", { n: after ?? stage - 1 })}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="jyt-btn jyt-btn--ink"
                    disabled={accepting}
                    onClick={() => onAccept(request.id, e)}
                  >
                    {t("partner.designs.board.work.accept")}
                  </button>
                ))}
            </div>
          )
        })
      )}

      <div className="jyt-board__row" style={{ marginTop: 4 }}>
        {accepted && bill && !job && bill.job_status === "awaiting_payment" && (
          <>
            <PayEstimateButton bill={bill} className="jyt-btn jyt-btn--ink" />
            <button
              type="button"
              className="jyt-btn jyt-btn--white"
              disabled={withdrawing}
              onClick={() => onWithdraw(request.id, accepted)}
            >
              {t("partner.designs.board.work.withdraw")}
            </button>
          </>
        )}
        {job && bill?.due_now && !bill.balance_on_hold && (
          <PayEstimateButton bill={bill} className="jyt-btn jyt-btn--ink" />
        )}
        {job && bill?.quality_check_task_id && !bill.quality_checked_at && !bill.rework_task_id && (
          <Link className="jyt-btn jyt-btn--ink" to={`/tasks/${bill.quality_check_task_id}`}>
            {t("partner.designs.board.work.checkWork")}
          </Link>
        )}
        {job?.producer_run_id && (
          <Link className="jyt-btn jyt-btn--white" to={`/production-runs/${job.producer_run_id}`}>
            {t("partner.designs.board.work.viewJob")}
          </Link>
        )}
        {job && (
          <button type="button" className="jyt-btn jyt-btn--white" aria-expanded={panelOpen} onClick={onTogglePanel}>
            {panelOpen
              ? t("partner.designs.board.work.hidePieces")
              : t("partner.designs.board.work.piecesAndMaterial")}
          </button>
        )}
        {stepKey === "ask_again" && (
          <Link className="jyt-btn jyt-btn--ink" to={`/designs/${designId}/estimate-request`}>
            {t("partner.designs.board.work.askOthers")}
          </Link>
        )}
        <Link className="jyt-btn jyt-btn--quiet" to={`/designs/${designId}/estimate-request?after=${request.id}`}>
          {t("partner.designs.board.work.addNext")}
        </Link>
      </div>

      {job && bill?.quality_check_task_id && !bill.quality_checked_at && !bill.rework_task_id && (
        <ReportProblem bill={bill} />
      )}
    </section>
  )
}

/**
 * The work is not right: the maker reworks it (up to the allowed tries); one
 * more failure after that returns the money. Same action as the plan table's.
 */
const ReportProblem = ({ bill }: { bill: EstimateBill }) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState("")
  const { mutateAsync, isPending } = useEstimateJobCheck(bill.job_id)
  const last = bill.reworks_used >= bill.reworks_allowed
  const fieldId = `jyt-problem-${bill.job_id}`

  if (!open) {
    return (
      <div>
        <button type="button" className="jyt-btn jyt-btn--quiet" onClick={() => setOpen(true)}>
          {t("partner.designs.board.work.reportProblem")}
        </button>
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
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <label htmlFor={fieldId} className="jyt-board__label">
        {t("partner.designs.board.work.problem.label")}
      </label>
      <textarea
        id={fieldId}
        className="jyt-board__textarea"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <div className="jyt-board__small">
        {last
          ? t("partner.designs.board.work.problem.last")
          : t("partner.designs.board.work.problem.rework", {
              n: bill.reworks_used + 1,
              max: bill.reworks_allowed,
            })}
      </div>
      <div className="jyt-board__row">
        <button type="button" className="jyt-btn jyt-btn--white" onClick={() => setOpen(false)}>
          {t("partner.designs.board.work.problem.cancel")}
        </button>
        <button
          type="button"
          className="jyt-btn jyt-btn--ink"
          disabled={isPending || !notes.trim()}
          onClick={send}
        >
          {last
            ? t("partner.designs.board.work.problem.sendLast")
            : t("partner.designs.board.work.problem.send")}
        </button>
      </div>
    </div>
  )
}
