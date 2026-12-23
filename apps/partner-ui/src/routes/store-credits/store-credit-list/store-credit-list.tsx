import { XCircle } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Table, Text, Tooltip, toast, usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { ActionMenu } from "../../../components/common/action-menu"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useStoreCredits, useVoidStoreCredit } from "../../../hooks/api/store-credits"
import { useDate } from "../../../hooks/use-date"
import {
  canVoidCredit,
  creditMoney,
  creditStatusColor,
  creditUsed,
  storeCreditTotals,
  type StoreCredit,
  type StoreCreditStatus,
} from "../../../lib/store-credit"
import { useExtension } from "../../../providers/extension-provider"
import { NetworkCreditSettingSection } from "./network-credit-setting-section"

/**
 * Store credit: what this partner gave customers to spend in their own store,
 * what is left of each, and the switch for accepting JYT's credit.
 *
 * Everything shown comes from the server: what is left is the ledger balance,
 * the status is worked out there. This screen only adds up the rows.
 */
export const StoreCreditList = () => {
  const { t } = useTranslation()
  const { getWidgets } = useExtension()
  const { data, isPending, isError } = useStoreCredits()

  const credits = data?.store_credits ?? []
  const count = data?.count ?? 0
  const totals = storeCreditTotals(credits)

  return (
    <SingleColumnPage
      widgets={{
        before: getWidgets("store-credit.list.before" as any),
        after: getWidgets("store-credit.list.after" as any),
      }}
    >
      <Container className="divide-y p-0">
        <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Heading>{t("storeCredits.domain")}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {t("storeCredits.subtitle")}
            </Text>
          </div>
          <Button size="small" variant="secondary" asChild className="shrink-0 self-start">
            <Link to="give">{t("storeCredits.give")}</Link>
          </Button>
        </div>

        {isPending ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">
              {t("storeCredits.loading")}
            </Text>
          </div>
        ) : isError ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-error">
              {t("storeCredits.loadError")}
            </Text>
          </div>
        ) : !credits.length ? (
          <div className="flex flex-col items-start gap-y-2 px-6 py-8">
            <Text size="small" weight="plus">
              {t("storeCredits.empty.heading")}
            </Text>
            <Text size="small" className="text-ui-fg-subtle max-w-[640px]">
              {t("storeCredits.empty.line1")}
            </Text>
            <Text size="small" className="text-ui-fg-subtle max-w-[640px]">
              {t("storeCredits.empty.line2")}
            </Text>
            <Button size="small" asChild className="mt-2">
              <Link to="give">{t("storeCredits.give")}</Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 divide-x">
              <Total label={t("storeCredits.totals.given")} value={creditMoney(totals.given)} />
              <Total
                label={t("storeCredits.totals.left")}
                value={creditMoney(totals.left)}
                hint={t("storeCredits.totals.leftHint", { count: totals.active })}
              />
              <Total label={t("storeCredits.totals.used")} value={creditMoney(totals.used)} />
            </div>
            {count > credits.length ? (
              <div className="px-6 py-2">
                <Text size="xsmall" className="text-ui-fg-muted">
                  {t("storeCredits.totals.partial", { shown: credits.length, count })}
                </Text>
              </div>
            ) : null}

            {/* Phone: one card per credit. A seven-column table does not fit 390px. */}
            <div className="divide-y md:hidden">
              {credits.map((c) => (
                <CreditCard key={c.id} credit={c} />
              ))}
            </div>

            <div className="hidden md:block">
              <Table>
                <Table.Header className="border-t-0">
                  <Table.Row>
                    <Table.HeaderCell>{t("storeCredits.columns.customer")}</Table.HeaderCell>
                    <Table.HeaderCell className="text-right">{t("storeCredits.columns.given")}</Table.HeaderCell>
                    <Table.HeaderCell className="text-right">{t("storeCredits.columns.left")}</Table.HeaderCell>
                    <Table.HeaderCell>{t("storeCredits.columns.status")}</Table.HeaderCell>
                    <Table.HeaderCell>{t("storeCredits.columns.expires")}</Table.HeaderCell>
                    <Table.HeaderCell>{t("storeCredits.columns.note")}</Table.HeaderCell>
                    <Table.HeaderCell>{t("storeCredits.columns.date")}</Table.HeaderCell>
                    <Table.HeaderCell className="w-[52px]" />
                  </Table.Row>
                </Table.Header>
                <Table.Body className="border-b-0">
                  {credits.map((c) => (
                    <CreditRow key={c.id} credit={c} />
                  ))}
                </Table.Body>
              </Table>
            </div>
          </>
        )}
      </Container>

      <NetworkCreditSettingSection />
    </SingleColumnPage>
  )
}

const Total = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div className="flex min-w-0 flex-col gap-y-0.5 px-4 py-3 sm:px-6">
    <Text size="xsmall" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="large" weight="plus" className="truncate tabular-nums">
      {value}
    </Text>
    {hint ? (
      <Text size="xsmall" className="text-ui-fg-muted truncate">
        {hint}
      </Text>
    ) : null}
  </div>
)

const useStatusLabel = () => {
  const { t } = useTranslation()
  const labels: Record<StoreCreditStatus, string> = {
    active: t("storeCredits.status.active"),
    spent: t("storeCredits.status.spent"),
    expired: t("storeCredits.status.expired"),
    voided: t("storeCredits.status.voided"),
  }
  return (status: StoreCreditStatus) => labels[status] ?? status
}

