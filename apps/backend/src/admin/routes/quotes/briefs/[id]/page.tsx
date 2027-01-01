import { ArrowPath, ChatBubbleLeftRight, CurrencyDollar, Eye, EyeSlash, Link as LinkIcon, PencilSquare, Plus } from "@medusajs/icons"
import {
  Badge,
  Button,
  Container,
  DataTable,
  Heading,
  Label,
  StatusBadge,
  Switch,
  Text,
  toast,
  createDataTableColumnHelper,
  useDataTable,
  usePrompt,
} from "@medusajs/ui"
import { Fragment, useMemo, useState } from "react"
import { Link, UIMatch, useNavigate, useParams } from "react-router-dom"

import { ActionMenu } from "../../../../components/common/action-menu"
import { TwoColumnPage } from "../../../../components/pages/two-column-pages"
import { TwoColumnPageSkeleton } from "../../../../components/table/skeleton"
import { AdminBrief, useQuoteBrief, useMakeBriefQuote, useUpdateBriefOption, useUpdateQuoteBrief } from "../../../../hooks/api/quote-briefs"
import { BriefColour, briefAnswerText, colourText } from "../../../../../lib/brief-answer-text"
import { BRIEF_STATUS } from "../page"
import { AutoQuoteCard, AutoQuoteDrawer } from "./auto-quote"
import {
  AddWorkshopDrawer,
  AddWorkshopTarget,
  ChoiceRateDrawer,
  ChoiceTarget,
  IssueLinkDrawer,
  PostUpdateDrawer,
  StatusDrawer,
  StyleDrawer,
  StyleTarget,
} from "./brief-drawers"
import { PartDrawer, PartsCard, PartTarget, stepCounts, StepPartDrawer, StepTarget, TermsDrawer, TRIGGER_WORDS } from "./parts"
import { QuestionDrawer, QuestionTarget } from "./question-drawer"

/**
 * One brief (#2608), laid out like the quote draft page: a read-only record
 * in two columns, each card with its own `…` menu, every edit in a drawer.
 */

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="grid grid-cols-2 items-center px-6 py-4">
    <Text size="small" weight="plus" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="small">{value || "-"}</Text>
  </div>
)

const grouped = (v: number) => Number(v).toLocaleString("en-IN")
const money = (cur: string, low: number, high: number) =>
  `${String(cur).toUpperCase()} ${grouped(low)}${high !== low ? `–${grouped(high)}` : ""}`

/** For staff only: the buyer's page never gets a cost. */
const marginText = (m: any) =>
  m.missing.length
    ? `Costs us ${money(m.currency_code, m.cost_low, m.cost_high)} so far (not known: ${m.missing.join(", ")})`
    : `Costs us ${money(m.currency_code, m.cost_low, m.cost_high)}, we keep ${money(m.currency_code, m.margin_low, m.margin_high)}${
        m.percent_low === null ? "" : ` (${m.percent_low}${m.percent_high !== m.percent_low ? `–${m.percent_high}` : ""}%)`
      }`

const SectionHeader = ({ title, subtitle, menu }: { title: string; subtitle?: string; menu?: React.ReactNode }) => (
  <div className="flex items-center justify-between px-6 py-4">
    <div>
      <Heading level="h2">{title}</Heading>
      {subtitle && (
        <Text size="small" className="text-ui-fg-subtle">
          {subtitle}
        </Text>
      )}
    </div>
    {menu}
  </div>
)

