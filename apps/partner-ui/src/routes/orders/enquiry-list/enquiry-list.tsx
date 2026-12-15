import { Button, Container, Heading, Text } from "@medusajs/ui"
import { keepPreviousData } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Link, useSearchParams } from "react-router-dom"

import { SingleColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import {
  EnquiryRole,
  PartnerEnquiry,
  usePartnerEnquiries,
} from "../../../hooks/api/partner-enquiries"
import {
  EnquiryStatusBadge,
  SupplierRowBadge,
} from "../common/enquiry-badges"
import {
  bestLandedQuote,
  enquirySummaryLine,
  mySupplierRow,
} from "../common/enquiry-helpers"
import { formatMoney } from "../common/purchase-format"

const PAGE_SIZE = 50

/**
 * Orders → Enquiries (#2856).
 *
 * Two views of one list:
 *  - "For you" (role=buyer): a producer's own asks, with how many quotes have
 *    come in and the lowest landed total so far.
 *  - "Sent to you" (role=supplier): asks JYT has invited this partner to quote
 *    on, with the status of this partner's own row.
 *
 * The role lives in the URL (`?role=supplier`) so a link from a notification
 * can land on the right tab.
 */
export const EnquiryList = () => {
  const { getWidgets } = useExtension()
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const role: EnquiryRole =
    searchParams.get("role") === "supplier" ? "supplier" : "buyer"

  const { enquiries, isPending, isError, error } = usePartnerEnquiries(
    { role, limit: PAGE_SIZE },
    { placeholderData: keepPreviousData }
  )

  if (isError) throw error

  const setRole = (next: EnquiryRole) => {
    const params = new URLSearchParams(searchParams)
    if (next === "buyer") params.delete("role")
    else params.set("role", next)
    setSearchParams(params, { replace: true })
  }

  return (
    <SingleColumnPage
      widgets={{
        before: getWidgets("enquiry.list.before" as any),
        after: getWidgets("enquiry.list.after" as any),
      }}
    >
      <Container className="divide-y p-0">
        <div className="flex flex-col gap-y-3 px-6 py-4">
          <div>
            <Heading>{t("enquiries.domain", "Buying requests")}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {role === "buyer"
                ? t(
                    "enquiries.subtitle.buyer",
                    "What you asked JYT to source. Suppliers send their quotes here, and you accept and pay the one you want."
                  )
                : t(
                    "enquiries.subtitle.supplier",
                    "Producers looking for what you make. Send a quote from your own store, or decline."
                  )}
            </Text>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button
              size="small"
              type="button"
              variant={role === "buyer" ? "primary" : "secondary"}
              onClick={() => setRole("buyer")}
            >
              {t("enquiries.tabs.buyer", "Your buying requests")}
            </Button>
            <Button
              size="small"
              type="button"
              variant={role === "supplier" ? "primary" : "secondary"}
              onClick={() => setRole("supplier")}
            >
              {t("enquiries.tabs.supplier", "Sent to you")}
            </Button>
          </div>
        </div>

        {isPending ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">
              {t("general.loading", "Loading…")}
            </Text>
          </div>
        ) : !enquiries.length ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">
              {role === "buyer"
                ? t(
                    "enquiries.empty.buyer",
                    "No buying requests yet. Tell JYT what you need and we will ask suppliers to quote."
                  )
                : t(
                    "enquiries.empty.supplier",
                    "No buying requests have been sent to you yet."
                  )}
            </Text>
          </div>
        ) : (
          enquiries.map((e) =>
            role === "buyer" ? (
              <BuyerRow key={e.id} enquiry={e} />
            ) : (
              <SupplierRow key={e.id} enquiry={e} />
            )
          )
        )}
      </Container>
    </SingleColumnPage>
  )
}

const BuyerRow = ({ enquiry: e }: { enquiry: PartnerEnquiry }) => {
  const quotes = e.quotes ?? []
  const best = bestLandedQuote(quotes)
  const summary = enquirySummaryLine(e)
  // An accepted quote is no longer an offer to compare, so it is not "best";
  // say it was accepted rather than "No quotes yet" next to "1 quote".
  const accepted = quotes.find((q) => !!q.accepted_cart_id) ?? null

  return (
    <Link
      to={`/orders/enquiries/${e.id}`}
      className="hover:bg-ui-bg-base-hover block px-6 py-4"
    >
      <div className="flex flex-col gap-y-2 sm:flex-row sm:items-start sm:justify-between sm:gap-x-4">
        <div className="flex min-w-0 flex-col gap-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Text size="small" weight="plus" className="break-words">
              {e.title}
            </Text>
            <EnquiryStatusBadge status={e.status} />
          </div>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {[
              summary,
              quotes.length === 1 ? "1 quote" : `${quotes.length} quotes`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </div>
        <div className="flex flex-col sm:items-end">
          {accepted ? (
            <>
              <Text size="xsmall" className="text-ui-fg-muted">
                Accepted
              </Text>
              <Text size="small" weight="plus">
                {/* What the producer pays (#2858): incl. GST when the quote has a figure. */}
                {(accepted.gross_total ?? accepted.quoted_landed_total) === null
                  ? "—"
                  : formatMoney(
                      (accepted.gross_total ?? accepted.quoted_landed_total) as number,
                      accepted.currency_code
                    )}
                {accepted.gross_total == null && accepted.quoted_landed_total !== null ? " + GST" : ""}
              </Text>
            </>
          ) : best.kind === "best" ? (
            <>
              <Text size="xsmall" className="text-ui-fg-muted">
                Best landed total
              </Text>
              <Text size="small" weight="plus">
                {formatMoney(best.amount, best.currency_code)}
              </Text>
            </>
          ) : best.kind === "mixed_currencies" ? (
            <Text size="xsmall" className="text-ui-fg-subtle">
              Quotes in different currencies
            </Text>
          ) : (
            <Text size="xsmall" className="text-ui-fg-muted">
              No quotes yet
            </Text>
          )}
        </div>
      </div>
    </Link>
  )
}

const SupplierRow = ({ enquiry: e }: { enquiry: PartnerEnquiry }) => {
  const mine = mySupplierRow(e)
  const summary = enquirySummaryLine(e)

  return (
    <Link
      to={`/orders/enquiries/${e.id}`}
      className="hover:bg-ui-bg-base-hover block px-6 py-4"
    >
      <div className="flex flex-col gap-y-2 sm:flex-row sm:items-start sm:justify-between sm:gap-x-4">
        <div className="flex min-w-0 flex-col gap-y-1">
          <Text size="small" weight="plus" className="break-words">
            {e.title}
          </Text>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {[e.buyer_partner?.name ?? "Producer", summary]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {e.status !== "open" ? <EnquiryStatusBadge status={e.status} /> : null}
          {mine ? <SupplierRowBadge status={mine.status} /> : null}
        </div>
      </div>
    </Link>
  )
}
