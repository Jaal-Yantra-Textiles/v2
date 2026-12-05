import { useMemo, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Badge, Button, Container, Heading, IconButton, Table, Text, Tooltip } from "@medusajs/ui"
import { XMarkMini } from "@medusajs/icons"

import {
  usePartnerPaymentSummary,
  type PaymentState,
  type SummaryOrderRow,
} from "../../../hooks/api/payment-submissions"

const inr = (n: number | null | undefined) =>
  n == null ? "—" : `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"
const short = (id: string) => (id.length > 12 ? `…${id.slice(-8)}` : id)

const STATE: Record<PaymentState, { label: string; color: "green" | "orange" | "red" | "grey" | "blue" }> = {
  paid: { label: "Paid", color: "green" },
  part_paid: { label: "Part paid", color: "orange" },
  unpaid: { label: "Billed, unpaid", color: "red" },
  unbilled: { label: "Not billed yet", color: "blue" },
  awaiting_receipt: { label: "Awaiting receipt", color: "grey" },
  nothing_owed: { label: "Nothing owed", color: "grey" },
}

const FILTERS: Array<{ value: "all" | "open" | PaymentState; label: string }> = [
  { value: "all", label: "All" },
  { value: "open", label: "Still owed" },
  { value: "unbilled", label: "Not billed yet" },
  { value: "unpaid", label: "Billed, unpaid" },
  { value: "part_paid", label: "Part paid" },
  { value: "paid", label: "Paid" },
  { value: "awaiting_receipt", label: "Awaiting receipt" },
]

const Stat = ({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) => (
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
    <Text weight={strong ? "plus" : "regular"} size={strong ? "large" : "base"}>
      {value}
    </Text>
  </div>
)

const Chip = ({ active, onClick, children }: { active: boolean; onClick: () => void; children: any }) => (
  <button
    type="button"
    onClick={onClick}
    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
      active
        ? "border-ui-border-strong bg-ui-bg-subtle text-ui-fg-base"
        : "border-transparent bg-ui-bg-base text-ui-fg-subtle hover:text-ui-fg-base"
    }`}
  >
    {children}
  </button>
)

const matches = (row: { state: PaymentState; owed_now: number }, f: string) =>
  f === "all" ? true : f === "open" ? row.owed_now > 0 : row.state === f

/**
 * One partner, everything about their money (#2775): what is owed now, each
 * goods order and work line with its paid/unpaid state, and every payment with
 * the bills it paid. Numbers come from GET /admin/payments/partners/:id/summary,
 * whose bills half equals the ledger's `outstanding` to the rupee.
 */