const BriefPage = () => {
  const { id } = useParams()
  const { data, isLoading, isError } = useQuoteBrief(id!)
  const [drawer, setDrawer] = useState<null | "link" | "status" | "update" | "terms" | "auto">(null)
  const [rateTarget, setRateTarget] = useState<ChoiceTarget | null>(null)
  const [addTarget, setAddTarget] = useState<AddWorkshopTarget | null>(null)
  const [styleTarget, setStyleTarget] = useState<StyleTarget | null>(null)
  const [question, setQuestion] = useState<QuestionTarget | null>(null)
  const [part, setPart] = useState<PartTarget | null>(null)
  const [step, setStep] = useState<StepTarget | null>(null)
  const [link, setLink] = useState<string | null>(null)

  if (isLoading) return <TwoColumnPageSkeleton mainSections={3} sidebarSections={2} />
  if (isError || !data?.brief) {
    return (
      <Container>
        <Text size="small" className="text-ui-fg-subtle">
          This brief could not be loaded.
        </Text>
      </Container>
    )
  }
  const b = data.brief
  const st = BRIEF_STATUS[b.status]
  const ratesLocked = b.status === "quoted" || b.status === "closed"

  return (
    <>
      <TwoColumnPage widgets={{ before: [], after: [], sideBefore: [], sideAfter: [] }}>
        <TwoColumnPage.Main>
          {/* ---- identity ---- */}
          <Container className="flex items-start justify-between p-6">
            <div>
              <div className="flex items-center gap-x-2">
                <Heading>{b.title}</Heading>
                <StatusBadge color={st?.color ?? "grey"}>{st?.label ?? b.status}</StatusBadge>
              </div>
              <Text size="small" className="text-ui-fg-subtle">
                Lead: {b.lead?.name ?? b.partner_id} · {b.view_count ?? 0} views ·{" "}
                {b.submitted_at ? `sent by the buyer ${new Date(b.submitted_at).toLocaleString()}` : "not sent by the buyer yet"}
              </Text>
            </div>
            <div className="flex items-center gap-x-2">
              <MakeQuoteButton brief={b} />
              <ActionMenu
                groups={[
                  {
                    actions: [
                      {
                        icon: b.has_link ? <ArrowPath /> : <LinkIcon />,
                        label: b.has_link ? "Issue a new link" : "Open and get the link",
                        onClick: () => setDrawer("link"),
                      },
                      { icon: <PencilSquare />, label: "Change status", onClick: () => setDrawer("status") },
                      { icon: <CurrencyDollar />, label: "Set GST and deposit", onClick: () => setDrawer("terms") },
                    ],
                  },
                ]}
              />
            </div>
          </Container>

          {/* The raw token comes back once; this card holds the only copy. */}
          {link && (
            <Container className="flex flex-col gap-y-1 border-ui-border-interactive p-6">
              <Text size="small" weight="plus">
                Buyer's link (shown once, copy it now)
              </Text>
              <Text size="small" className="break-all font-mono">
                {link}
              </Text>
            </Container>
          )}

          {/* ---- one card per style: a DataTable of step × workshop ---- */}
          {b.options.map((o: any) => (
            <Fragment key={o.id}>
              {o.parts && <PartsCard briefId={b.id} option={o} locked={ratesLocked} onEdit={setPart} />}
              <OptionTable
                briefId={b.id}
                option={o}
                lastShown={b.options.filter((x: any) => !x.hidden).length === 1}
                ratesLocked={ratesLocked}
                onEditRate={setRateTarget}
                onAddWorkshop={setAddTarget}
                onEditStyle={setStyleTarget}
                onAddPart={() => setPart({ optionId: o.id, styleTitle: o.title, part: null })}
                onEditStep={setStep}
              />
            </Fragment>
          ))}

          {/* ---- her answers ---- */}
          <Container className="divide-y p-0">
            <SectionHeader
              title="Questions and answers"
              menu={
                <ActionMenu
                  groups={[
                    {
                      actions: [
                        {
                          icon: <Plus />,
                          label: "Add a question",
                          disabled: ratesLocked,
                          disabledTooltip: "This brief is quoted or closed; its questions no longer change.",
                          onClick: () => setQuestion("new"),
                        },
                      ],
                    },
                  ]}
                />
              }
            />
            {b.questions.map((q: any) => (
              <div key={q.id} className="flex items-start gap-x-3 px-6 py-4">
                <div className="grid min-w-0 flex-1 grid-cols-1 gap-x-4 gap-y-1 md:grid-cols-2">
                  <div>
                    <Text size="small" weight="plus" className="text-ui-fg-subtle">
                      {q.label}
                    </Text>
                    {partTitle(b, q.part_id) && (
                      <Text size="xsmall" className="text-ui-fg-muted">
                        {partTitle(b, q.part_id)}
                      </Text>
                    )}
                  </div>
                  <div>
                    <Answer question={q} />
                    {q.pieces && !q.pieces.ok && (
                      <Badge size="2xsmall" color="orange">
                        {q.pieces.given} of {q.pieces.needed} pieces
                      </Badge>
                    )}
                  </div>
                </div>
                <ActionMenu
                  groups={[
                    {
                      actions: [
                        {
                          icon: <PencilSquare />,
                          label: "Change question",
                          disabled: ratesLocked,
                          disabledTooltip: "This brief is quoted or closed; its questions no longer change.",
                          onClick: () => setQuestion(q),
                        },
                      ],
                    },
                  ]}
                />
              </div>
            ))}
          </Container>
        </TwoColumnPage.Main>

        <TwoColumnPage.Sidebar>
          <BuyerCard brief={b} />
          <AutoQuoteCard brief={b} onEdit={() => setDrawer("auto")} />

          {/* ---- updates on her page ---- */}
          <Container className="divide-y p-0">
            <SectionHeader
              title="Updates"
              subtitle="Shown on the buyer's page"
              menu={
                <ActionMenu
                  groups={[
                    { actions: [{ icon: <ChatBubbleLeftRight />, label: "Post an update", onClick: () => setDrawer("update") }] },
                  ]}
                />
              }
            />
            {b.updates.length ? (
              b.updates.map((u: any) => (
                <div key={u.id} className="flex flex-col px-6 py-3">
                  <Text size="xsmall" className="text-ui-fg-muted">
                    {new Date(u.created_at).toLocaleString()} · {u.kind}
                  </Text>
                  <Text size="small">{u.message}</Text>
                </div>
              ))
            ) : (
              <div className="px-6 py-4">
                <Text size="small" className="text-ui-fg-subtle">
                  Nothing posted yet.
                </Text>
              </div>
            )}
          </Container>
        </TwoColumnPage.Sidebar>
      </TwoColumnPage>

      <ChoiceRateDrawer briefId={b.id} target={rateTarget} onClose={() => setRateTarget(null)} />
      <AddWorkshopDrawer briefId={b.id} target={addTarget} onClose={() => setAddTarget(null)} />
      <StyleDrawer briefId={b.id} target={styleTarget} onClose={() => setStyleTarget(null)} />
      <IssueLinkDrawer brief={b} open={drawer === "link"} onClose={() => setDrawer(null)} onIssued={setLink} />
      <StatusDrawer brief={b} open={drawer === "status"} onClose={() => setDrawer(null)} />
      <PartDrawer briefId={b.id} target={part} onClose={() => setPart(null)} />
      <StepPartDrawer briefId={b.id} target={step} onClose={() => setStep(null)} />
      <TermsDrawer brief={b} open={drawer === "terms"} onClose={() => setDrawer(null)} />
      <AutoQuoteDrawer brief={b} open={drawer === "auto"} onClose={() => setDrawer(null)} />
      <QuestionDrawer
        briefId={b.id}
        parts={b.options.flatMap((o: any) => o.parts ?? [])}
        target={question}
        takenKeys={b.questions.map((q: any) => q.key)}
        onClose={() => setQuestion(null)}
      />
      <PostUpdateDrawer briefId={b.id} open={drawer === "update"} onClose={() => setDrawer(null)} />
    </>
  )
}

