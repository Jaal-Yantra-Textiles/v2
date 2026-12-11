import { useState } from "react"
import { Badge, Button, Container, Heading, Input, Select, StatusBadge, Text, toast } from "@medusajs/ui"

import {
  useCancelPartnerBillingOffer,
  useGrantPartnerBillingOffer,
  useMarkPartnerBillPaid,
  usePartnerBilling,
  useSendPartnerBill,
  type GrantOfferInput,
  type PartnerBill,
  type PartnerBillingOffer,
} from "../../hooks/api/partner-billing"

/**
 * #2732 — the partner's monthly bills and billing offers.
 *
 * Bills are made on the 1st by `generate-partner-bills` and chased daily; this
 * panel is where staff see them, resend one, record a bank payment, and grant
 * or stop an offer ("2 months free at 10 runs"). The money figures shown are
 * the ones the bill stored — never recomputed here.
 */

const money = (amount: number | null | undefined, currency?: string | null) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: (currency || "inr").toUpperCase(),
    maximumFractionDigits: 2,
  }).format(Number(amount ?? 0))

export const billMonth = (periodStart: string) =>
  new Date(periodStart).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })

const day = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null

const billColor = (s: PartnerBill["status"]) => (s === "paid" ? "green" : s === "void" ? "grey" : "orange")
const offerColor = (s: PartnerBillingOffer["status"]) => (s === "active" ? "green" : s === "used" ? "blue" : "grey")

/** PURE — one line, in the partner's words, for an offer. */
export const describeOffer = (o: PartnerBillingOffer) => {
  if (o.kind === "free_plan_months") {
    const left = o.remaining ?? o.value
    return `${o.value} free plan month${o.value === 1 ? "" : "s"}${o.status === "active" ? ` (${left} left)` : ""}`
  }
  if (o.kind === "fees_percent_off") {
    return `${o.value}% off the commission${o.remaining != null ? ` for ${o.remaining} more bill${o.remaining === 1 ? "" : "s"}` : ""}`
  }
  return `${money(o.value)} off the next bill`
}