export const PartnerPaymentPanel = ({
  partnerId,
  onClose,
}: {
  partnerId: string
  /** Inline use shows a close button; inside the route modal the modal closes. */
  onClose?: () => void
}) => {
  const navigate = useNavigate()
  const { data, isPending, isError, error } = usePartnerPaymentSummary(partnerId)
  const [filter, setFilter] = useState<string>("open")

  const orders = useMemo(
    () => (data?.inventory_orders ?? []).filter((r) => matches(r, filter)),
    [data, filter]
  )
  const work = useMemo(() => (data?.work ?? []).filter((r) => matches(r, filter)), [data, filter])
  const payoutsWithUnbilled = (data?.totals.unbilled ?? 0) > 0

  return (
    <Container className="divide-y p-0" data-testid="partner-payment-panel">
      <div className="flex items-start justify-between px-6 py-4">
        <div>
          <Heading level="h2">{data?.partner.name || "Partner"}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Every order, bill and payment for this partner. Oldest order is paid first.
          </Text>
        </div>
        <div className="flex items-center gap-2">
          {payoutsWithUnbilled && (
            <Button
              size="small"
              variant="secondary"
              onClick={() =>
                navigate(`/payment-submissions/create?partner_id=${encodeURIComponent(partnerId)}`)
              }
            >
              Create payout
            </Button>
          )}
          <Button
            size="small"
            variant="transparent"
            onClick={() => navigate(`/production-runs/partner/${encodeURIComponent(partnerId)}`)}
          >
            Designs &amp; runs
          </Button>
          <Button size="small" variant="transparent" onClick={() => navigate(`/partners/${partnerId}`)}>
            Open ledger
          </Button>
          {onClose && (
            <IconButton size="small" variant="transparent" onClick={onClose} aria-label="Close">
              <XMarkMini />
            </IconButton>
          )}
        </div>
      </div>

      {isPending ? (
        <div className="px-6 py-8">
          <Text size="small" className="text-ui-fg-subtle">Reading orders, bills and payments…</Text>
        </div>
      ) : isError || !data ? (
        <div className="px-6 py-8">
          <Text size="small" className="text-ui-fg-error">
            Could not load: {(error as any)?.message || "unknown error"}
          </Text>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 divide-x md:grid-cols-5" data-testid="partner-payment-totals">
            <Stat label="Owed now" value={inr(data.totals.owed_now)} strong
              hint="Left on bills + received goods and finished runs no bill covers yet. Same figure as the Who to pay list." />
            <Stat label="Left on bills" value={inr(data.totals.left_on_bills)}
              hint="Billed (on a payout) and not yet paid. Same as the ledger's outstanding." />
            <Stat label="Not billed yet"
              value={
                data.totals.unbilled_up_to > data.totals.unbilled + 0.005
                  ? `${inr(data.totals.unbilled)} (up to ${inr(data.totals.unbilled_up_to)} incl. tax)`
                  : inr(data.totals.unbilled)
              }
              hint="Goods received and runs finished with no payout. The payout screen offers the goods value; a fully received order may be billed up to its total with tax/charges." />
            <Stat label="Awaiting receipt" value={inr(data.totals.awaiting_receipt)}
              hint="Ordered but not counted in yet. Not owed." />
            <Stat label="Paid, not on a bill" value={inr(data.totals.unallocated)}
              hint="Money already paid that no bill has taken. Link it to a payout." />
          </div>

          {(data.flags.check_first_count > 0 ||
            data.flags.needs_price_count > 0 ||
            data.flags.goods_possibly_prepaid_count > 0) && (
            <div className="flex flex-wrap items-center gap-2 px-6 py-3">
              <Text size="xsmall" className="text-ui-fg-subtle">Not counted above:</Text>
              {data.flags.check_first_count > 0 && (
                <Badge size="2xsmall" color="orange">
                  {data.flags.check_first_count} run{data.flags.check_first_count === 1 ? "" : "s"} to check ({inr(data.flags.check_first_amount)})
                </Badge>
              )}
              {data.flags.needs_price_count > 0 && (
                <Badge size="2xsmall" color="grey">{data.flags.needs_price_count} need a price</Badge>
              )}
              {data.flags.goods_possibly_prepaid_count > 0 && (
                <Badge size="2xsmall" color="orange">{data.flags.goods_possibly_prepaid_count} maybe prepaid</Badge>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 px-6 py-3">
            {FILTERS.map((f) => (
              <Chip key={f.value} active={filter === f.value} onClick={() => setFilter(f.value)}>
                {f.label}
              </Chip>
            ))}
          </div>

          <div className="px-6 py-3">
            <Text weight="plus" size="small">Goods orders</Text>
          </div>
          {orders.length === 0 ? (
            <div className="px-6 pb-4">
              <Text size="small" className="text-ui-fg-muted">No goods orders match this filter.</Text>
            </div>
          ) : (
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Order</Table.HeaderCell>
                  <Table.HeaderCell>Date</Table.HeaderCell>
                  <Table.HeaderCell className="text-right">Value</Table.HeaderCell>
                  <Table.HeaderCell className="text-right">Billed</Table.HeaderCell>
                  <Table.HeaderCell className="text-right">Paid</Table.HeaderCell>
                  <Table.HeaderCell className="text-right">Owed now</Table.HeaderCell>
                  <Table.HeaderCell>State</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {orders.map((r: SummaryOrderRow) => (
                  <Table.Row key={r.inventory_order_id} data-testid="summary-order-row" data-state={r.state}>
                    <Table.Cell>
                      <Link to={`/orders/inventory/${r.inventory_order_id}`} className="text-ui-fg-interactive hover:underline">
                        {short(r.inventory_order_id)}
                      </Link>
                    </Table.Cell>
                    <Table.Cell>{day(r.order_date)}</Table.Cell>
                    <Table.Cell className="text-right">{inr(r.value)}</Table.Cell>
                    <Table.Cell className="text-right">{r.billed ? inr(r.billed) : "—"}</Table.Cell>
                    <Table.Cell className="text-right">
                      {r.paid + r.credited ? inr(r.paid + r.credited) : "—"}
                    </Table.Cell>
                    <Table.Cell className="text-right font-medium">
                      {r.owed_now ? (
                        <div className="flex flex-col items-end">
                          <span>{inr(r.owed_now)}</span>
                          {r.billable_up_to > r.unbilled + 0.005 && (
                            <span className="text-ui-fg-muted text-xs">up to {inr(r.left_on_bills + r.billable_up_to)} incl. tax</span>
                          )}
                        </div>
                      ) : r.awaiting_receipt ? (
                        <span className="text-ui-fg-muted">{inr(r.awaiting_receipt)} later</span>
                      ) : "—"}
                    </Table.Cell>
                    <Table.Cell>
                      <div className="flex flex-wrap gap-1">
                        <Badge size="2xsmall" color={STATE[r.state].color}>{STATE[r.state].label}</Badge>
                        {r.recorded_against_order > 0 && (
                          <Tooltip content="Money recorded against this order with no payout. Shown, not subtracted. Link it to a payout if it pays one.">
                            <Badge size="2xsmall" color="orange">{inr(r.recorded_against_order)} recorded</Badge>
                          </Tooltip>
                        )}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          )}

          {(data.work.length > 0 || filter === "all") && (
            <>
              <div className="px-6 py-3">
                <Text weight="plus" size="small">Work (designs, tasks, runs)</Text>
              </div>
              {work.length === 0 ? (
                <div className="px-6 pb-4">
                  <Text size="small" className="text-ui-fg-muted">No work lines match this filter.</Text>
                </div>
              ) : (
                <Table>
                  <Table.Header>
                    <Table.Row>
                      <Table.HeaderCell>Line</Table.HeaderCell>
                      <Table.HeaderCell>Payout</Table.HeaderCell>
                      <Table.HeaderCell className="text-right">Billed</Table.HeaderCell>
                      <Table.HeaderCell className="text-right">Paid</Table.HeaderCell>
                      <Table.HeaderCell className="text-right">Owed now</Table.HeaderCell>
                      <Table.HeaderCell>State</Table.HeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {work.map((r) => (
                      <Table.Row key={r.line_id}>
                        <Table.Cell>{r.label}</Table.Cell>
                        <Table.Cell>
                          {r.payout_id ? (
                            <Link to={`/payment-submissions/${r.payout_id}`} className="text-ui-fg-interactive hover:underline">
                              {short(r.payout_id)}
                            </Link>
                          ) : (
                            <span className="text-ui-fg-muted">not billed</span>
                          )}
                        </Table.Cell>
                        <Table.Cell className="text-right">{r.billed ? inr(r.billed) : "—"}</Table.Cell>
                        <Table.Cell className="text-right">{r.paid + r.credited ? inr(r.paid + r.credited) : "—"}</Table.Cell>
                        <Table.Cell className="text-right font-medium">{r.owed_now ? inr(r.owed_now) : "—"}</Table.Cell>
                        <Table.Cell>
                          <Badge size="2xsmall" color={STATE[r.state].color}>{STATE[r.state].label}</Badge>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              )}
            </>
          )}

          <div className="px-6 py-3">
            <Text weight="plus" size="small">Payments made ({data.payments.length})</Text>
          </div>
          {data.payments.length === 0 ? (
            <div className="px-6 pb-4">
              <Text size="small" className="text-ui-fg-muted">No payments recorded for this partner.</Text>
            </div>
          ) : (
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Date</Table.HeaderCell>
                  <Table.HeaderCell className="text-right">Amount</Table.HeaderCell>
                  <Table.HeaderCell>How</Table.HeaderCell>
                  <Table.HeaderCell>Reference</Table.HeaderCell>
                  <Table.HeaderCell>Paid bills</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {data.payments.map((p) => (
                  <Table.Row key={p.payment_id} data-testid="summary-payment-row">
                    <Table.Cell>{day(p.payment_date)}</Table.Cell>
                    <Table.Cell className="text-right">{inr(p.amount)}</Table.Cell>
                    <Table.Cell>
                      <div className="flex flex-wrap items-center gap-1">
                        <span>{(p.payment_type || "—").replace("_", " ")}</span>
                        {p.status && p.status !== "Completed" && (
                          <Badge size="2xsmall" color={p.status === "Cancelled" || p.status === "Failed" ? "red" : "grey"}>
                            {p.status}
                          </Badge>
                        )}
                      </div>
                    </Table.Cell>
                    <Table.Cell>{p.reference || "—"}</Table.Cell>
                    <Table.Cell>
                      <div className="flex flex-col gap-0.5">
                        {p.applied.map((a) => (
                          <span key={a.payment_submission_id} className="text-xs">
                            {inr(a.amount)} →{" "}
                            <Link to={`/payment-submissions/${a.payment_submission_id}`} className="text-ui-fg-interactive hover:underline">
                              payout {short(a.payment_submission_id)}
                            </Link>
                          </span>
                        ))}
                        {p.unallocated > 0 && (
                          <span className="text-xs text-ui-fg-error">{inr(p.unallocated)} on no bill</span>
                        )}
                        {!p.applied.length && !p.unallocated && p.settles_payout_id && (
                          <span className="text-xs">
                            settled{" "}
                            <Link to={`/payment-submissions/${p.settles_payout_id}`} className="text-ui-fg-interactive hover:underline">
                              payout {short(p.settles_payout_id)}
                            </Link>
                          </span>
                        )}
                        {!p.applied.length && !p.unallocated && !p.settles_payout_id && (
                          <span className="text-xs text-ui-fg-muted">
                            {p.inventory_order_id ? `recorded on order ${short(p.inventory_order_id)}` : "not on a bill"}
                          </span>
                        )}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          )}
        </>
      )}
    </Container>
  )
}