/** Only a brief the buyer sent can become a quote. An open draft is opened again, never made twice. */
const MakeQuoteButton = ({ brief: b }: { brief: AdminBrief }) => {
  const make = useMakeBriefQuote(b.id)
  const navigate = useNavigate()
  if (!["submitted", "sampling", "quoted"].includes(b.status)) return null
  return (
    <Button
      size="small"
      variant="secondary"
      className="shrink-0 whitespace-nowrap"
      isLoading={make.isPending}
      onClick={() =>
        make.mutate(
          {},
          {
            onSuccess: ({ draft_id }) => navigate(`/quotes/drafts/${draft_id}`),
            onError: (e) => toast.error(e.message),
          }
        )
      }
    >
      {b.status === "quoted" ? "Make a new quote" : "Make a quote"}
    </Button>
  )
}

const partTitle = (b: AdminBrief, partId: string | undefined): string | null =>
  b.options.flatMap((o: any) => o.parts ?? []).find((p: any) => p.id === partId)?.title ?? null

const Answer = ({ question: q }: { question: any }) => {
  if (q.kind === "file" && Array.isArray(q.answer) && q.answer.length) {
    return (
      <Text size="small" as="div" className="break-words">
        {(q.answer as any[]).map((f) => (
          <a key={f.url} href={f.url} target="_blank" rel="noreferrer" className="text-ui-fg-interactive mr-2 underline">
            {f.name}
          </a>
        ))}
      </Text>
    )
  }
  if (q.kind === "colours" && Array.isArray(q.answer) && q.answer.length) {
    return (
      <ul className="flex flex-col gap-y-1">
        {(q.answer as BriefColour[]).map((c, i) => (
          <li key={i} className="flex items-center gap-x-2">
            <span
              aria-hidden
              className={`border-ui-border-base size-5 shrink-0 rounded border ${c.hex ? "" : "border-dashed"}`}
              style={c.hex ? { backgroundColor: c.hex } : undefined}
            />
            <Text size="small" className="min-w-0 break-words">
              {colourText(c)}
            </Text>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <Text size="small" className="min-w-0 break-words">
      {briefAnswerText(q) ?? "-"}
    </Text>
  )
}

/** One row per workshop per step; a step with no workshop is one "exploring" row. */
type WorkshopRow = {
  id: string
  step: any
  choice: any | null
}

const rowHelper = createDataTableColumnHelper<WorkshopRow>()

/** Edit a style's words, or take it off the buyer's page and put it back. */
const StyleMenu = ({
  briefId,
  option: o,
  lastShown,
  locked,
  onEdit,
  onAddPart,
}: {
  briefId: string
  option: any
  lastShown: boolean
  locked: boolean
  onEdit: (t: StyleTarget) => void
  onAddPart: () => void
}) => {
  const update = useUpdateBriefOption(briefId)
  const prompt = usePrompt()
  const lockedTooltip = "This brief is quoted or closed; its styles no longer change."

  const setHidden = async (hidden: boolean) => {
    if (hidden) {
      const ok = await prompt({
        title: `Hide "${o.title}"?`,
        description: "The buyer no longer sees this style on their page. Nothing is deleted and you can show it again.",
        confirmText: "Hide",
        variant: "confirmation",
      })
      if (!ok) return
    }
    update.mutate(
      { optionId: o.id, hidden },
      {
        onSuccess: () => toast.success(hidden ? "Hidden from the buyer" : "The buyer sees this style again"),
        onError: (e) => toast.error(e.message),
      }
    )
  }

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              icon: <PencilSquare />,
              label: "Edit style",
              disabled: locked,
              disabledTooltip: lockedTooltip,
              onClick: () => onEdit({ id: o.id, title: o.title, description: o.description }),
            },
            { icon: <Plus />, label: "Add a part", disabled: locked, disabledTooltip: lockedTooltip, onClick: onAddPart },
            o.hidden
              ? {
                  icon: <Eye />,
                  label: "Show to the buyer",
                  disabled: locked || update.isPending,
                  disabledTooltip: lockedTooltip,
                  onClick: () => setHidden(false),
                }
              : {
                  icon: <EyeSlash />,
                  label: "Hide from the buyer",
                  disabled: locked || lastShown || update.isPending,
                  disabledTooltip: locked ? lockedTooltip : "This is the only style the buyer sees.",
                  onClick: () => setHidden(true),
                },
          ],
        },
      ]}
    />
  )
}

