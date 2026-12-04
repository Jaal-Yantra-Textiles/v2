import { Badge, Button, Container, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import { Link } from "react-router-dom"

import { PartnerDesign } from "../../../../hooks/api/partner-designs"
import {
  EstimateState,
  MakerEstimate,
  useAcceptEstimate,
  useDesignEstimateRequests,
} from "../../../../hooks/api/partner-estimate-requests"

/**
 * #2753 S2c — the producer's estimate requests for this design, each maker's
 * answer side by side. Owner only. S2d: accepting a firm estimate makes the
 * maker's run at that price, which the maker then accepts.
 */

const STATE: Record<EstimateState, { label: string; color: "grey" | "green" | "red" | "orange" }> = {
  awaiting: { label: "Waiting", color: "grey" },
  firm: { label: "Firm", color: "green" },
  declined: { label: "Can't make", color: "red" },
  expired: { label: "Expired", color: "orange" },
  accepted: { label: "Accepted", color: "green" },
  turned_down: { label: "Maker turned the job down", color: "red" },
}

const JOB_STATUS: Record<string, string> = {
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
  const prompt = usePrompt()
  if (!design.is_owner) return null

  const onAccept = async (requestId: string, e: MakerEstimate) => {
    const ok = await prompt({
      title: `Accept ${e.maker.name ?? "this maker"}'s estimate?`,
      description:
        `${money(e.total, e.currency_code)} for ${e.quantity ?? ""} ${e.unit ?? "pieces"}` +
        `${e.lead_time_days ? `, about ${e.lead_time_days} days` : ""}. ` +
        "The maker gets the job at this price and must accept it before work starts. " +
        "The other estimates on this request will no longer be open.",
      confirmText: "Accept estimate",
      cancelText: "Cancel",
    })
    if (!ok) return
    try {
      await accept({ request_id: requestId, response_id: e.response_id })
      toast.success("Estimate accepted — the maker has been asked to start")
    } catch (err: any) {
      toast.error(err?.message ?? "Could not accept the estimate")
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Maker estimates</Heading>
          <Text size="small" className="text-ui-fg-subtle">Ask makers to price this design; prices hold 14 days.</Text>
        </div>
        <Button size="small" variant="secondary" asChild>
          <Link to="estimate-request">Ask makers</Link>
        </Button>
      </div>

      {isPending && <Text size="small" className="text-ui-fg-subtle px-6 py-4">Loading…</Text>}
      {!isPending && estimate_requests.length === 0 && (
        <Text size="small" className="text-ui-fg-subtle px-6 py-4">No estimates asked for yet.</Text>
      )}

      {estimate_requests.map((r) => {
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
            <div>
              <Text size="small" weight="plus">{ask}</Text>
              <Text size="xsmall" className="text-ui-fg-subtle">
                Asked {day(r.created_at)}{f.style_text ? ` · “${f.style_text}”` : ""}
              </Text>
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
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      })}
    </Container>
  )
}
