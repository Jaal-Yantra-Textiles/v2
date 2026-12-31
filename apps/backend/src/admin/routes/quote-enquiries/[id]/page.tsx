import { ArrowUpRightOnBox, PencilSquare, Users } from "@medusajs/icons"
import { Button, Container, Heading, StatusBadge, Text, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { Link, UIMatch, useParams } from "react-router-dom"

import { ActionMenu } from "../../../components/common/action-menu"
import { TwoColumnPage } from "../../../components/pages/two-column-pages"
import { TwoColumnPageSkeleton } from "../../../components/table/skeleton"
import {
  AdminEnquiry,
  EnquiryQuoteSummary,
  useEnquiryPaymentLink,
  useQuoteEnquiry,
} from "../../../hooks/api/quote-enquiries"
import { PriceAskCard } from "../lib/price-ask-card"
import { DepositCard, RequestPieces } from "../lib/shop-request"
import { QuoteExtrasList } from "../lib/quote-extras-list"
import { ENQUIRY_STATUS, QUOTE_STATUS, SUPPLIER_STATUS, money, quoteGstLine } from "../lib/status"
import { EditEnquiryDrawer, EditSuppliersDrawer } from "./enquiry-drawers"

/**
 * One producer enquiry (#2856), laid out like the brief page: a read-only
 * record in two columns, each card with its own `…` menu, edits in drawers.
 */

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="grid grid-cols-2 items-start px-6 py-4">
    <Text size="small" weight="plus" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="small" className="whitespace-pre-wrap">
      {value || "-"}
    </Text>
  </div>
)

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

const EnquiryPage = () => {
  const { id } = useParams()
  const { data, isLoading, isError } = useQuoteEnquiry(id!)
  const [drawer, setDrawer] = useState<null | "edit" | "suppliers">(null)

  if (isLoading) return <TwoColumnPageSkeleton mainSections={2} sidebarSections={1} />
  if (isError || !data?.enquiry) {
    return (
      <Container>
        <Text size="small" className="text-ui-fg-subtle">
          This buying request could not be loaded.
        </Text>
      </Container>
    )
  }
  const e = data.enquiry
  const st = ENQUIRY_STATUS[e.status]
  const fromShop = e.from_shop === true
  // Nothing can be changed before the deposit arrives; the server refuses it too.
  const unpaid = e.status === "awaiting_deposit"

  return (
    <>
      <TwoColumnPage widgets={{ before: [], after: [], sideBefore: [], sideAfter: [] }}>
        <TwoColumnPage.Main>
          <Container className="divide-y p-0">
            <div className="flex items-start justify-between px-6 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Heading>{e.title}</Heading>
                  <StatusBadge className="shrink-0 whitespace-nowrap" color={st?.color ?? "grey"}>{st?.label ?? e.status}</StatusBadge>
                  {e.wants_jyt_help ? <StatusBadge className="shrink-0 whitespace-nowrap" color="purple">Wants our help</StatusBadge> : null}
                </div>
                <Text size="small" className="text-ui-fg-subtle">
                  {fromShop
                    ? "Sent by a buyer from a partner's shop on "
                    : `For ${e.buyer_partner?.name ?? e.buyer_partner_id} · posted by ${e.created_by_type === "partner" ? "the producer" : "us"} on `}
                  {new Date(e.created_at).toLocaleDateString()}
                </Text>
              </div>
              {unpaid ? null : <ActionMenu
                groups={[{ actions: [{ icon: <PencilSquare />, label: "Edit", onClick: () => setDrawer("edit") }] }]}
              />}
            </div>
            {fromShop ? null : <Row label="Producer" value={e.buyer_partner?.name ?? e.buyer_partner_id} />}
            <Row label="Quantity" value={e.quantity != null ? String(e.quantity) : null} />
            <Row label={fromShop ? "Buyer" : "For their customer"} value={e.for_customer_name} />
            <Row
              label={fromShop ? "Buyer contact" : "Customer contact"}
              value={[e.for_customer_email, e.for_customer_phone].filter(Boolean).join(" · ") || null}
            />
            {e.for_customer_company || e.for_customer_tax_id ? (
              <Row label="Company" value={[e.for_customer_company, e.for_customer_tax_id].filter(Boolean).join(" · ")} />
            ) : null}
            <Row
              label="Quotes go to"
              value={
                e.for_customer_email
                  ? `The customer (${e.for_customer_email}), who pays the supplier directly`
                  : `The producer${e.buyer_partner?.name ? ` (${e.buyer_partner.name})` : ""}`
              }
            />
            <Row
              label="Ships to"
              value={
                [e.ship_to_address_1, e.ship_to_address_2, e.ship_to_city, e.ship_to_province, e.ship_to_postal_code, e.destination_country_code?.toUpperCase()]
                  .filter(Boolean)
                  .join(", ") || null
              }
            />
            <Row label="Details" value={e.details} />
          </Container>

          <RequestPieces enquiry={e} />

          <Container className="divide-y p-0">
            <SectionHeader
              title="Quotes"
              subtitle={
                fromShop
                  ? "What the suppliers sent. The buyer accepts and pays from the link in their email; the deposit comes off."
                  : "What the suppliers sent. The producer accepts one in their app. If that supplier has a shop, checkout opens there; if not, you send the producer a payment link from here."
              }
            />
            {e.quotes?.length ? (
              e.quotes.map((q) => <QuoteCard key={q.id} enquiryId={e.id} quote={q} />)
            ) : (
              <div className="px-6 py-4">
                <Text size="small" className="text-ui-fg-subtle">
                  No supplier has quoted yet.
                </Text>
              </div>
            )}
          </Container>
        </TwoColumnPage.Main>

        <TwoColumnPage.Sidebar>
          {fromShop ? <PriceAskCard enquiry_id={e.id} /> : null}
          <DepositCard enquiry={e} />
          <SuppliersCard enquiry={e} locked={unpaid} onEdit={() => setDrawer("suppliers")} />
        </TwoColumnPage.Sidebar>
      </TwoColumnPage>

      <EditEnquiryDrawer enquiry={e} open={drawer === "edit"} onClose={() => setDrawer(null)} />
      <EditSuppliersDrawer enquiry={e} open={drawer === "suppliers"} onClose={() => setDrawer(null)} />
    </>
  )
}

