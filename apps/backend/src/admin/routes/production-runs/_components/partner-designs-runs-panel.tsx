import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Badge, Button, Container, Heading, Table, Text, Tooltip } from "@medusajs/ui"

import {
  usePartnerDesignsAndRuns,
  type PartnerDesignGroup,
  type PartnerRunRow,
  type PartnerRunState,
} from "../../../hooks/api/partner-designs-and-runs"

const inr = (n: number) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"
const short = (id: string) => `…${id.slice(-8)}`

const STATE: Record<PartnerRunState, { label: string; color: "green" | "orange" | "blue" | "grey" | "red" | "purple" }> = {
  not_sent: { label: "Not sent", color: "grey" },
  sent: { label: "Sent, not accepted", color: "orange" },
  in_progress: { label: "In progress", color: "blue" },
  finished_not_completed: { label: "Finished, not completed", color: "purple" },
  completed: { label: "Completed", color: "green" },
  cancelled: { label: "Cancelled", color: "red" },
}

const FILTERS = [
  { value: "all", label: "All designs" },
  { value: "open", label: "Open work" },
  { value: "finished", label: "Finished, not completed" },
  { value: "completed", label: "Completed" },
  { value: "no_price", label: "No price" },
  { value: "no_runs", label: "No runs yet" },
] as const

const groupMatches = (g: PartnerDesignGroup, f: string) => {
  if (f === "open") return g.totals.open_runs > 0
  if (f === "finished") return g.totals.finished_not_completed > 0
  if (f === "completed") return g.runs.some((r) => r.state === "completed")
  if (f === "no_price") return g.totals.no_price > 0
  if (f === "no_runs") return g.totals.runs === 0
  return true
}
const runMatches = (r: PartnerRunRow, f: string) => {
  if (f === "open") return ["not_sent", "sent", "in_progress", "finished_not_completed"].includes(r.state)
  if (f === "finished") return r.state === "finished_not_completed"
  if (f === "completed") return r.state === "completed"
  if (f === "no_price") return r.price == null && r.state !== "cancelled"
  return true
}

const outputText = (r: PartnerRunRow) =>
  (r.output || [])
    .map((o) => [o.size_label, o.color].filter(Boolean).join(" / ") + ` × ${o.quantity}`)
    .join(", ")

const Stat = ({ label, value, hint }: { label: string; value: string | number; hint?: string }) => (
  <div className="flex flex-col gap-y-0.5 px-4 py-3">
    <Text size="xsmall" className="text-ui-fg-subtle">
      {hint ? (
        <Tooltip content={hint}>
          <span className="cursor-help underline decoration-dotted">{label}</span>
        </Tooltip>
      ) : (
        label
      )}
    </Text>
    <Text weight="plus">{value}</Text>
  </div>
)

/**
 * One partner's designs and production runs, grouped by design, with ordered /
 * made / open pieces (#2775, founder 2026-12-05). Data:
 * GET /admin/partners/:id/designs-and-runs.
 */
