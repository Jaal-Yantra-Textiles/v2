import { useState } from "react"
import { Link, UIMatch, useParams } from "react-router-dom"
import { Badge, Button, Container, Heading, Text, Textarea, toast } from "@medusajs/ui"

import { TwoColumnPage } from "../../../components/pages/two-column-pages"
import { TwoColumnPageSkeleton } from "../../../components/table/skeleton"
import {
  AdminDyeJob,
  PAYOUT_HOLD_LABEL,
  useDyeJob,
  useRecordDyeJobCheck,
  useSettleDyeJob,
} from "../../../hooks/api/dye-jobs"
import { useInventoryItem } from "../../../hooks/api/raw-materials"
import { useStockLocations } from "../../../hooks/api/stock_location"
import { DyeJobStatusBadge, formatInr, formatMetres } from "../_components/dye-job-badges"

const fmtDate = (v?: string | null) =>
  v ? new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—"

/** Two-cell row, Medusa's SectionRow layout. */
const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
    <Text size="small" leading="compact" weight="plus">
      {label}
    </Text>
    <div className="text-ui-fg-base">
      {typeof children === "string" || typeof children === "number" ? (
        <Text size="small" leading="compact">
          {children}
        </Text>
      ) : (
        children
      )}
    </div>
  </div>
)

const useItemTitle = (id?: string | null) => {
  const { inventory_item } = useInventoryItem(id || "", { fields: "id,title,sku" }, { enabled: !!id })
  const i: any = inventory_item
  return i ? [i.title, i.sku].filter(Boolean).join(" · ") : id || "—"
}

const OverviewSection = ({ job }: { job: AdminDyeJob }) => {
  const d = job.dye_job
  const { stock_locations = [] } = useStockLocations()
  const loc = (id?: string | null) => (stock_locations as any[]).find((l) => l.id === id)?.name || id || "—"
  const fabric = useItemTitle(d.input_inventory_item_id)
  const dyed = useItemTitle(d.output_inventory_item_id)

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading>Dyed to {d.target_color}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {job.partner_name ? (
              <>
                By{" "}
                <Link to={`/partners/${job.partner_id}`} className="text-ui-fg-interactive hover:underline">
                  {job.partner_name}
                </Link>{" "}
                ·{" "}
              </>
            ) : null}
            Sent {fmtDate(job.created_at)}
          </Text>
        </div>
        <DyeJobStatusBadge job={{ status: job.status, settled_at: d.settled_at, settle_problem: d.settle_problem, settling: d.settling }} />
      </div>
      <Row label="Fabric sent">{fabric}</Row>
      <Row label="Comes back as">{dyed}</Row>
      <Row label="From">{loc(d.from_location_id)}</Row>
      <Row label="Dyer's unit">{loc(d.dyer_location_id)}</Row>
      <Row label="Metres sent">{formatMetres(d.metres_sent)}</Row>
      <Row label="Counted in at the dyer">{d.metres_received != null ? formatMetres(d.metres_received) : "Not yet"}</Row>
      <Row label="Dyed metres out">{d.metres_out != null ? formatMetres(d.metres_out) : "Not yet"}</Row>
      <Row label="Dyed fabric">
        {d.return_to_origin ? `Comes back to ${loc(d.from_location_id)}` : "Stays at the dyer's unit"}
      </Row>
      <Row label="Production run">
        <Link to={`/production-runs/${job.production_run_id}`} className="text-ui-fg-interactive txt-compact-small hover:underline">
          Open the run
        </Link>
      </Row>
    </Container>
  )
}