const BillRow = ({ partnerId, bill }: { partnerId: string; bill: PartnerBill }) => {
  const send = useSendPartnerBill(partnerId)
  const markPaid = useMarkPartnerBillPaid(partnerId)
  const [reference, setReference] = useState("")
  const [showPay, setShowPay] = useState(false)
  // Parcels JYT shipped are their own lines (included ones at ₹0).
  const shipping = (bill.lines || []).filter((l) => l.type === "shipping").reduce((s, l) => s + Number(l.amount || 0), 0)
  const total = Number(bill.plan_amount) + Number(bill.fees_amount) + shipping - Number(bill.discount_amount)

  const onSend = async () => {
    try {
      const pv = await send.mutateAsync({ billId: bill.id, preview: true })
      const r = pv.result
      if (!r.to?.length) {
        toast.error(r.reason || "This bill cannot be sent")
        return
      }
      const ok = window.confirm(`Email "${r.subject}" to ${r.to.join(", ")}?\n\nThe partner receives it straight away.`)
      if (!ok) return
      const res = await send.mutateAsync({ billId: bill.id })
      if (res.result.sent) toast.success(`Sent to ${res.result.to?.join(", ")}`)
      else toast.error(res.result.reason || "Not sent")
    } catch (e: any) {
      toast.error(e?.message || "Could not send this bill")
    }
  }

  const onMarkPaid = async () => {
    const ref = reference.trim()
    if (!ref) return
    const ok = window.confirm(
      `Record ${money(bill.amount_due, bill.currency_code)} for ${billMonth(bill.period_start)} as paid, reference ${ref}?\n\n` +
        `Only do this when the money is in our bank. It switches the partner's plan back on and cannot be undone here.`
    )
    if (!ok) return
    try {
      await markPaid.mutateAsync({ billId: bill.id, reference: ref })
      toast.success("Bill marked paid")
      setShowPay(false)
      setReference("")
    } catch (e: any) {
      toast.error(e?.message || "Could not mark this bill paid")
    }
  }

  return (
    <div className="flex flex-col gap-y-2 py-3" data-bill-id={bill.id}>
      <div className="flex items-start justify-between gap-x-3">
        <div className="flex flex-col gap-y-1">
          <div className="flex items-center gap-x-2">
            <Text size="small" weight="plus">
              {billMonth(bill.period_start)}
            </Text>
            <StatusBadge color={billColor(bill.status)}>{bill.status}</StatusBadge>
          </div>
          <Text size="xsmall" className="text-ui-fg-muted">
            {bill.sent_at ? `sent ${day(bill.sent_at)}` : "not sent yet"}
            {bill.paid_at ? ` · paid ${day(bill.paid_at)}` : ""}
            {bill.payment_reference ? ` · ref ${bill.payment_reference}` : ""}
          </Text>
        </div>
        <div className="flex flex-col items-end">
          <Text size="small" weight="plus">
            {money(bill.amount_due, bill.currency_code)}
          </Text>
          <Text size="xsmall" className="text-ui-fg-muted">
            to pay
          </Text>
        </div>
      </div>

      <div className="flex flex-col gap-y-0.5 rounded-md bg-ui-bg-subtle px-3 py-2">
        {(bill.lines || []).map((l, i) => (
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
        <div className="flex justify-between gap-x-3">
          <Text size="xsmall" weight="plus">
            Total
          </Text>
          <Text size="xsmall" weight="plus">
            {money(total, bill.currency_code)}
          </Text>
        </div>
        {Number(bill.deducted_amount) > 0 && (
          <div className="flex justify-between gap-x-3">
            <Text size="xsmall" className="text-ui-fg-subtle">
              Taken from what JYT owes them
            </Text>
            <Text size="xsmall" className="text-ui-fg-subtle">
              − {money(bill.deducted_amount, bill.currency_code)}
            </Text>
          </div>
        )}
      </div>

      {bill.status !== "void" && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="small" variant="secondary" onClick={onSend} isLoading={send.isPending} disabled={send.isPending}>
            {bill.sent_at ? "Resend" : "Send"}
          </Button>
          {bill.payment_url && (
            <a href={bill.payment_url} target="_blank" rel="noreferrer" className="text-ui-fg-interactive txt-compact-xsmall hover:underline">
              PayU link
            </a>
          )}
          {bill.status === "open" && !showPay && (
            <Button size="small" variant="transparent" onClick={() => setShowPay(true)}>
              Paid by bank…
            </Button>
          )}
        </div>
      )}
      {bill.status === "open" && showPay && (
        <div className="flex items-center gap-2">
          <Input
            size="small"
            placeholder="UTR / transaction reference"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
          <Button size="small" onClick={onMarkPaid} disabled={!reference.trim() || markPaid.isPending} isLoading={markPaid.isPending}>
            Mark paid
          </Button>
          <Button size="small" variant="transparent" onClick={() => setShowPay(false)}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  )
}

const OfferRow = ({ partnerId, offer }: { partnerId: string; offer: PartnerBillingOffer }) => {
  const cancel = useCancelPartnerBillingOffer(partnerId)
  const onCancel = async () => {
    if (!window.confirm(`Stop "${describeOffer(offer)}"? Bills already made keep what they used.`)) return
    try {
      await cancel.mutateAsync(offer.id)
      toast.success("Offer stopped")
    } catch (e: any) {
      toast.error(e?.message || "Could not stop this offer")
    }
  }
  return (
    <div className="flex items-start justify-between gap-x-3 py-2" data-offer-id={offer.id}>
      <div className="flex flex-col gap-y-0.5">
        <div className="flex items-center gap-x-2">
          <StatusBadge color={offerColor(offer.status)}>{offer.status}</StatusBadge>
          <Text size="small">{describeOffer(offer)}</Text>
        </div>
        <Text size="xsmall" className="text-ui-fg-muted">
          {offer.reason}
          {offer.source && offer.source !== "admin" ? ` · from ${offer.source}` : ""}
          {offer.expires_at ? ` · until ${day(offer.expires_at)}` : ""}
        </Text>
      </div>
      {offer.status === "active" && (
        <Button size="small" variant="transparent" onClick={onCancel} disabled={cancel.isPending}>
          Stop
        </Button>
      )}
    </div>
  )
}

const KIND_LABEL: Record<GrantOfferInput["kind"], string> = {
  free_plan_months: "Free plan months",
  fees_percent_off: "% off the commission",
  fixed_off: "Amount off (₹)",
}

const GrantOffer = ({ partnerId, onDone }: { partnerId: string; onDone: () => void }) => {
  const grant = useGrantPartnerBillingOffer(partnerId)
  const [kind, setKind] = useState<GrantOfferInput["kind"]>("free_plan_months")
  const [value, setValue] = useState("")
  const [bills, setBills] = useState("")
  const [reason, setReason] = useState("")
  const v = Number(value)
  const valid = Number.isFinite(v) && v > 0 && reason.trim().length > 0

  const onGrant = async () => {
    if (!valid) return
    try {
      await grant.mutateAsync({
        kind,
        value: v,
        reason: reason.trim(),
        bills: kind === "fees_percent_off" && bills ? Number(bills) : null,
      })
      toast.success("Offer granted — it comes off the next bills")
      onDone()
    } catch (e: any) {
      toast.error(e?.message || "Could not grant this offer")
    }
  }

  return (
    <div className="flex flex-col gap-y-2 rounded-md bg-ui-bg-subtle px-3 py-3">
      <Select value={kind} onValueChange={(k) => setKind(k as GrantOfferInput["kind"])} size="small">
        <Select.Trigger>
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          {Object.entries(KIND_LABEL).map(([k, label]) => (
            <Select.Item key={k} value={k}>
              {label}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      <div className="flex gap-2">
        <Input
          size="small"
          type="number"
          placeholder={kind === "free_plan_months" ? "Months, e.g. 2" : kind === "fees_percent_off" ? "Percent, e.g. 50" : "₹, e.g. 500"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {kind === "fees_percent_off" && (
          <Input size="small" type="number" placeholder="For how many bills" value={bills} onChange={(e) => setBills(e.target.value)} />
        )}
      </div>
      <Input size="small" placeholder="Reason, e.g. 10 production runs" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex gap-2">
        <Button size="small" onClick={onGrant} disabled={!valid || grant.isPending} isLoading={grant.isPending}>
          Grant
        </Button>
        <Button size="small" variant="transparent" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

export const PartnerBillingSection = ({ partnerId }: { partnerId: string }) => {
  const { bills, offers, isLoading, isError } = usePartnerBilling(partnerId, { enabled: !!partnerId })
  const [granting, setGranting] = useState(false)
  const billRows = bills || []
  const offerRows = offers || []
  const due = billRows.filter((b) => b.status === "open").reduce((s, b) => s + Number(b.amount_due || 0), 0)

  return (
    <Container className="divide-y p-0" data-partner-id={partnerId} data-partner-section="billing">
      <div className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-x-2">
          <Heading level="h2">Monthly bills</Heading>
          <Badge size="2xsmall" className="ml-2">
            {billRows.length}
          </Badge>
        </div>
        {due > 0 && (
          <Text size="small" className="text-ui-fg-subtle">
            {money(due)} unpaid
          </Text>
        )}
      </div>

      {isError && (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            Could not load this partner's bills. Nothing below is missing because it does not exist — the list could not be read.
          </Text>
        </div>
      )}

      {billRows.length > 0 && (
        <div className="flex flex-col divide-y px-6 py-1">
          {billRows.map((b) => (
            <BillRow key={b.id} partnerId={partnerId} bill={b} />
          ))}
        </div>
      )}

      {!isLoading && !isError && billRows.length === 0 && (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            No bills yet. Partners on a paid plan get one on the 1st for the month before.
          </Text>
        </div>
      )}

      <div className="flex flex-col gap-y-1 px-6 py-4">
        <div className="flex items-center justify-between">
          <Text size="small" weight="plus">
            Offers
          </Text>
          {!granting && (
            <Button size="small" variant="secondary" onClick={() => setGranting(true)}>
              Grant offer
            </Button>
          )}
        </div>
        {granting && <GrantOffer partnerId={partnerId} onDone={() => setGranting(false)} />}
        {offerRows.length > 0 ? (
          <div className="flex flex-col divide-y">
            {offerRows.map((o) => (
              <OfferRow key={o.id} partnerId={partnerId} offer={o} />
            ))}
          </div>
        ) : (
          !isLoading &&
          !isError && (
            <Text size="xsmall" className="text-ui-fg-muted">
              No offers. Free months, % off the commission or an amount off come off the next bills.
            </Text>
          )
        )}
      </div>
    </Container>
  )
}
