import { Button, Container, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link, useParams } from "react-router-dom"

import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import {
  PartnerEnquiry,
  useDeclinePartnerEnquiry,
  usePartnerEnquiry,
} from "../../../hooks/api/partner-enquiries"
import {
  EnquiryStatusBadge,
  InvitedSupplierBadge,
  SupplierRowBadge,
} from "../common/enquiry-badges"
import { EnquiryPieces, hasPieces } from "../common/enquiry-pieces"
import { formatMoney } from "../common/purchase-format"
import {
  bestLandedQuote,
  enquiryShipTo,
  enquirySummaryLine,
  mySupplierRow,
  quoteCreatePathForEnquiry,
} from "../common/enquiry-helpers"
import { EnquiryQuoteCard } from "./components/enquiry-quote-card"

/**
 * One enquiry (#2856). The same page for both sides; the server says which
 * side we are on (`role`).
 *
 *  - Buyer (the producer): the ask, editable while open, and every quote
 *    suppliers have sent, each with "Accept & pay".
 *  - Supplier: the ask, and "Make a quote" / "Decline" for my own row.
 *
 * `hasOutlet`: the edit drawer mounts as a child route.
 */
export const EnquiryDetail = () => {
  const { getWidgets } = useExtension()
  const { t } = useTranslation()
  const { enquiryId = "" } = useParams()
  const { enquiry, role, isPending, isError, error } =
    usePartnerEnquiry(enquiryId)

  if (isError) throw error

  if (isPending) {
    return <SingleColumnPageSkeleton sections={2} />
  }

  return (
    <SingleColumnPage
      widgets={{
        before: getWidgets("enquiry.details.before" as any),
        after: getWidgets("enquiry.details.after" as any),
      }}
      hasOutlet
    >
      {!enquiry ? (
        <Container>
          <Text size="small" className="text-ui-fg-subtle">
            {t("enquiries.notFound", "Buying request not found.")}
          </Text>
        </Container>
      ) : (
        <>
          <AskSection enquiry={enquiry} canEdit={role === "buyer"} />
          {hasPieces(enquiry) ? <PiecesSection enquiry={enquiry} /> : null}
          {role === "buyer" ? (
            <>
              <InvitedSuppliers enquiry={enquiry} />
              <BuyerQuotes enquiry={enquiry} />
            </>
          ) : (
            <SupplierActions enquiry={enquiry} />
          )}
        </>
      )}
    </SingleColumnPage>
  )
}