const OptionTable = ({
  briefId,
  option: o,
  lastShown,
  ratesLocked,
  onEditRate,
  onAddWorkshop,
  onEditStyle,
  onAddPart,
  onEditStep,
}: {
  briefId: string
  option: any
  /** The only style the buyer still sees: it cannot be hidden. */
  lastShown: boolean
  ratesLocked: boolean
  onEditRate: (t: ChoiceTarget) => void
  onAddWorkshop: (t: AddWorkshopTarget) => void
  onEditStyle: (t: StyleTarget) => void
  onAddPart: () => void
  onEditStep: (t: StepTarget) => void
}) => {
  const rows = useMemo<WorkshopRow[]>(
    () =>
      o.steps.flatMap((s: any) =>
        s.choices.length ? s.choices.map((c: any) => ({ id: c.id, step: s, choice: c })) : [{ id: s.id, step: s, choice: null }]
      ),
    [o]
  )

  const columns = useMemo(
    () => [
      rowHelper.display({
        id: "step",
        header: "Step",
        cell: ({ row }) => (
          <div>
            <Text size="small" weight="plus">
              {row.original.step.label}
            </Text>
            {stepCounts(row.original.step, o.parts ?? []) && (
              <Text size="xsmall" className="text-ui-fg-subtle">
                {stepCounts(row.original.step, o.parts ?? [])}
              </Text>
            )}
          </div>
        ),
      }),
      rowHelper.display({
        id: "workshop",
        header: "Workshop",
        cell: ({ row }) => {
          const { step, choice } = row.original
          if (!choice) {
            return (
              <Text size="small" className="text-ui-fg-muted">
                Exploring partners
              </Text>
            )
          }
          return (
            <div className="flex items-center gap-x-2">
              <Text size="small">{choice.partner.name}</Text>
              {choice.id === step.selected_choice_id && (
                <Badge size="2xsmall" color="blue">
                  Buyer's pick
                </Badge>
              )}
            </div>
          )
        },
      }),
      rowHelper.display({
        id: "rate",
        header: "Rate",
        cell: ({ row }) => {
          const c = row.original.choice
          if (!c) return <Text size="small" className="text-ui-fg-muted">-</Text>
          if (!c.estimate) {
            return (
              <Badge size="2xsmall" color="orange">
                Needs a rate
              </Badge>
            )
          }
          return (
            <div>
              <Text size="small">
                {money(c.estimate.currency_code, c.estimate.low, c.estimate.high)}
                {c.estimate.rate_confirmed ? "" : " (unconfirmed)"}
                {c.estimate.stale ? " · stale" : ""}
              </Text>
              {c.cost && (
                <Text size="xsmall" className="text-ui-fg-muted">
                  Costs us {money(c.cost.currency_code, c.cost.low, c.cost.high)}
                </Text>
              )}
            </div>
          )
        },
      }),
      rowHelper.display({
        id: "actions",
        cell: ({ row }) => {
          const { step, choice } = row.original
          const addWorkshop = {
            icon: <Plus />,
            label: `Add a workshop to ${step.label}`,
            disabled: ratesLocked,
            disabledTooltip: "This brief is quoted or closed; its workshops no longer change.",
            onClick: () => onAddWorkshop({ step }),
          }
          const counts = {
            icon: <PencilSquare />,
            label: "Change what it counts",
            disabled: ratesLocked,
            disabledTooltip: "This brief is quoted or closed; its steps no longer change.",
            onClick: () => onEditStep({ step, parts: o.parts ?? [] }),
          }
          if (!choice) {
            return (
              <div className="flex justify-end">
                <ActionMenu groups={[{ actions: [addWorkshop, counts] }]} />
              </div>
            )
          }
          return (
            <div className="flex justify-end">
              <ActionMenu
                groups={[
                  { actions: [addWorkshop, counts] },
                  {
                    actions: [
                      {
                        icon: <CurrencyDollar />,
                        label: choice.rate_id ? "Change rate" : "Attach rate",
                        disabled: ratesLocked,
                        disabledTooltip: "This brief is quoted or closed; its rates no longer change.",
                        onClick: () => onEditRate({ choice, stepLabel: step.label, technique: step.technique }),
                      },
                    ],
                  },
                ]}
              />
            </div>
          )
        },
      }),
    ],
    [o, ratesLocked, onEditRate, onAddWorkshop, onEditStep]
  )

  const table = useDataTable({ columns, data: rows, getRowId: (r) => r.id, rowCount: rows.length })

  return (
    <Container className="divide-y p-0">
      <DataTable instance={table}>
        <DataTable.Toolbar className="flex items-center justify-between px-6 py-4">
          <div>
            <div className="flex items-center gap-x-2">
              <Heading level="h2">{o.title}</Heading>
              {o.buyer_selected && (
                <Badge size="2xsmall" color="green">
                  Buyer's pick
                </Badge>
              )}
              {o.hidden && (
                <Badge size="2xsmall" color="orange">
                  Hidden from the buyer
                </Badge>
              )}
            </div>
            <Text size="small" className="text-ui-fg-subtle">
              {o.estimate?.per_piece_high > 0
                ? `Estimate ${money(o.estimate.currency_code, o.estimate.per_piece_low, o.estimate.per_piece_high)} / piece${
                    o.estimate.complete ? "" : ` so far (to confirm: ${o.estimate.pending_steps.join(", ")})`
                  }`
                : "No estimate yet"}
            </Text>
            {o.margin && (
              <Text size="small" className="text-ui-fg-subtle">
                {marginText(o.margin)}
              </Text>
            )}
          </div>
          <StyleMenu briefId={briefId} option={o} lastShown={lastShown} locked={ratesLocked} onEdit={onEditStyle} onAddPart={onAddPart} />
        </DataTable.Toolbar>
        <DataTable.Table emptyState={{ empty: { heading: "No steps" } }} />
      </DataTable>
    </Container>
  )
}