const SuppliersCard = ({ enquiry: e, locked, onEdit }: { enquiry: AdminEnquiry; locked: boolean; onEdit: () => void }) => (
  <Container className="divide-y p-0">
    <SectionHeader
      title="Suppliers"
      subtitle="Who was invited, and what they did"
      menu={
        locked ? null : (
          <ActionMenu groups={[{ actions: [{ icon: <Users />, label: "Edit suppliers", onClick: onEdit }] }]} />
        )
      }
    />
    {e.suppliers.length ? (
      e.suppliers.map((s) => {
        const ss = SUPPLIER_STATUS[s.status]
        return (
          <div key={s.id} className="flex items-center justify-between gap-x-2 px-6 py-3">
            <div className="flex flex-col">
              <Text size="small" weight="plus">
                {s.supplier_partner?.name ?? s.supplier_partner_id}
              </Text>
              {s.quote_id && (
                <Link to={`/quotes/${s.quote_id}`} className="text-ui-fg-interactive txt-compact-small hover:underline">
                  View quote
                </Link>
              )}
            </div>
            <StatusBadge color={ss?.color ?? "grey"}>{ss?.label ?? s.status}</StatusBadge>
          </div>
        )
      })
    ) : (
      <div className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          {locked ? "The shop is asked once the buyer has paid the deposit." : "Nobody invited."}
        </Text>
      </div>
    )}
  </Container>
)

/**
 * The supplier has no shop, so the producer could not check out (#2856). Make
 * the order and email the producer a payment link: preview → confirm → send.
 */
const PaymentLinkPanel = ({ enquiryId, quote: q }: { enquiryId: string; quote: EnquiryQuoteSummary }) => {
  const prompt = usePrompt()
  const send = useEnquiryPaymentLink(enquiryId)
  const sentAt = q.payment?.link_sent_at ?? null
  const orderId = q.payment?.order_id ?? null

  const handleSend = async () => {
    try {
      const { payment_link: pre } = await send.mutateAsync({ quote_id: q.id, preview: true })
      const ok = await prompt({
        title: sentAt ? "Send the payment link again?" : "Send the payment link?",
        description: `${pre.to ?? "The producer"} will be emailed a link to pay ${pre.amount_due ?? "the quote"}.${
          pre.order_id ? "" : " This creates the order on the supplier's sales channel."
        } An email cannot be recalled.`,
        confirmText: "Send link",
        cancelText: "Cancel",
      })
      if (!ok) return
      const { payment_link: res } = await send.mutateAsync({ quote_id: q.id, confirm: true })
      toast.success(res.sent ? `Payment link sent to ${res.to}` : "The link was not sent")
    } catch (err: any) {
      toast.error(err?.message ?? "Could not send the payment link")
    }
  }

  return (
    <div className="flex flex-col gap-y-2 rounded-md bg-ui-bg-subtle p-3">
      <Text size="small">
        {sentAt
          ? `Payment link sent on ${new Date(sentAt).toLocaleDateString()}.`
          : "This supplier has no shop of their own, so the producer is waiting for a payment link from us."}
      </Text>
      <div className="flex items-center gap-x-3">
        <Button size="small" variant={sentAt ? "secondary" : "primary"} isLoading={send.isPending} onClick={handleSend}>
          {sentAt ? "Send again" : "Send payment link"}
        </Button>
        {orderId && (
          <Link to={`/orders/${orderId}`} className="text-ui-fg-interactive txt-compact-small hover:underline">
            View order
          </Link>
        )}
      </div>
    </div>
  )
}

