import { useMemo } from "react"
import { Badge, Button, Container, Heading, Input, Table, Text, Tooltip } from "@medusajs/ui"
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom"

import {
  usePartnersOwed,
  type PartnerOwedRow,
} from "../../../hooks/api/payment-submissions"
import { usePartners } from "../../../hooks/api/partners-admin"
/** URL params owned by this tab (the Submissions tab owns `partner_id`). */
const SEARCH_PARAM = "who_q"
const KIND_PARAM = "who_kind"

const KINDS = [
  { value: "all", label: "All owed" },
  { value: "unbilled", label: "Not billed yet" },
  { value: "billed", label: "Billed, not paid" },
  { value: "check", label: "Needs a check" },
] as const

const matchesKind = (row: PartnerOwedRow, kind: string) => {
  if (kind === "unbilled")
    return row.unbilled_work + row.unbilled_goods + (row.unbilled_dropship ?? 0) + (row.unbilled_store_sales ?? 0) > 0
  if (kind === "billed") return row.billed_unpaid > 0
  if (kind === "check")
    return (
      row.check_first_count > 0 ||
      row.needs_price_count > 0 ||
      row.goods_possibly_prepaid_count > 0 ||
      row.recorded_against_open > 0 ||
      row.mixed_currency
    )
  return true
}

const inr = (n: number) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

/** "12 days" / "3 months" since the oldest unpaid thing. */
const waited = (iso: string | null): string => {
  if (!iso) return "—"
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (days < 1) return "today"
  if (days < 60) return `${days} day${days === 1 ? "" : "s"}`
  return `${Math.floor(days / 30)} months`
}

/** A money cell with the count of things behind it underneath. */
const Amount = ({ value, note }: { value: number; note?: string }) =>
  value > 0 ? (
    <div className="flex flex-col">
      <span>{inr(value)}</span>
      {note && <span className="text-ui-fg-muted text-xs">{note}</span>}
    </div>
  ) : (
    <span className="text-ui-fg-muted">—</span>
  )

/** Things a human must look at before paying. Never inside the total. */
const Flags = ({ row }: { row: PartnerOwedRow }) => (
  <div className="flex flex-wrap gap-1">
    {row.check_first_count > 0 && (
      <Tooltip content="An older payout for these designs never said which runs it paid for. These may already be paid. Or cash was taken at a seller's pickup point and nobody has said who holds it. Check before billing them.">
        <Badge size="2xsmall" color="orange">
          {row.check_first_count} to check ({inr(row.check_first_amount)})
        </Badge>
      </Tooltip>
    )}
    {row.needs_price_count > 0 && (
      <Tooltip content="Finished work with no agreed price. Type the price on the payout.">
        <Badge size="2xsmall" color="grey">
          {row.needs_price_count} need a price
        </Badge>
      </Tooltip>
    )}
    {row.goods_possibly_prepaid_count > 0 && (
      <Tooltip content={`Money already recorded against this order covers what is offered (${inr(row.goods_possibly_prepaid_amount ?? 0)}). Not counted as owed: match the payment to a bill to clear it.`}>
        <Badge size="2xsmall" color="orange">
          {row.goods_possibly_prepaid_count} maybe prepaid
        </Badge>
      </Tooltip>
    )}
    {row.recorded_against_open > 0 && (
      <Tooltip content="Payments already recorded against what an unpaid payout bills. Link them to the payout if they settle it.">
        <Badge size="2xsmall" color="orange">
          {inr(row.recorded_against_open)} already recorded
        </Badge>
      </Tooltip>
    )}
    {row.mixed_currency && (
      <Badge size="2xsmall" color="red">
        not all INR
      </Badge>
    )}
  </div>
)

/**
 * "Who to pay" (#2480): every partner we owe, most owed first.
 *
 * The numbers are the payout screens' own (see the route), so "Create payout"
 * opens on a screen that offers exactly the "Not billed yet" figure here.
 */