const CheckSection = ({ job }: { job: AdminDyeJob }) => {
  const d = job.dye_job
  const [note, setNote] = useState("")
  const { mutateAsync, isPending, variables } = useRecordDyeJobCheck(job.production_run_id)
  const counted = !!d.settled_at
  const history = d.check?.history ?? []

  const record = async (result: "pass" | "fail") => {
    if (result === "fail" && !note.trim()) {
      toast.error("Say what is wrong with the fabric; the dyer is told.")
      return
    }
    try {
      await mutateAsync({ result, note: note.trim() || undefined })
      setNote("")
      toast.success(result === "pass" ? "Passed. The dyer can now be paid." : "Failed. The dyer has been asked to redye.")
    } catch (e: any) {
      toast.error(e?.message || "Could not record the check")
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Quality check</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Colour, evenness, shrinkage. A pass releases the dyer's pay; a fail sends them your note.
          </Text>
        </div>
        {d.check?.status === "passed" ? (
          <Badge size="2xsmall" color="green">Passed</Badge>
        ) : d.check?.status === "failed" ? (
          <Badge size="2xsmall" color="red">Failed</Badge>
        ) : (
          <Badge size="2xsmall" color="grey">Not checked</Badge>
        )}
      </div>

      {!counted ? (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            The check opens once the dyer has finished and the dyed metres are counted in.
          </Text>
        </div>
      ) : (
        <div className="flex flex-col gap-y-3 px-6 py-4">
          <Textarea
            rows={2}
            placeholder="Note (needed for a fail, e.g. 'patchy on one edge')"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={isPending}
          />
          <div className="flex items-center justify-end gap-x-2">
            <Button
              size="small"
              variant="secondary"
              onClick={() => record("fail")}
              isLoading={isPending && variables?.result === "fail"}
              disabled={isPending}
            >
              Fail — redye
            </Button>
            <Button
              size="small"
              onClick={() => record("pass")}
              isLoading={isPending && variables?.result === "pass"}
              disabled={isPending}
            >
              Pass
            </Button>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="flex flex-col gap-y-2 px-6 py-4">
          <Text size="small" leading="compact" weight="plus">
            History
          </Text>
          {[...history].reverse().map((h, i) => (
            <div key={i} className="flex items-start justify-between gap-x-4">
              <Text size="small" className="text-ui-fg-subtle">
                {h.status === "passed" ? "Passed" : h.status === "failed" ? "Failed" : h.status}
                {h.note ? ` — ${h.note}` : ""}
              </Text>
              <Text size="xsmall" className="text-ui-fg-muted shrink-0">
                {fmtDate(h.at)}
              </Text>
            </div>
          ))}
        </div>
      )}
    </Container>
  )
}

const PaySection = ({ job }: { job: AdminDyeJob }) => {
  const d = job.dye_job
  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Dyer's pay</Heading>
        {job.status === "cancelled" ? null : job.payout_hold ? (
          <Badge size="2xsmall" color={job.payout_hold === "check_failed" ? "red" : "orange"}>
            {PAYOUT_HOLD_LABEL[job.payout_hold]}
          </Badge>
        ) : (
          <Badge size="2xsmall" color="green">Can be paid</Badge>
        )}
      </div>
      <Row label="Rate">{`${formatInr(d.rate_per_m)} × ${formatMetres(d.metres_sent)}`}</Row>
      <Row label="Batch fee">{formatInr(d.batch_fee)}</Row>
      <Row label="Total">
        <Text size="small" leading="compact" weight="plus">
          {formatInr(d.pay)}
        </Text>
      </Row>
      <div className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          Paid on metres sent, not metres back. Pay it from Payment submissions once the check has passed.
        </Text>
      </div>
    </Container>
  )
}

/**
 * Shown only when completion did not swap the stock. A settle that crashed
 * part-way (`settling` stuck true) cannot be retried from here — the retry
 * would just answer "already settling" — so say so instead of offering a
 * button that does nothing.
 */
const StockSwapSection = ({ job }: { job: AdminDyeJob }) => {
  const d = job.dye_job
  const { mutateAsync, isPending } = useSettleDyeJob(job.production_run_id)
  if (job.status !== "completed" || d.settled_at) return null

  const retry = async () => {
    try {
      const out = await mutateAsync()
      if (out.settled) toast.success("Stock swapped. The dyed metres are on the books.")
      else toast.error(`Still not swapped: ${out.reason?.replace(/_/g, " ") || "unknown reason"}`)
    } catch (e: any) {
      toast.error(e?.message || "Could not retry")
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Stock not swapped</Heading>
      </div>
      <div className="flex flex-col gap-y-3 px-6 py-4">
        {d.settling ? (
          <Text size="small" className="text-ui-fg-subtle">
            A stock swap started and did not finish, so it cannot be retried from here. Ask a developer to check
            this job before anything else moves.
          </Text>
        ) : (
          <>
            <Text size="small" className="text-ui-fg-subtle">
              {d.settle_problem
                ? `The dyer finished, but: ${d.settle_problem.replace(/_/g, " ")}. Count the fabric in at the dyer's unit, then retry.`
                : "The dyer finished; the swap has not run yet."}
            </Text>
            <div className="flex justify-end">
              <Button size="small" variant="secondary" onClick={retry} isLoading={isPending}>
                Retry stock swap
              </Button>
            </div>
          </>
        )}
      </div>
    </Container>
  )
}

const DyeJobDetailPage = () => {
  const { id } = useParams()
  const { dye_job, isLoading, isError, error } = useDyeJob(id!, { enabled: !!id })

  if (isError) throw error
  if (isLoading || !dye_job) {
    return <TwoColumnPageSkeleton mainSections={2} sidebarSections={1} />
  }

  return (
    <TwoColumnPage data={dye_job} hasOutlet={false} showJSON>
      <TwoColumnPage.Main>
        <OverviewSection job={dye_job} />
        <CheckSection job={dye_job} />
      </TwoColumnPage.Main>
      <TwoColumnPage.Sidebar>
        <PaySection job={dye_job} />
        <StockSwapSection job={dye_job} />
      </TwoColumnPage.Sidebar>
    </TwoColumnPage>
  )
}

export default DyeJobDetailPage

export const handle = {
  breadcrumb: (match: UIMatch<{ dye_job?: AdminDyeJob }>) => match.params.id ?? "Dye job",
}