/** Cancel what is left of one credit, after the partner reads what that means. */
const useVoidCredit = (credit: StoreCredit) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { mutateAsync } = useVoidStoreCredit()

  return async () => {
    const money = (n: number) => creditMoney(n, credit.currency_code)
    const left = money(credit.remaining)
    const confirmed = await prompt({
      title: t("storeCredits.void.title"),
      description: t("storeCredits.void.description", {
        left,
        given: money(credit.amount),
        used: money(creditUsed(credit)),
        email: credit.customer_email,
      }),
      confirmText: t("storeCredits.void.confirm", { left }),
      cancelText: t("storeCredits.void.keep"),
    })
    if (!confirmed) return
    await mutateAsync(
      { id: credit.id },
      {
        onSuccess: (out) => {
          // The server's own figure: what it actually cancelled.
          if (out.already_voided) return void toast.info(t("storeCredits.void.already"))
          toast.success(
            t("storeCredits.void.success", { amount: money(out.cancelled_amount), email: credit.customer_email })
          )
        },
        onError: (e) => toast.error(e.message || t("storeCredits.void.error")),
      }
    ).catch(() => undefined)
  }
}

const VoidMenu = ({ credit }: { credit: StoreCredit }) => {
  const { t } = useTranslation()
  const onVoid = useVoidCredit(credit)
  if (!canVoidCredit(credit)) return null
  return (
    <ActionMenu
      groups={[{ actions: [{ icon: <XCircle />, label: t("storeCredits.void.action"), onClick: onVoid }] }]}
    />
  )
}

const EmailNotSent = ({ credit }: { credit: StoreCredit }) => {
  const { t } = useTranslation()
  if (credit.email_sent_at) return null
  return (
    <Tooltip content={t("storeCredits.emailNotSentHint")}>
      <Text size="xsmall" className="text-ui-fg-muted w-fit cursor-default underline decoration-dotted">
        {t("storeCredits.emailNotSent")}
      </Text>
    </Tooltip>
  )
}

const CreditRow = ({ credit }: { credit: StoreCredit }) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const statusLabel = useStatusLabel()
  const money = (n: number) => creditMoney(n, credit.currency_code)

  return (
    <Table.Row>
      <Table.Cell className="max-w-[240px]">
        <div className="flex min-w-0 flex-col py-2">
          <Text size="small" className="truncate" title={credit.customer_email}>
            {credit.customer_email}
          </Text>
          <EmailNotSent credit={credit} />
        </div>
      </Table.Cell>
      <Table.Cell className="text-right tabular-nums">{money(credit.amount)}</Table.Cell>
      <Table.Cell className="text-right tabular-nums">{money(credit.remaining)}</Table.Cell>
      <Table.Cell>
        <Badge size="2xsmall" color={creditStatusColor(credit.status)}>
          {statusLabel(credit.status)}
        </Badge>
      </Table.Cell>
      <Table.Cell className="whitespace-nowrap">
        {credit.expires_at ? (
          getFullDate({ date: credit.expires_at })
        ) : (
          <span className="text-ui-fg-muted">{t("storeCredits.noExpiry")}</span>
        )}
      </Table.Cell>
      <Table.Cell className="max-w-[220px]">
        {credit.note ? (
          <span className="block truncate" title={credit.note}>
            {credit.note}
          </span>
        ) : (
          <span className="text-ui-fg-muted">-</span>
        )}
      </Table.Cell>
      <Table.Cell className="whitespace-nowrap">
        {credit.created_at ? getFullDate({ date: credit.created_at }) : "-"}
      </Table.Cell>
      <Table.Cell className="text-right">
        <VoidMenu credit={credit} />
      </Table.Cell>
    </Table.Row>
  )
}

const CreditCard = ({ credit }: { credit: StoreCredit }) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const statusLabel = useStatusLabel()
  const money = (n: number) => creditMoney(n, credit.currency_code)

  return (
    <div className="flex flex-col gap-y-1.5 px-6 py-4">
      <div className="flex items-start justify-between gap-x-3">
        <Text size="small" weight="plus" className="min-w-0 break-all">
          {credit.customer_email}
        </Text>
        <div className="flex shrink-0 items-center gap-x-2">
          <Badge size="2xsmall" color={creditStatusColor(credit.status)}>
            {statusLabel(credit.status)}
          </Badge>
          <VoidMenu credit={credit} />
        </div>
      </div>
      <Text size="small" className="tabular-nums">
        {t("storeCredits.leftOf", { left: money(credit.remaining), given: money(credit.amount) })}
      </Text>
      <Text size="small" className="text-ui-fg-subtle">
        {credit.created_at ? t("storeCredits.givenOn", { date: getFullDate({ date: credit.created_at }) }) : null}
        {credit.created_at ? " · " : null}
        {credit.expires_at
          ? t("storeCredits.expiresOn", { date: getFullDate({ date: credit.expires_at }) })
          : t("storeCredits.noExpiry")}
      </Text>
      {credit.note ? (
        <Text size="small" className="text-ui-fg-subtle break-words">
          {credit.note}
        </Text>
      ) : null}
      <EmailNotSent credit={credit} />
    </div>
  )
}
