import { Badge, Button, Container, Heading, StatusBadge, Text } from "@medusajs/ui"

import {
  usePartnerBilling,
  type PartnerBill,
  type PartnerBillingOffer,
} from "../../../../hooks/api/partner-billing"

/**
 * #2732 — the monthly bill as the partner sees it: one bill per month on a
 * paid plan, what is on it, what JYT already took from what it owed them,
 * and a Pay button while it is open. Offers (e.g. 2 free months) are listed
 * so the partner knows why a line came off.
 */

const money = (n: number, currency = "inr") =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: 2,
  }).format(Number(n) || 0)

export const billMonth = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })

const DAY = 24 * 60 * 60 * 1000
/** The bill is due 14 days after it is sent (lib/partner-bill-payment.ts). */
export const dueDate = (sentAt: string | null) =>
  sentAt
    ? new Date(new Date(sentAt).getTime() + 14 * DAY).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
      })
    : null

export const offerText = (o: PartnerBillingOffer) => {
  if (o.kind === "free_plan_months") {
    const left = o.remaining ?? o.value
    return o.status === "active"
      ? `${left} free plan month${left === 1 ? "" : "s"} left`
      : `${o.value} free plan month${o.value === 1 ? "" : "s"}, used`
  }
  if (o.kind === "fees_percent_off") {
    return `${o.value}% off the commission${o.remaining != null && o.status === "active" ? ` on your next ${o.remaining} bill${o.remaining === 1 ? "" : "s"}` : ""}`
  }
  return `${money(o.value)} off ${o.status === "active" ? "your next bill" : "a bill"}`
}

const BillCard = ({ bill }: { bill: PartnerBill }) => {
  // Parcels JYT shipped are their own lines (included ones at ₹0).
  const shipping = (bill.lines || []).filter((l) => l.type === "shipping").reduce((s, l) => s + Number(l.amount || 0), 0)
  const total = bill.plan_amount + bill.fees_amount + shipping - bill.discount_amount
  const due = dueDate(bill.sent_at)
  return (
    <div className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-start justify-between gap-x-3">
        <div className="flex items-center gap-x-2">
          <Text size="small" weight="plus">
            {billMonth(bill.period_start)}
          </Text>
          <StatusBadge color={bill.status === "paid" ? "green" : "orange"}>
            {bill.status === "paid" ? "Paid" : "To pay"}
          </StatusBadge>
        </div>
        <Text size="small" weight="plus">
          {money(bill.amount_due, bill.currency_code)}
        </Text>
      </div>
      <div className="flex flex-col gap-y-0.5 rounded-md bg-ui-bg-subtle px-3 py-2">
        {bill.lines.map((l, i) => (
          <div key={i} className="flex justify-between gap-x-3">
            <Text size="xsmall" className="text-ui-fg-subtle">
              {l.label}
            </Text>
            <Text size="xsmall" className="text-ui-fg-subtle whitespace-nowrap">
              {l.type === "discount" ? "− " : ""}
              {money(l.amount, bill.currency_code)}
            </Text>
          </div>
        ))}
        <div className="flex justify-between">
          <Text size="xsmall" weight="plus">
            Total
          </Text>
          <Text size="xsmall" weight="plus">
            {money(total, bill.currency_code)}
          </Text>
        </div>
        {bill.deducted_amount > 0 && (
          <div className="flex justify-between">
            <Text size="xsmall" className="text-ui-fg-subtle">
              Taken from what JYT owed you
            </Text>
            <Text size="xsmall" className="text-ui-fg-subtle">
              − {money(bill.deducted_amount, bill.currency_code)}
            </Text>
          </div>
        )}
      </div>
      {bill.status === "open" && bill.pay_url && (
        <div className="flex items-center gap-x-3">
          <Button size="small" asChild>
            <a href={bill.pay_url} target="_blank" rel="noreferrer">
              Pay {money(bill.amount_due, bill.currency_code)}
            </a>
          </Button>
          {due && (
            <Text size="xsmall" className="text-ui-fg-muted">
              Due {due}. Paid by bank? Reply to the bill email with the reference.
            </Text>
          )}
        </div>
      )}
      {bill.status === "paid" && bill.paid_at && (
        <Text size="xsmall" className="text-ui-fg-muted">
          Paid on {new Date(bill.paid_at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}
        </Text>
      )}
    </div>
  )
}

export const MonthlyBills = () => {
  const { bills, offers, isPending, isError } = usePartnerBilling()
  const activeOffers = offers.filter((o) => o.status === "active")
  if (isPending) return null
  // Partners with no bill and no offer (most partners: JYT takes the payment)
  // see nothing here; the plan cards already explain how they pay.
  if (!isError && bills.length === 0 && activeOffers.length === 0) return null

  return (
    <Container className="divide-y p-0" data-testid="partner-monthly-bills">
      <div className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-x-2">
          <Heading level="h2">Monthly bills</Heading>
          <Badge size="2xsmall">{bills.length}</Badge>
        </div>
        <Text size="xsmall" className="text-ui-fg-muted">
          Sent on the 1st for the month before
        </Text>
      </div>
      {isError && (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            We could not load your bills just now. Please try again in a minute.
          </Text>
        </div>
      )}
      {activeOffers.length > 0 && (
        <div className="flex flex-col gap-y-1 px-6 py-4">
          <Text size="small" weight="plus">
            Your offers
          </Text>
          {activeOffers.map((o) => (
            <Text key={o.id} size="small" className="text-ui-fg-subtle">
              {offerText(o)} · {o.reason}
            </Text>
          ))}
        </div>
      )}
      {bills.map((b) => (
        <BillCard key={b.id} bill={b} />
      ))}
    </Container>
  )
}
