import { ArrowUpRightOnBox, PencilSquare, Users } from "@medusajs/icons"
import { Container, Heading, StatusBadge, Text } from "@medusajs/ui"
import { useState } from "react"
import { Link, UIMatch, useParams } from "react-router-dom"

import { ActionMenu } from "../../../components/common/action-menu"
import { TwoColumnPage } from "../../../components/pages/two-column-pages"
import { TwoColumnPageSkeleton } from "../../../components/table/skeleton"
import { AdminEnquiry, EnquiryQuoteSummary, useQuoteEnquiry } from "../../../hooks/api/quote-enquiries"
import { ENQUIRY_STATUS, QUOTE_STATUS, SUPPLIER_STATUS, money } from "../lib/status"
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
          This enquiry could not be loaded.
        </Text>
      </Container>
    )
  }
  const e = data.enquiry
  const st = ENQUIRY_STATUS[e.status]

  return (
    <>
      <TwoColumnPage widgets={{ before: [], after: [], sideBefore: [], sideAfter: [] }}>
        <TwoColumnPage.Main>
          <Container className="divide-y p-0">
            <div className="flex items-start justify-between px-6 py-4">
              <div>
                <div className="flex items-center gap-x-2">
                  <Heading>{e.title}</Heading>
                  <StatusBadge color={st?.color ?? "grey"}>{st?.label ?? e.status}</StatusBadge>
                </div>
                <Text size="small" className="text-ui-fg-subtle">
                  For {e.buyer_partner?.name ?? e.buyer_partner_id} · posted by {e.created_by_type === "partner" ? "the producer" : "us"} on{" "}
                  {new Date(e.created_at).toLocaleDateString()}
                </Text>
              </div>
              <ActionMenu
                groups={[{ actions: [{ icon: <PencilSquare />, label: "Edit", onClick: () => setDrawer("edit") }] }]}
              />
            </div>
            <Row label="Producer" value={e.buyer_partner?.name ?? e.buyer_partner_id} />
            <Row label="Quantity" value={e.quantity != null ? String(e.quantity) : null} />
            <Row label="Ships to" value={e.destination_country_code ? e.destination_country_code.toUpperCase() : null} />
            <Row label="Details" value={e.details} />
          </Container>

          <Container className="divide-y p-0">
            <SectionHeader
              title="Quotes"
              subtitle="What the suppliers sent. The producer accepts one in their app; accepting opens checkout on that supplier's store."
            />
            {e.quotes?.length ? (
              e.quotes.map((q) => <QuoteCard key={q.id} quote={q} />)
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
          <SuppliersCard enquiry={e} onEdit={() => setDrawer("suppliers")} />
        </TwoColumnPage.Sidebar>
      </TwoColumnPage>

      <EditEnquiryDrawer enquiry={e} open={drawer === "edit"} onClose={() => setDrawer(null)} />
      <EditSuppliersDrawer enquiry={e} open={drawer === "suppliers"} onClose={() => setDrawer(null)} />
    </>
  )
}

const SuppliersCard = ({ enquiry: e, onEdit }: { enquiry: AdminEnquiry; onEdit: () => void }) => (
  <Container className="divide-y p-0">
    <SectionHeader
      title="Suppliers"
      subtitle="Who was invited, and what they did"
      menu={<ActionMenu groups={[{ actions: [{ icon: <Users />, label: "Edit suppliers", onClick: onEdit }] }]} />}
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
          Nobody invited.
        </Text>
      </div>
    )}
  </Container>
)

const QuoteCard = ({ quote: q }: { quote: EnquiryQuoteSummary }) => {
  // The backend keeps an accepted quote "active" and sets accepted_cart_id.
  const qs = QUOTE_STATUS[q.accepted_cart_id ? "accepted" : q.status]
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
          <Text size="small" weight="plus">
            Landed total
          </Text>
          <Text size="small" weight="plus">
            {money(q.quoted_landed_total, q.currency_code)}
          </Text>
        </div>
        <Text size="xsmall" className="text-ui-fg-muted">
          {q.accepted_cart_id
            ? "Accepted by the producer"
            : q.expires_at
              ? `Valid until ${new Date(q.expires_at).toLocaleDateString()}`
              : "No expiry"}
        </Text>
      </div>
    </div>
  )
}

export const handle = {
  breadcrumb: (match: UIMatch<{ id: string }>) => match.params.id ?? "Buying request",
}

export default EnquiryPage