/** Which words the buyer's page uses under a price. Off = "Freight and taxes not included". */
const DeliveryIncludedRow = ({ brief: b }: { brief: AdminBrief }) => {
  const update = useUpdateQuoteBrief(b.id)
  return (
    <div className="flex items-center justify-between gap-x-4 px-6 py-4">
      <div>
        <Label htmlFor="delivery-included" size="small" weight="plus" className="text-ui-fg-subtle">
          Delivery included
        </Label>
        <Text size="small" className="text-ui-fg-subtle">
          {b.delivery_included ? "The page says delivery is included and tax is added." : "The page says freight and taxes are extra."}
        </Text>
      </div>
      <Switch
        id="delivery-included"
        checked={!!b.delivery_included}
        disabled={update.isPending}
        onCheckedChange={(delivery_included) =>
          update.mutate(
            { delivery_included },
            {
              onSuccess: () => toast.success("Saved"),
              onError: (e) => toast.error("Could not save", { description: e.message }),
            }
          )
        }
      />
    </div>
  )
}

const BuyerCard = ({ brief: b }: { brief: AdminBrief }) => (
  <Container className="divide-y p-0">
    <SectionHeader title="Buyer" />
    <Row label="Contact" value={b.recipient_name} />
    <Row label="Company" value={b.recipient_company} />
    <Row label="Email" value={b.buyer_email} />
    <Row label="Ships to" value={String(b.destination_country_code || "").toUpperCase()} />
    <Row label="Samples" value={b.sample_quantity ? `${b.sample_quantity} pcs${b.sample_days ? ` in ${b.sample_days} days` : ""}` : null} />
    <DeliveryIncludedRow brief={b} />
    <Row label="GST" value={b.gst_rate ? `${b.gst_rate}%` : "Not set"} />
    <Row label="Deposit" value={`${b.deposit_pct ?? 30}%`} />
    {b.deposit_pct != null && <Row label="The rest" value={TRIGGER_WORDS[b.balance_trigger ?? "dispatch"]} />}
    {b.quote_id && (
      <Row
        label="Quote"
        value={
          <Link to={`/quotes/${b.quote_id}`} className="text-ui-fg-interactive">
            Open the quote
          </Link>
        }
      />
    )}
    <Row label="Link" value={b.has_link ? `Issued${b.expires_at ? `, expires ${new Date(b.expires_at).toLocaleDateString()}` : ""}` : "Not issued"} />
    <Row label="CRM" value={b.crm_opportunity_id ? <Badge size="2xsmall" color="green">{b.crm_opportunity_id}</Badge> : null} />
  </Container>
)

export const handle = {
  breadcrumb: (match: UIMatch<{ id: string }>) => match.params.id ?? "Brief",
}

export default BriefPage