const AskSection = ({
  enquiry,
  canEdit,
}: {
  enquiry: PartnerEnquiry
  canEdit: boolean
}) => {
  const { t } = useTranslation()
  const summary = enquirySummaryLine(enquiry)

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-3 px-6 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-x-4">
        <div className="flex min-w-0 flex-col gap-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Heading className="break-words">{enquiry.title}</Heading>
            <EnquiryStatusBadge status={enquiry.status} />
          </div>
          <Text size="small" className="text-ui-fg-subtle">
            {[
              canEdit ? null : enquiry.buyer_partner?.name ?? "Producer",
              summary,
              `Asked ${new Date(enquiry.created_at).toLocaleDateString()}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </div>
        {canEdit && enquiry.status === "open" ? (
          <Button
            size="small"
            variant="secondary"
            className="w-full sm:w-auto"
            asChild
          >
            <Link to="edit">{t("actions.edit", "Edit")}</Link>
          </Button>
        ) : null}
      </div>
      {enquiry.details?.trim() || !hasPieces(enquiry) ? (
        <div className="px-6 py-4">
          <Text size="small" className="whitespace-pre-wrap break-words">
            {enquiry.details?.trim() || "No further details."}
          </Text>
        </div>
      ) : null}
      {enquiry.from_shop ? <ShopBuyer enquiry={enquiry} /> : null}
    </Container>
  )
}

/** Who sent it from your shop, where it goes, and what they already paid. */
const ShopBuyer = ({ enquiry: e }: { enquiry: PartnerEnquiry }) => {
  const { t } = useTranslation()
  const deposit = e.deposit
  const rows: [string, ReactNode][] = [
    [
      t("enquiries.shop.contact", "Contact"),
      [e.for_customer_email, e.for_customer_phone].filter(Boolean).join(" · "),
    ],
    [
      t("enquiries.shop.company", "Company"),
      [e.for_customer_company, e.for_customer_tax_id].filter(Boolean).join(" · "),
    ],
    [t("enquiries.shop.shipsTo", "Ships to"), enquiryShipTo(e)],
    [t("enquiries.shop.deposit", "Deposit"), deposit ? <DepositLine deposit={deposit} /> : null],
  ]
  return (
    <>
      {rows
        .filter(([, value]) => !!value)
        .map(([label, value]) => (
          <div key={label} className="flex flex-col gap-y-0.5 px-6 py-3 sm:grid sm:grid-cols-[160px_1fr]">
            <Text size="small" weight="plus" className="text-ui-fg-subtle">
              {label}
            </Text>
            <Text size="small" className="break-words">
              {value}
            </Text>
          </div>
        ))}
    </>
  )
}

const DepositLine = ({ deposit }: { deposit: NonNullable<PartnerEnquiry["deposit"]> }) => {
  const { t } = useTranslation()
  const amount = formatMoney(deposit.amount, deposit.currency_code)
  if (deposit.status === "held") {
    const values = { amount, date: deposit.refund_due_at ? new Date(deposit.refund_due_at).toLocaleDateString() : "" }
    return deposit.quoted ? (
      <>{t("enquiries.shop.depositQuoted", "{{amount}} paid. It comes off their order. If they do not buy, it goes back on {{date}}.", values)}</>
    ) : (
      <>{t("enquiries.shop.depositHeld", "{{amount}} paid. It comes off their order. Without a quote it goes back on {{date}}.", values)}</>
    )
  }
  if (deposit.status === "credited") {
    return <>{t("enquiries.shop.depositCredited", "{{amount}} taken off their order", { amount })}</>
  }
  if (deposit.status === "refunded") {
    return <>{t("enquiries.shop.depositRefunded", "{{amount}} returned to the buyer", { amount })}</>
  }
  return <>{t("enquiries.shop.depositReturning", "{{amount}} going back to the buyer", { amount })}</>
}

const PiecesSection = ({ enquiry }: { enquiry: PartnerEnquiry }) => {
  const { t } = useTranslation()
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">{t("enquiries.pieces.title", "What they want")}</Heading>
      </div>
      <EnquiryPieces enquiry={enquiry} />
    </Container>
  )
}

/**
 * Who JYT asked to quote, and whether each has answered (2026-12-20). Before
 * anyone quotes, "We have asked 1 supplier" alone doesn't say who.
 */
const InvitedSuppliers = ({ enquiry }: { enquiry: PartnerEnquiry }) => {
  const { t } = useTranslation()
  const suppliers = enquiry.suppliers ?? []
  if (!suppliers.length) return null

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">
          {t("enquiries.suppliersAsked", "Suppliers asked")}
        </Heading>
      </div>
      {suppliers.map((s) => (
        <div
          key={s.id}
          className="flex items-center justify-between gap-x-4 px-6 py-3"
        >
          <Text size="small" className="min-w-0 break-words">
            {s.supplier_partner?.name ?? "Supplier"}
          </Text>
          <InvitedSupplierBadge status={s.status} />
        </div>
      ))}
    </Container>
  )
}

const BuyerQuotes = ({ enquiry }: { enquiry: PartnerEnquiry }) => {
  const { t } = useTranslation()
  const quotes = enquiry.quotes ?? []
  const best = bestLandedQuote(quotes)
  const invited = enquiry.suppliers?.length ?? 0

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">
          {t("enquiries.quotesForYou", "Quotes for you")}
        </Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {quotes.length
            ? "Prices are delivered to you, freight included. Each quote shows its GST and the total you pay. Accept one to pay for it."
            : invited
              ? `We have asked ${invited === 1 ? "1 supplier" : `${invited} suppliers`}. Their quotes will show here.`
              : "Quotes from suppliers will show here."}
        </Text>
      </div>
      {quotes.map((q) => (
        <EnquiryQuoteCard
          key={q.id}
          enquiryId={enquiry.id}
          quote={q}
          isBest={
            quotes.length > 1 && best.kind === "best" && best.quote_id === q.id
          }
        />
      ))}
    </Container>
  )
}

const SupplierActions = ({ enquiry }: { enquiry: PartnerEnquiry }) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const decline = useDeclinePartnerEnquiry(enquiry.id)
  const mine = mySupplierRow(enquiry)
  const open = enquiry.status === "open"
  const canQuote = open && !!mine && mine.status !== "declined"
  const canDecline = open && mine?.status === "invited"

  const handleDecline = async () => {
    const confirmed = await prompt({
      title: t("enquiries.decline.title", "Decline this buying request?"),
      description: enquiry.from_shop && enquiry.wants_jyt_help
        ? t(
            "enquiries.decline.shopHelpDescription",
            "JYT then looks for another maker for this buyer. You cannot quote on it after declining."
          )
        : enquiry.from_shop
        ? t(
            "enquiries.decline.shopDescription",
            "The buyer is told, and gets their deposit back. You cannot quote on it after declining."
          )
        : t(
            "enquiries.decline.description",
            "We will tell JYT you are not quoting for this. You cannot quote on it after declining."
          ),
      confirmText: t("enquiries.decline.confirm", "Decline"),
      cancelText: t("actions.cancel", "Cancel"),
      variant: "danger",
    })
    if (!confirmed) return
    try {
      await decline.mutateAsync()
      toast.success(t("enquiries.decline.success", "Buying request declined."))
    } catch (e: any) {
      toast.error(
        e?.message ?? t("enquiries.decline.error", "Could not decline.")
      )
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-center gap-2 px-6 py-4">
        <Heading level="h2">{t("enquiries.yourReply", "Your reply")}</Heading>
        {mine ? <SupplierRowBadge status={mine.status} /> : null}
      </div>
      <div className="flex flex-col gap-y-3 px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          {!open
            ? "This buying request is no longer open."
            : mine?.status === "declined"
              ? "You declined this buying request."
              : mine?.status === "quoted"
                ? "You have sent a quote. You can send a new one if your prices change."
                : enquiry.from_shop
                  ? "Send your price. The buyer gets it by email, and accepts and pays you from there."
                  : "Quote from your own store at your trade prices. The producer sees your quote next to others and pays for the one they choose."}
        </Text>
        <div className="flex flex-col gap-2 sm:flex-row">
          {mine?.quote_id ? (
            <Button
              size="small"
              variant="secondary"
              className="w-full sm:w-auto"
              asChild
            >
              <Link to={`/orders/quotes/${mine.quote_id}`}>
                {t("enquiries.viewMyQuote", "View my quote")}
              </Link>
            </Button>
          ) : null}
          {canQuote ? (
            <Button size="small" className="w-full sm:w-auto" asChild>
              <Link to={quoteCreatePathForEnquiry(enquiry.id)}>
                {mine?.status === "quoted"
                  ? t("enquiries.makeNewQuote", "Make a new quote")
                  : t("enquiries.makeQuote", "Make a quote")}
              </Link>
            </Button>
          ) : null}
          {canDecline ? (
            <Button
              size="small"
              variant="secondary"
              className="w-full sm:w-auto"
              isLoading={decline.isPending}
              onClick={handleDecline}
            >
              {t("enquiries.decline.action", "Decline")}
            </Button>
          ) : null}
        </div>
      </div>
    </Container>
  )
}
