import { Badge, Button, Container, Heading, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { Link } from "react-router-dom"

import { RunStagePanel } from "../../../../components/work-orders/run-stage-panel"
import { usePartnerDesignInventory } from "../../../../hooks/api/partner-design-inventory"
import { PartnerDesign } from "../../../../hooks/api/partner-designs"
import {
  EstimateBill,
  EstimateRequest,
  EstimateState,
  MakerEstimate,
  useAcceptEstimate,
  useDesignEstimateRequests,
  useEstimateJobCheck,
  useWithdrawEstimate,
} from "../../../../hooks/api/partner-estimate-requests"
import { usePayPurchaseBill } from "../../../../hooks/api/partner-purchases"

/**
 * #2935 — the requests in STAGE order: a request with no earlier stage (or
 * whose earlier stage is gone) starts a chain; each later stage follows the
 * one it comes after. Oldest chain first.
 */
export const orderStages = (requests: EstimateRequest[]) => {
  const byCreated = [...requests].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const ids = new Set(byCreated.map((r) => r.id))
  const out: { request: EstimateRequest; stage: number; after: number | null }[] = []
  const stageOf = new Map<string, number>()
  const visit = (r: EstimateRequest, after: number | null) => {
    if (stageOf.has(r.id)) return
    const stage = out.length + 1
    stageOf.set(r.id, stage)
    out.push({ request: r, stage, after })
    for (const next of byCreated.filter((x) => x.after_request_id === r.id)) visit(next, stage)
  }
  for (const r of byCreated) {
    if (!r.after_request_id || !ids.has(r.after_request_id)) visit(r, null)
  }
  // Anything left (a loop that should not exist) still shows.
  for (const r of byCreated) visit(r, null)
  return out
}

/**
 * #2935 — the producer's whole path on one line, so the journey reads flat:
 * what is done, and the one next step. Each step links to where it happens.
 */
const ProducerPath = ({
  designId,
  materials,
  requests,
}: {
  designId: string
  materials: number
  requests: EstimateRequest[]
}) => {
  const estimates = requests.flatMap((r) => r.estimates)
  const jobs = estimates.filter((e) => e.job)
  const steps = [
    { label: "Add materials", done: materials > 0, to: `/designs/${designId}/add-inventory` },
    { label: "Ask makers", done: requests.length > 0, to: `/designs/${designId}/estimate-request` },
    { label: "Accept & pay", done: jobs.length > 0, to: null },
    {
      label: "Make & hand over",
      done: jobs.length > 0 && jobs.every((e) => e.job!.maker_run_status === "completed"),
      to: null,
    },
    {
      label: "Check the work",
      done: jobs.length > 0 && jobs.every((e) => !!e.bill?.quality_checked_at),
      to: null,
    },
  ]
  const next = steps.findIndex((s) => !s.done)
  return (
    <ol className="flex flex-wrap items-center gap-2 px-6 py-3">
      {steps.map((s, i) => {
        const color = s.done ? "green" : i === next ? "blue" : "grey"
        const badge = (
          <Badge size="2xsmall" color={color}>
            {s.done ? "✓" : i + 1} {s.label}
          </Badge>
        )
        return (
          <li key={s.label} className="flex items-center gap-x-2">
            {i === next && s.to ? <Link to={s.to}>{badge}</Link> : badge}
            {i < steps.length - 1 && <span className="text-ui-fg-muted">→</span>}
          </li>
        )
      })}
    </ol>
  )
}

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
const PayEstimateButton = ({ bill }: { bill: EstimateBill }) => {
  const { mutateAsync, isPending } = usePayPurchaseBill(bill.id)
  if (!bill.due_now) return null
  const pay = async () => {
    if (bill.pay_link) return openPayLink(bill.pay_link)
    await mutateAsync(undefined, {
      onSuccess: ({ bill: b }) => openPayLink(b.pay_link, b.pay_link_reason),
      onError: (e) => toast.error(e.message),
    })
  }
  return (
    <Button size="small" isLoading={isPending} onClick={pay}>
      Pay {stepLabel(bill.due_now.kind)} · {money(bill.due_now.amount)}
    </Button>
  )
}

/**
 * #2753 QC — the balance waits until the producer has checked the maker's
 * work: before the maker finishes there is nothing to check yet; after, the
 * quality-check task is the way to release it.
 */
const BalanceAfterCheck = ({ bill, currency }: { bill: EstimateBill; currency?: string | null }) => (
  <div className="flex flex-col items-end gap-y-1">
    <Text size="xsmall" className="text-ui-fg-subtle">
      Balance {money(bill.due_now?.amount ?? 0, currency ?? undefined)} is due after you check the maker's work
    </Text>
    {bill.rework_task_id ? (
      <Text size="xsmall" className="text-ui-fg-muted">
        The maker is reworking the pieces ({bill.reworks_used} of {bill.reworks_allowed}). You'll get a new check when they finish.
      </Text>
    ) : bill.quality_check_task_id ? (
      <>
        <Link to={`/tasks/${bill.quality_check_task_id}`} className="text-ui-fg-interactive txt-compact-small">
          Check the work — mark the task done if it's right
        </Link>
        <ReportProblem bill={bill} />
      </>
    ) : (
      <Text size="xsmall" className="text-ui-fg-muted">
        You'll get a quality-check task when the maker finishes
      </Text>
    )}
  </div>
)

/**
 * #2753 QC — the work is not right: the maker reworks it (up to two times);
 * the third failure returns the job's money. The note is what the maker reads.
 */
const ReportProblem = ({ bill }: { bill: EstimateBill }) => {
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState("")
  const { mutateAsync, isPending } = useEstimateJobCheck(bill.job_id)
  const last = bill.reworks_used >= bill.reworks_allowed
  if (!open) {
    return (
      <Button size="small" variant="transparent" onClick={() => setOpen(true)}>
        Report a problem
      </Button>
    )
  }
  const send = async () => {
    await mutateAsync(
      { result: "failed", notes: notes.trim() },
      {
        onSuccess: () => {
          toast.success(last ? "Your money will be returned by JYT" : "The maker has been asked to rework the pieces")
          setOpen(false)
          setNotes("")
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }
  return (
    <div className="flex w-72 flex-col gap-y-2">
      <Textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="What is wrong? The maker reads this to fix it."
        rows={3}
      />
      <Text size="xsmall" className="text-ui-fg-subtle">
        {last
          ? "The maker has already reworked it twice. Reporting a problem now closes the job and JYT returns your money."
          : `The maker will rework the same pieces (${bill.reworks_used + 1} of ${bill.reworks_allowed}), then you check again.`}
      </Text>
      <div className="flex justify-end gap-x-2">
        <Button size="small" variant="secondary" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button size="small" variant={last ? "danger" : "primary"} isLoading={isPending} disabled={!notes.trim()} onClick={send}>
          {last ? "Close job, return my money" : "Ask for rework"}
        </Button>
      </div>
    </div>
  )
}

const STATE: Record<EstimateState, { label: string; color: "grey" | "green" | "red" | "orange" }> = {
  awaiting: { label: "Waiting", color: "grey" },
  firm: { label: "Firm", color: "green" },
  declined: { label: "Can't make", color: "red" },
  expired: { label: "Expired", color: "orange" },
  accepted: { label: "Accepted", color: "green" },
  turned_down: { label: "Maker turned the job down", color: "red" },
}

const JOB_STATUS: Record<string, string> = {
  approved: "Paid · starts when the earlier stage's pieces arrive",
  in_progress: "Maker is working on it",
  completed: "Maker finished",
  cancelled: "Cancelled",
  awaiting_reassignment: "Maker declined",
}

const money = (v: number | null | undefined, ccy = "inr") =>
  v == null ? "—" : `${ccy.toUpperCase()} ${Number(v).toLocaleString()}`

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "—"

/** "changed from ₹1,000 on their card" when the maker edited the pre-filled price. */
const cardNote = (e: MakerEstimate) => {
  const card = e.from_rate_card
  if (!card || e.unit_price == null || e.state === "awaiting") return null
  if (Number(card.unit_price) === Number(e.unit_price)) return "as on their card"
  return `card said ${money(card.unit_price, card.currency_code)}/${card.unit}`
}

export const DesignEstimatesSection = ({ design }: { design: PartnerDesign }) => {
  const { estimate_requests, isPending } = useDesignEstimateRequests(design.id, !!design.is_owner)
  const { mutateAsync: accept, isPending: accepting } = useAcceptEstimate(design.id)
  const { mutateAsync: withdraw, isPending: withdrawing } = useWithdrawEstimate(design.id)
  const { inventory_items: materials } = usePartnerDesignInventory(design.id, { enabled: !!design.is_owner })
  const prompt = usePrompt()
  if (!design.is_owner) return null

  const onAccept = async (requestId: string, e: MakerEstimate) => {
    const ok = await prompt({
      title: `Accept ${e.maker.name ?? "this maker"}'s estimate?`,
      description:
        `${money(e.total, e.currency_code)} for ${e.quantity ?? ""} ${e.unit ?? "piece"}${e.quantity === 1 ? "" : "s"}` +
        `${e.lead_time_days ? `, about ${e.lead_time_days} days` : ""}. ` +
        `You pay a 50% deposit (${money(Math.max(1, Math.round(Math.round(Number(e.total)) / 2)), e.currency_code)}) now through JYT and the balance later. ` +
        "The maker gets the job once your deposit is confirmed, and must accept it before work starts. " +
        "The other estimates on this request will no longer be open.",
      confirmText: "Accept and pay deposit",
      cancelText: "Cancel",
    })
    if (!ok) return
    try {
      const { bill } = await accept({ request_id: requestId, response_id: e.response_id, payment_mode: "deposit" })
      toast.success("Estimate accepted — pay the deposit to send the job to the maker")
      openPayLink(bill.pay_link, bill.pay_link_reason)
    } catch (err: any) {
      toast.error(err?.message ?? "Could not accept the estimate")
    }
  }

  const onWithdraw = async (requestId: string, e: MakerEstimate) => {
    const ok = await prompt({
      title: "Withdraw this acceptance?",
      description: `${e.maker.name ?? "The maker"} has not been sent the job yet. Your request opens again so you can accept another estimate.`,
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

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Production plan</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Each stage is a maker's job, priced by their estimate (holds 14 days). A later stage starts when the
            earlier stage's pieces reach that maker.
          </Text>
        </div>
        <Button size="small" variant="secondary" asChild>
          <Link to="estimate-request">{estimate_requests.length ? "Add a stage" : "Ask makers"}</Link>
        </Button>
      </div>

      <ProducerPath designId={design.id} materials={materials.length} requests={estimate_requests} />

      {isPending && <Text size="small" className="text-ui-fg-subtle px-6 py-4">Loading…</Text>}
      {!isPending && estimate_requests.length === 0 && (
        <Text size="small" className="text-ui-fg-subtle px-6 py-4">
          No stages yet. Ask makers to price the first step (for example stitching), then add the next (for example
          embroidery).
        </Text>
      )}

      {orderStages(estimate_requests).map(({ request: r, stage, after }) => {
        const f = r.facets
        const ask = [
          `${f.quantity} × ${f.technique.replace(/_/g, " ")}`,
          f.size,
          f.material,
          f.complexity,
          f.finishes?.length ? f.finishes.join(", ") : null,
        ].filter(Boolean).join(" · ")
        const firm = r.estimates.filter((e) => e.state === "firm" && e.total != null)
        const taken = r.estimates.some((e) => e.state === "accepted")
        const cheapest = firm.length ? Math.min(...firm.map((e) => Number(e.total))) : null
        return (
          <div key={r.id} className="flex flex-col gap-y-3 px-6 py-4">
            <div className="flex items-start justify-between gap-x-3">
              <div>
                <div className="flex items-center gap-x-2">
                  <Badge size="2xsmall" color="blue">Stage {stage}</Badge>
                  {after != null && <Text size="xsmall" className="text-ui-fg-subtle">after stage {after}</Text>}
                </div>
                <Text size="small" weight="plus">{ask}</Text>
                <Text size="xsmall" className="text-ui-fg-subtle">
                  Asked {day(r.created_at)}{f.style_text ? ` · “${f.style_text}”` : ""}
                </Text>
              </div>
              <Button size="small" variant="transparent" asChild>
                <Link to={`estimate-request?after=${r.id}`}>Add next stage</Link>
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="text-ui-fg-subtle txt-compact-xsmall">
                    <th className="py-1 pr-3 font-normal">Maker</th>
                    <th className="py-1 pr-3 font-normal">Status</th>
                    <th className="py-1 pr-3 font-normal">Total</th>
                    <th className="py-1 pr-3 font-normal">Per piece</th>
                    <th className="py-1 pr-3 font-normal">Setup</th>
                    <th className="py-1 pr-3 font-normal">Days</th>
                    <th className="py-1 pr-3 font-normal">Firm until</th>
                    <th className="py-1 font-normal" />
                  </tr>
                </thead>
                <tbody className="txt-compact-small">
                  {r.estimates.map((e) => {
                    const s = STATE[e.state]
                    const best = cheapest != null && e.state === "firm" && Number(e.total) === cheapest && firm.length > 1
                    return (
                      <tr key={e.response_id} className="border-ui-border-base border-t align-top">
                        <td className="py-2 pr-3">
                          <div>{e.maker.name ?? e.maker.id}</div>
                          {e.notes && <div className="text-ui-fg-subtle txt-compact-xsmall">{e.notes}</div>}
                        </td>
                        <td className="py-2 pr-3"><Badge size="2xsmall" color={s.color}>{s.label}</Badge></td>
                        <td className="py-2 pr-3">
                          {money(e.total, e.currency_code)}
                          {best && <Badge size="2xsmall" color="blue" className="ml-1">Lowest</Badge>}
                          {e.quantity != null && e.quantity !== f.quantity && (
                            <div className="text-ui-fg-subtle txt-compact-xsmall">for {e.quantity} pieces</div>
                          )}
                        </td>
                        <td className="py-2 pr-3">
                          {money(e.unit_price, e.currency_code)}
                          {cardNote(e) && <div className="text-ui-fg-subtle txt-compact-xsmall">{cardNote(e)}</div>}
                        </td>
                        <td className="py-2 pr-3">{e.setup_fee ? money(e.setup_fee, e.currency_code) : "—"}</td>
                        <td className="py-2 pr-3">{e.lead_time_days ?? "—"}</td>
                        <td className="py-2 pr-3">{e.state === "firm" || e.state === "expired" ? day(e.firm_until) : "—"}</td>
                        <td className="py-2 text-right">
                          {e.state === "firm" && !taken && e.total != null && (
                            <Button size="small" variant="secondary" isLoading={accepting} onClick={() => onAccept(r.id, e)}>
                              Accept
                            </Button>
                          )}
                          {e.state === "accepted" && !e.job && e.bill?.job_status === "awaiting_payment" && (
                            <div className="flex flex-col items-end gap-y-1">
                              <Text size="xsmall" className="text-ui-fg-subtle">
                                Waiting for your payment — the maker gets the job once it is confirmed
                              </Text>
                              <PayEstimateButton bill={e.bill} />
                              <Button size="small" variant="transparent" isLoading={withdrawing} onClick={() => onWithdraw(r.id, e)}>
                                Withdraw
                              </Button>
                            </div>
                          )}
                          {e.state === "accepted" && e.job && (
                            <div className="flex flex-col items-end gap-y-1">
                              <Text size="xsmall" className="text-ui-fg-subtle">
                                {e.job.maker_run_status === "sent_to_partner" ? "Waiting for the maker to accept" : JOB_STATUS[e.job.maker_run_status] ?? e.job.maker_run_status}
                              </Text>
                              {e.job.producer_run_id && (
                                <Link to={`/production-runs/${e.job.producer_run_id}`} className="text-ui-fg-interactive txt-compact-small">
                                  View job
                                </Link>
                              )}
                              {e.bill?.due_now && (
                                <>
                                  <Text size="xsmall" className="text-ui-fg-subtle">
                                    Paid {money(e.bill.paid, e.currency_code)} of {money(e.bill.total, e.currency_code)}
                                    {(e.bill.waived ?? 0) > 0 ? ` · JYT waived ${money(e.bill.waived ?? 0, e.currency_code)}` : ""}
                                  </Text>
                                  {e.bill.balance_on_hold ? (
                                    <BalanceAfterCheck bill={e.bill} currency={e.currency_code} />
                                  ) : (
                                    <PayEstimateButton bill={e.bill} />
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {r.estimates
              .filter((e) => e.state === "accepted" && e.job)
              .map((e) => (
                <RunStagePanel
                  key={e.response_id}
                  runId={e.job!.maker_run_id}
                  designId={design.id}
                  materials={materials}
                />
              ))}
          </div>
        )
      })}
    </Container>
  )
}