export const WhoToPayTab = () => {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { partners_owed, total_owed, settled_count, failed, isPending, isError, error } =
    usePartnersOwed()

  const { search: locationSearch } = useLocation()
  /** One partner's orders, bills and payments open as a route modal (@partner);
   *  the query string rides along so closing it lands back on this view. */
  const openPartner = (id: string) =>
    navigate(`/payment-submissions/partner/${encodeURIComponent(id)}${locationSearch}`)
  const search = searchParams.get(SEARCH_PARAM) || ""
  const kind = searchParams.get(KIND_PARAM) || "all"

  /** Read-modify-write: never drop params owned by other tabs (`tab`, list filters). */
  const writeParam = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams)
    if (value) params.set(key, value)
    else params.delete(key)
    setSearchParams(params, { replace: true })
  }

  /**
   * Any partner by name, not just the owed ones — "show me X's payments" must
   * work for a partner we owe nothing too. Server-side search: there are far
   * more partners than the list route's 200-row page (a fixed list came back
   * empty when it asked for more).
   */
  const term = search.trim()
  const { partners: matchedPartners } = usePartners(
    { q: term, limit: 8, fields: ["id", "name"] } as any,
    { enabled: term.length >= 2 }
  ) as any

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return partners_owed.filter(
      (r) =>
        matchesKind(r, kind) &&
        (!q || (r.partner_name || r.partner_id).toLowerCase().includes(q))
    )
  }, [partners_owed, search, kind])
  const shownTotal = rows.reduce((t, r) => t + (r.total_owed || 0), 0)

  return (
    <div className="flex flex-col gap-y-4 px-6 pb-6">
      <Container className="flex flex-wrap items-center gap-3 px-6 py-3">
        <div className="w-72">
          <Input
            size="small"
            type="search"
            placeholder="Search any partner by name"
            value={search}
            onChange={(e) => writeParam(SEARCH_PARAM, e.target.value || null)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {KINDS.map((k) => (
            <button
              key={k.value}
              type="button"
              onClick={() => writeParam(KIND_PARAM, k.value === "all" ? null : k.value)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                kind === k.value
                  ? "border-ui-border-strong bg-ui-bg-subtle text-ui-fg-base"
                  : "border-transparent bg-ui-bg-base text-ui-fg-subtle hover:text-ui-fg-base"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
        {term.length >= 2 && (
          <div className="flex w-full flex-wrap items-center gap-2" data-testid="who-to-pay-partner-matches">
            <Text size="xsmall" className="text-ui-fg-subtle">
              Open orders &amp; payments for:
            </Text>
            {((matchedPartners || []) as any[]).length === 0 ? (
              <Text size="xsmall" className="text-ui-fg-muted">no partner matches</Text>
            ) : (
              ((matchedPartners || []) as any[]).map((p) => (
                <Button
                  key={p.id}
                  size="small"
                  variant="secondary"
                  onClick={() => openPartner(p.id)}
                >
                  {p.name || p.id}
                </Button>
              ))
            )}
          </div>
        )}
      </Container>

      <Container className="divide-y p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <div>
            <Heading level="h2">Who to pay</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Partners we owe, most first. Runs to check and work with no price are
              shown but not counted.
            </Text>
          </div>
          {!isPending && !isError && (
            <div className="text-right">
              <Text size="small" className="text-ui-fg-subtle">
                {rows.length === partners_owed.length ? "Owed in total" : `Owed to these ${rows.length}`}
              </Text>
              <Text weight="plus">
                {inr(rows.length === partners_owed.length ? total_owed : shownTotal)}
              </Text>
            </div>
          )}
        </div>

        {isPending ? (
          <div className="px-6 py-8">
            <Text size="small" className="text-ui-fg-subtle">
              Reading every partner's runs, goods and payouts…
            </Text>
          </div>
        ) : isError ? (
          <div className="px-6 py-8">
            <Text size="small" className="text-ui-fg-error">
              Could not load: {(error as any)?.message || "unknown error"}
            </Text>
          </div>
        ) : (
          <>
            {failed.length > 0 && (
              <div className="bg-ui-bg-subtle px-6 py-3">
                <Text size="small" className="text-ui-fg-error">
                  Could not read {failed.length} partner
                  {failed.length === 1 ? "" : "s"}, so they are missing from this
                  list (not owed nothing):{" "}
                  {failed.map((f) => f.partner_name || f.partner_id).join(", ")}
                </Text>
              </div>
            )}

            {rows.length === 0 ? (
              <div className="px-6 py-8">
                <Text size="small" className="text-ui-fg-subtle">
                  {partners_owed.length === 0
                    ? "Nobody is owed anything right now."
                    : "No partner owed matches this search or filter."}
                </Text>
              </div>
            ) : (
              <Table>
                <Table.Header>
                  <Table.Row>
                    <Table.HeaderCell>Partner</Table.HeaderCell>
                    <Table.HeaderCell className="text-right">Owed</Table.HeaderCell>
                    <Table.HeaderCell>Not billed yet</Table.HeaderCell>
                    <Table.HeaderCell>Billed, not paid</Table.HeaderCell>
                    <Table.HeaderCell>Waiting</Table.HeaderCell>
                    <Table.HeaderCell>Check</Table.HeaderCell>
                    <Table.HeaderCell />
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {rows.map((row) => {
                    const unbilled = row.unbilled_work + row.unbilled_goods + (row.unbilled_dropship ?? 0) + (row.unbilled_store_sales ?? 0)
                    const parts = [
                      row.unbilled_work_count
                        ? `${row.unbilled_work_count} run${row.unbilled_work_count === 1 ? "" : "s"}`
                        : null,
                      row.unbilled_goods_count
                        ? `${row.unbilled_goods_count} goods order${row.unbilled_goods_count === 1 ? "" : "s"}`
                        : null,
                      // #2732 — drop-ship orders shipped and not yet paid.
                      row.unbilled_dropship_count
                        ? `${row.unbilled_dropship_count} drop-ship order${row.unbilled_dropship_count === 1 ? "" : "s"}`
                        : null,
                      // Sellers' shares of their own store sales, past the return window.
                      row.unbilled_store_sales_count
                        ? `${row.unbilled_store_sales_count} store sale${row.unbilled_store_sales_count === 1 ? "" : "s"}`
                        : null,
                    ].filter(Boolean)
                    return (
                      <Table.Row
                        key={row.partner_id}
                        data-testid="who-to-pay-row"
                        data-partner-id={row.partner_id}
                      >
                        <Table.Cell>
                          <Link
                            to={`/partners/${row.partner_id}`}
                            className="text-ui-fg-interactive hover:underline"
                          >
                            {row.partner_name || row.partner_id}
                          </Link>
                        </Table.Cell>
                        <Table.Cell
                          className="text-right font-medium"
                          data-testid="who-to-pay-total"
                        >
                          {row.total_owed > 0 ? inr(row.total_owed) : "—"}
                        </Table.Cell>
                        <Table.Cell>
                          <Amount value={unbilled} note={parts.join(", ")} />
                        </Table.Cell>
                        <Table.Cell>
                          <Amount
                            value={row.billed_unpaid}
                            note={
                              row.unpaid_payout_count
                                ? `${row.unpaid_payout_count} payout${row.unpaid_payout_count === 1 ? "" : "s"}`
                                : undefined
                            }
                          />
                        </Table.Cell>
                        <Table.Cell>{waited(row.oldest_unpaid_at)}</Table.Cell>
                        <Table.Cell>
                          <Flags row={row} />
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                          <Button
                            size="small"
                            variant="transparent"
                            data-testid="who-to-pay-details"
                            onClick={() => openPartner(row.partner_id)}
                          >
                            Details
                          </Button>
                          {unbilled > 0 || row.needs_price_count > 0 || row.check_first_count > 0 ? (
                            <Button
                              size="small"
                              variant="secondary"
                              onClick={() =>
                                navigate(
                                  `/payment-submissions/create?partner_id=${encodeURIComponent(row.partner_id)}`
                                )
                              }
                            >
                              Create payout
                            </Button>
                          ) : (
                            <Button
                              size="small"
                              variant="transparent"
                              onClick={() => navigate(`/partners/${row.partner_id}`)}
                            >
                              Open ledger
                            </Button>
                          )}
                          </div>
                        </Table.Cell>
                      </Table.Row>
                    )
                  })}
                </Table.Body>
              </Table>
            )}

            {settled_count > 0 && (
              <div className="px-6 py-3">
                <Text size="small" className="text-ui-fg-muted">
                  {settled_count} other partner{settled_count === 1 ? "" : "s"} owed
                  nothing.
                </Text>
              </div>
            )}
          </>
        )}
      </Container>
    </div>
  )
}