const QuoteCard = ({ enquiryId, quote: q }: { enquiryId: string; quote: EnquiryQuoteSummary }) => {
  // The backend keeps an accepted quote "active" and sets accepted_cart_id.
  const qs = QUOTE_STATUS[q.accepted_cart_id ? "accepted" : q.status]
  const gst = quoteGstLine(q)
  return (
    <div className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex items-center justify-between gap-x-2">
        <div className="flex items-center gap-x-2">
          <Text size="small" weight="plus">
            {q.supplier_name ?? q.partner_id}
          </Text>
          <StatusBadge color={qs?.color ?? "grey"}>{qs?.label ?? q.status}</StatusBadge>
        </div>
        <Link
          to={`/quotes/${q.id}`}
          className="text-ui-fg-interactive txt-compact-small flex items-center gap-x-1 hover:underline"
        >
          Open quote <ArrowUpRightOnBox />
        </Link>
      </div>
      <div className="flex flex-col gap-y-1">
        {q.lines.map((l) => (
          <div key={l.variant_id} className="flex items-center justify-between gap-x-4">
            <Text size="small" className="text-ui-fg-subtle">
              {l.title}
            </Text>
            <Text size="small" className="whitespace-nowrap">
              {l.quantity} × {money(l.quoted_unit_amount, q.currency_code)} = {money(l.quoted_subtotal, q.currency_code)}
            </Text>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-y-1 border-t border-ui-border-base pt-2">
        <div className="flex justify-between">
          <Text size="small" className="text-ui-fg-subtle">
            Subtotal
          </Text>
          <Text size="small">{money(q.quoted_subtotal, q.currency_code)}</Text>
        </div>
        <div className="flex justify-between">
          <Text size="small" className="text-ui-fg-subtle">
            Freight
          </Text>
          <Text size="small">{money(q.quoted_freight, q.currency_code)}</Text>
        </div>
        <div className="flex justify-between">
          <Text size="small" className="text-ui-fg-subtle">
            Landed total
          </Text>
          <Text size="small">{money(q.quoted_landed_total, q.currency_code)}</Text>
        </div>
        <div className="flex justify-between">
          <Text size="small" className="text-ui-fg-subtle">
            {gst.label}
          </Text>
          <Text size="small">{gst.value}</Text>
        </div>
        <div className="flex justify-between">
          <Text size="small" weight="plus">
            Total to pay
          </Text>
          <Text size="small" weight="plus">
            {gst.total}
          </Text>
        </div>
        {gst.note ? (
          <Text size="xsmall" className="text-ui-fg-muted">
            {gst.note}
          </Text>
        ) : null}
        <Text size="xsmall" className="text-ui-fg-muted">
          {q.addressed_to === "customer"
            ? `Sent to ${q.sent_to_name || "the customer"} (${q.sent_to_email ?? "no email"}). ${
                q.accepted_cart_id ? "Accepted by the customer." : q.viewed_at ? "Opened, not accepted yet." : "Not opened yet."
              } `
            : ""}
          {q.accepted_cart_id
            ? q.addressed_to === "customer"
              ? ""
              : "Accepted by the producer"
            : q.expires_at
              ? `Valid until ${new Date(q.expires_at).toLocaleDateString()}`
              : "No expiry"}
        </Text>
      </div>
      {q.extras?.length ? (
        <div className="border-t border-ui-border-base pt-2">
          <QuoteExtrasList offered={q.extras} accepted={q.accepted_extras} currency={q.currency_code} />
        </div>
      ) : null}
      {q.accepted_cart_id && q.payment?.via === "jyt_link" && <PaymentLinkPanel enquiryId={enquiryId} quote={q} />}
    </div>
  )
}

export const handle = {
  breadcrumb: (match: UIMatch<{ id: string }>) => match.params.id ?? "Buying request",
}

export default EnquiryPage
