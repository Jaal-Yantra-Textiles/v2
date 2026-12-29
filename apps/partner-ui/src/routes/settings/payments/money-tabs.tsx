import { Badge, Button, Container, Heading, Text } from "@medusajs/ui"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { ListSkeleton } from "../../../components/common/skeleton"
import { usePartnerCredits, usePartnerFees, type PartnerFee } from "../../../hooks/api/partner-money-ledger"
import { feeParts, openCreditTotals } from "../../../lib/partner-money-ledger"
import { money } from "../../../lib/payment-submission-money"

const PAGE = 20

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })

/** Heading and one figure; then the rows, or one line saying why there are none. */
const Ledger = ({
  heading,
  text,
  figure,
  loading,
  note,
  onRetry,
  children,
}: {
  heading: string
  text: string
  figure?: string | null
  loading?: boolean
  note?: string | null
  onRetry?: () => void
  children?: ReactNode
}) => {
  const { t } = useTranslation()
  return (
    <Container className="divide-y p-0">
      <div className="flex items-start justify-between gap-x-6 px-6 py-4">
        <div>
          <Heading level="h2">{heading}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {text}
          </Text>
        </div>
        {figure ? (
          <Text weight="plus" className="shrink-0 text-right">
            {figure}
          </Text>
        ) : null}
      </div>
      {loading ? (
        <ListSkeleton rows={4} amount />
      ) : note ? (
        <div className="flex items-center justify-between gap-x-4 px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            {note}
          </Text>
          {onRetry ? (
            <Button size="small" variant="secondary" onClick={onRetry}>
              {t("partner.payments.ledger.retry")}
            </Button>
          ) : null}
        </div>
      ) : (
        children
      )}
    </Container>
  )
}

const Row = ({
  title,
  detail,
  amount,
  badge,
  struck,
}: {
  title: ReactNode
  detail?: ReactNode
  amount: string
  badge?: ReactNode
  /** Not owed any more. */
  struck?: boolean
}) => (
  <div className="flex items-start justify-between gap-x-4 px-6 py-4">
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <Text size="small" leading="compact" weight="plus">
          {title}
        </Text>
        {badge}
      </div>
      {detail ? (
        <Text size="small" className="text-ui-fg-subtle break-words">
          {detail}
        </Text>
      ) : null}
    </div>
    <Text size="small" leading="compact" className={struck ? "text-ui-fg-muted shrink-0 line-through" : "shrink-0"}>
      {amount}
    </Text>
  </div>
)

const CREDIT_COLOR = { Open: "blue", Applied: "green", Cancelled: "grey" } as const

/** Money already with the partner that comes off a later payout. Read only: JYT records and applies it. */
export const CreditsTab = () => {
  const { t } = useTranslation()
  const { data, isPending, isError, refetch } = usePartnerCredits()
  const credits = [...(data?.credits ?? [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  const totals = openCreditTotals(credits)

  return (
    <Ledger
      heading={t("partner.payments.credits.heading")}
      text={t("partner.payments.credits.text")}
      figure={totals.length ? totals.map((x) => money(x.amount, x.currency)).join(" + ") : null}
      loading={isPending}
      note={
        isError ? t("partner.payments.ledger.error") : credits.length === 0 ? t("partner.payments.credits.empty") : null
      }
      onRetry={isError ? () => void refetch() : undefined}
    >
      {credits.map((c) => (
        <Row
          key={c.id}
          title={c.reason || t("partner.payments.credits.noReason")}
          detail={day(c.created_at)}
          amount={money(c.amount, c.currency_code)}
          struck={c.status === "Cancelled"}
          badge={
            <Badge size="2xsmall" color={CREDIT_COLOR[c.status]}>
              {t(`partner.payments.credits.status.${c.status}`)}
            </Badge>
          }
        />
      ))}
    </Ledger>
  )
}

const FEE_COLOR = { accrued: "blue", invoiced: "green", waived: "grey", reversed: "grey" } as const

/** Commission and payment fees, one row per order. Read only. */
export const FeesTab = ({ partnerId }: { partnerId?: string | null }) => {
  const { t } = useTranslation()
  const [page, setPage] = useState(0)
  const { data, isPending, isError, isPlaceholderData, refetch } = usePartnerFees(partnerId, { limit: PAGE, offset: page * PAGE })
  const fees = data?.fees ?? []
  // The server's own totals: waived and reversed fees are already left out.
  const totals = Object.entries(data?.summary.by_currency ?? {}).filter(([, x]) => x.net_amount > 0)

  const parts = (fee: PartnerFee) =>
    feeParts(fee)
      .map((p) =>
        [t(`partner.payments.fees.part.${p.kind}`), p.rate, money(p.amount, fee.currency_code)].filter(Boolean).join(" ")
      )
      .concat(
        fee.shipping_amount != null && Number(fee.shipping_amount) > 0
          ? [`${t("partner.payments.fees.part.shipping")} ${money(fee.shipping_amount, fee.shipping_currency_code ?? fee.currency_code)}`]
          : []
      )
      .join(" · ")

  return (
    <Ledger
      heading={t("partner.payments.fees.heading")}
      text={t("partner.payments.fees.text")}
      figure={totals.length ? totals.map(([c, x]) => money(x.net_amount, c)).join(" + ") : null}
      loading={isPending}
      note={
        isError ? t("partner.payments.ledger.error") : data?.count === 0 ? t("partner.payments.fees.empty") : null
      }
      onRetry={isError ? () => void refetch() : undefined}
    >
      {fees.map((fee) => (
        <Row
          key={fee.id}
          title={
            <Link to={`/orders/${fee.order_id}`} className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover">
              {t("partner.payments.fees.order", {
                date: day(fee.accrued_at ?? fee.created_at),
                total: money(fee.order_total, fee.currency_code),
              })}
            </Link>
          }
          detail={parts(fee)}
          amount={money(fee.fee_amount, fee.currency_code)}
          struck={fee.status === "waived" || fee.status === "reversed"}
          badge={
            <Badge size="2xsmall" color={FEE_COLOR[fee.status]}>
              {t(`partner.payments.fees.status.${fee.status}`)}
            </Badge>
          }
        />
      ))}
      {data && data.count > PAGE ? (
        <div className="flex items-center justify-between px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.payments.ledger.range", {
              from: data.offset + 1,
              to: data.offset + fees.length,
              count: data.count,
            })}
          </Text>
          <div className="flex gap-x-2">
            <Button size="small" variant="secondary" disabled={page === 0 || isPlaceholderData} onClick={() => setPage(page - 1)}>
              {t("partner.payments.ledger.prev")}
            </Button>
            <Button
              size="small"
              variant="secondary"
              disabled={isPlaceholderData || (page + 1) * PAGE >= data.count}
              onClick={() => setPage(page + 1)}
            >
              {t("partner.payments.ledger.next")}
            </Button>
          </div>
        </div>
      ) : null}
    </Ledger>
  )
}