export const PartnerDesignsRunsPanel = ({ partnerId }: { partnerId: string }) => {
  const { data, isPending, isError, error } = usePartnerDesignsAndRuns(partnerId)
  const [filter, setFilter] = useState<string>("all")
  const [showCancelled, setShowCancelled] = useState(false)

  const groups = useMemo(
    () => (data?.designs ?? []).filter((g) => groupMatches(g, filter)),
    [data, filter]
  )

  if (isPending) {
    return <Text size="small" className="text-ui-fg-subtle">Reading designs and runs…</Text>
  }
  if (isError || !data) {
    return (
      <Text size="small" className="text-ui-fg-error">
        Could not load: {(error as any)?.message || "unknown error"}
      </Text>
    )
  }

  const t = data.totals
  return (
    <div className="flex flex-col gap-y-4" data-testid="partner-designs-runs">
      <Container className="divide-y p-0">
        <div className="flex items-start justify-between px-6 py-4">
          <div>
            <Heading level="h2">{data.partner.name || "Partner"} — designs &amp; runs</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Grouped by design, newest activity first. Cancelled runs count toward nothing.
            </Text>
          </div>
          <Link to={`/partners/${partnerId}`}>
            <Button size="small" variant="transparent">Partner page</Button>
          </Link>
        </div>
        <div className="grid grid-cols-2 divide-x md:grid-cols-6" data-testid="partner-designs-runs-totals">
          <Stat label="Designs" value={`${t.designs_with_runs} with runs / ${t.designs}`} />
          <Stat label="Runs" value={t.runs} />
          <Stat label="Pieces ordered" value={t.ordered} />
          <Stat label="Pieces made" value={t.made} hint="Good pieces on completed runs." />
          <Stat label="Open" value={`${t.open_runs} run${t.open_runs === 1 ? "" : "s"} · ${t.open_pieces} pcs`} hint="Not sent, sent, in progress, or finished but not completed." />
          <Stat label="Finished, not completed" value={t.finished_not_completed} hint="Work done; waiting for the partner (or you) to complete with a price." />
        </div>
        <div className="flex flex-wrap items-center gap-2 px-6 py-3">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                filter === f.value
                  ? "border-ui-border-strong bg-ui-bg-subtle text-ui-fg-base"
                  : "border-transparent bg-ui-bg-base text-ui-fg-subtle hover:text-ui-fg-base"
              }`}
            >
              {f.label}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1 text-xs text-ui-fg-subtle">
            <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} />
            Show cancelled runs
          </label>
        </div>
      </Container>

      {groups.length === 0 ? (
        <Text size="small" className="text-ui-fg-muted">No design matches this filter.</Text>
      ) : (
        groups.map((g) => {
          const runs = g.runs.filter(
            (r) => (showCancelled || r.state !== "cancelled") && (filter === "all" || filter === "no_runs" || runMatches(r, filter))
          )
          return (
            <Container key={g.design_id ?? "none"} className="divide-y p-0" data-testid="partner-design-group">
              <div className="flex items-center gap-3 px-6 py-3">
                {g.thumbnail_url ? (
                  <img src={g.thumbnail_url} alt="" className="h-10 w-10 rounded object-cover" />
                ) : (
                  <div className="bg-ui-bg-subtle h-10 w-10 rounded" />
                )}
                <div className="flex min-w-0 flex-1 flex-col">
                  {g.design_id ? (
                    <Link to={`/designs/${g.design_id}`} className="text-ui-fg-interactive truncate hover:underline">
                      {g.name || g.design_id}
                    </Link>
                  ) : (
                    <Text weight="plus">{g.name}</Text>
                  )}
                  <div className="flex flex-wrap items-center gap-1">
                    {g.status && <Badge size="2xsmall" color="grey">{g.status.replace(/_/g, " ")}</Badge>}
                    {g.stage_role && <Badge size="2xsmall" color="blue">{g.stage_role}</Badge>}
                    {!g.linked && g.design_id && (
                      <Tooltip content="This partner has runs on the design but is not on its partner roster.">
                        <Badge size="2xsmall" color="orange">not on roster</Badge>
                      </Tooltip>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 gap-4 text-right">
                  <div><Text size="xsmall" className="text-ui-fg-subtle">Runs</Text><Text size="small" weight="plus">{g.totals.runs}</Text></div>
                  <div><Text size="xsmall" className="text-ui-fg-subtle">Ordered</Text><Text size="small" weight="plus">{g.totals.ordered}</Text></div>
                  <div><Text size="xsmall" className="text-ui-fg-subtle">Made</Text><Text size="small" weight="plus">{g.totals.made}</Text></div>
                  <div><Text size="xsmall" className="text-ui-fg-subtle">Open pcs</Text><Text size="small" weight="plus">{g.totals.open_pieces}</Text></div>
                </div>
              </div>
              {runs.length > 0 && (
                <Table>
                  <Table.Header>
                    <Table.Row>
                      <Table.HeaderCell>Run</Table.HeaderCell>
                      <Table.HeaderCell>Created</Table.HeaderCell>
                      <Table.HeaderCell className="text-right">Qty</Table.HeaderCell>
                      <Table.HeaderCell className="text-right">Made</Table.HeaderCell>
                      <Table.HeaderCell>Size / colour</Table.HeaderCell>
                      <Table.HeaderCell className="text-right">Price</Table.HeaderCell>
                      <Table.HeaderCell>State</Table.HeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {runs.map((r) => (
                      <Table.Row key={r.id} data-testid="partner-run-row" data-state={r.state}>
                        <Table.Cell>
                          <Link to={`/production-runs/${r.id}`} className="text-ui-fg-interactive hover:underline">
                            {short(r.id)}
                          </Link>
                          {r.run_type === "sample" && (
                            <Badge size="2xsmall" color="grey" className="ml-1">sample</Badge>
                          )}
                        </Table.Cell>
                        <Table.Cell>{day(r.created_at)}</Table.Cell>
                        <Table.Cell className="text-right">{r.quantity}</Table.Cell>
                        <Table.Cell className="text-right">{r.produced_quantity ?? "—"}</Table.Cell>
                        <Table.Cell className="text-ui-fg-subtle text-xs">{outputText(r) || "—"}</Table.Cell>
                        <Table.Cell className="text-right">
                          {r.price == null ? (
                            <span className="text-ui-fg-muted">no price</span>
                          ) : (
                            <span>
                              {inr(r.price)}
                              <span className="text-ui-fg-muted text-xs">{r.price_basis === "per_unit" ? " /pc" : " total"}</span>
                            </span>
                          )}
                        </Table.Cell>
                        <Table.Cell>
                          <Tooltip
                            content={[
                              r.started_at && `started ${day(r.started_at)}`,
                              r.finished_at && `finished ${day(r.finished_at)}`,
                              r.completed_at && `completed ${day(r.completed_at)}`,
                            ].filter(Boolean).join(" · ") || "not started"}
                          >
                            <Badge size="2xsmall" color={STATE[r.state].color}>{STATE[r.state].label}</Badge>
                          </Tooltip>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              )}
            </Container>
          )
        })
      )}
    </div>
  )
}
