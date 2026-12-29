import { CogSixTooth, Plus } from "@medusajs/icons"
import { Container, Heading, StatusBadge, Text } from "@medusajs/ui"
import type { ComponentProps } from "react"
import { useTranslation } from "react-i18next"

import { ActionMenu, type ActionGroup } from "../../../components/common/action-menu"
import { ListSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  usePartnerProviders,
  type PartnerPaymentMethod,
  type PartnerProvider,
  type PartnerProviderCategory,
  type PartnerProviderStatus,
} from "../../../hooks/api/partner-providers"
import { isServerNeedsUpdate } from "../../../lib/client/needs-update"
import { SOCIAL_NAMES, accountLine } from "./components/account-text"
import { useAccountActions } from "./components/use-account-actions"

/**
 * Settings → Providers. One row per kind of service: whose account the shop
 * runs on and whether it works. Accounts are added and changed in a drawer
 * from the row's menu. With two or more of a kind, each gets its own line.
 * A saved key is never shown, only its last four characters.
 */

const NAMES: Record<string, string> = {
  email: "Email",
  storage: "File storage",
  payment: "Payments",
  shipping: "Shipping",
  ai: "AI",
  social_login: "Social sign-in",
}

const STATUS: Record<PartnerProviderStatus, { color: ComponentProps<typeof StatusBadge>["color"]; label: string }> = {
  own: { color: "green", label: "Your own" },
  default: { color: "grey", label: "JYT default" },
  needs_attention: { color: "orange", label: "Needs attention" },
  not_set_up: { color: "red", label: "Not set up" },
  not_available: { color: "grey", label: "Not available yet" },
}

/** What runs when no account of the partner's own is in use. */
const useDefaultLine = () => {
  const { t } = useTranslation()
  return (row: PartnerProviderCategory): string => {
    const none = row.status === "not_set_up"
    switch (row.category) {
      case "email":
        return t("partner.providers.line.email", "Your shop's emails go out through JYT.")
      case "storage":
        return t("partner.providers.line.storage", "JYT stores your files. Your own storage isn't available yet.")
      case "payment":
        return none
          ? t("partner.providers.line.paymentNone", "Your shop can't take payments yet.")
          : t("partner.providers.line.payment", "Buyers pay through JYT's accounts.")
      case "shipping":
        return none
          ? t("partner.providers.line.shippingNone", "Add your Delhivery account to price and book parcels.")
          : t("partner.providers.line.shipping", "Parcels are booked on JYT's courier accounts.")
      case "ai":
        return row.jyt_provided?.on
          ? [row.jyt_provided.name, row.jyt_provided.note].filter(Boolean).join(" · ")
          : t("partner.providers.line.ai", "Your assistant uses JYT's standard model.")
      case "social_login":
        return none
          ? t("partner.providers.line.social", "Your buyers sign in with a code sent by email.")
          : (row.apps ?? [])
              .filter((a) => a.status !== "not_set_up")
              .map((a) =>
                a.status === "default"
                  ? t("partner.providers.line.socialJyt", "{{name}} through JYT", { name: SOCIAL_NAMES[a.provider] })
                  : t("partner.providers.line.socialOwn", "{{name}} on your account", { name: SOCIAL_NAMES[a.provider] })
              )
              .join(" · ")
      default:
        return ""
    }
  }
}

const Status = ({ status }: { status: PartnerProviderStatus }) => {
  const { t } = useTranslation()
  return (
    <StatusBadge color={STATUS[status].color} className="whitespace-nowrap">
      {t(`partner.providers.status.${status}`, STATUS[status].label)}
    </StatusBadge>
  )
}

/** One way buyers pay: whose account it is, and why it isn't taking real money. */
const PaymentMethodRow = ({ method, coveredByJyt }: { method: PartnerPaymentMethod; coveredByJyt: boolean }) => {
  const { t } = useTranslation()
  const own = method.owner === "own"
  const name = [method.name, method.mode === "test" ? t("partner.providers.shipping.modeTest", "Test") : null].filter(Boolean).join(" · ")
  const notes = {
    test: t("partner.providers.payment.test", "No real money is taken."),
    unfinished: coveredByJyt
      ? t("partner.providers.payment.unfinishedCovered", "Not finished. Buyers pay through JYT's.")
      : t("partner.providers.payment.unfinished", "Not finished. Buyers can't use it."),
    not_at_checkout: t("partner.providers.payment.notAtCheckout", "Not switched on at your checkout."),
    no_answer: t("partner.providers.payment.noAnswer", "JYT isn't answering right now."),
  }
  const note = method.reason ? String(notes[method.reason]) : null
  return (
    <div className="flex items-center justify-between gap-x-4 py-3 pl-6 pr-6 md:pl-10" data-testid={`payment-method-${method.provider}-${method.owner}`}>
      <div className="flex min-w-0 flex-col">
        <Text size="small" className="text-ui-fg-base break-words">
          {name}
        </Text>
        {note ? (
          <Text size="xsmall" className="text-ui-fg-subtle">
            {note}
          </Text>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-x-2">
        <StatusBadge color={method.reason ? "orange" : own ? "green" : "grey"} className="whitespace-nowrap">
          {own ? t("partner.providers.status.own", "Your own") : t("partner.providers.payment.jyt", "JYT")}
        </StatusBadge>
        <div className="w-7" aria-hidden />
      </div>
    </div>
  )
}

const CategoryRow = ({ row, accounts }: { row: PartnerProviderCategory; accounts: PartnerProvider[] }) => {
  const { t } = useTranslation()
  const defaultLine = useDefaultLine()
  const accountActions = useAccountActions()

  const inUse = accounts.find((a) => a.id === row.provider_id)
  // Google and Facebook work side by side: each has its own account in use.
  const app = (a: PartnerProvider) => row.apps?.find((x) => x.provider === a.provider)
  const isInUse = (a: PartnerProvider) => (row.apps ? app(a)?.provider_id === a.id : a.id === inUse?.id)
  const several = accounts.length > 1
  const status: PartnerProviderStatus = row.status ?? (row.mode === "own" ? "own" : "default")

  const actionsFor = (account: PartnerProvider) =>
    accountActions(account, {
      inUse: isInUse(account),
      next: accounts.find(
        (a) => a.id !== account.id && a.status === "active" && (!row.apps || a.provider === account.provider)
      ),
      jytDefault: row.apps ? !!app(account)?.jyt_default : row.jyt_default !== false,
    })

  const paymentAccounts = row.category === "payment" ? (row.accounts ?? []) : []
  const methods = row.category === "payment" ? (row.methods ?? []) : []
  const line = methods.length
    ? methods.some((m) => m.ready && m.mode !== "test")
      ? t("partner.providers.line.paymentMethods", "How your buyers pay.")
      : methods.some((m) => m.ready)
        ? t("partner.providers.line.paymentTestOnly", "Test only. No real money is taken yet.")
        : t("partner.providers.line.paymentNone", "Your shop can't take payments yet.")
    : paymentAccounts.length
    ? paymentAccounts
        .map((a) =>
          a.ready
            ? [a.name, a.mode === "test" ? t("partner.providers.shipping.modeTest", "Test") : null].filter(Boolean).join(" · ")
            : t("partner.providers.line.paymentUnfinished", "{{name}} isn't finished", { name: a.name })
        )
        .join(", ")
    : inUse && !row.apps
      ? accountLine(inUse, t)
      : defaultLine(row)

  const groups: ActionGroup[] = []
  if (row.category === "payment") {
    groups.push({
      actions: [
        {
          icon: <CogSixTooth />,
          label: t("partner.providers.actions.managePayments", "Manage payment accounts"),
          to: "/settings/payment-providers",
        },
      ],
    })
  } else if (row.can_own) {
    // A server that is not updated yet (no status) keeps one account each.
    if (row.status || !accounts.length) {
      groups.push({
        actions: [{ icon: <Plus />, label: t("partner.providers.actions.add", "Add account"), to: `${row.category}/add` }],
      })
    }
    if (accounts.length === 1) groups.push(...actionsFor(accounts[0]))
  }

  const problem = status === "needs_attention" ? inUse?.last_check?.message : null

  return (
    <div data-testid={`provider-category-${row.category}`}>
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <div className="flex min-w-0 flex-col">
          <Text size="small" weight="plus" className="text-ui-fg-base">
            {t(`partner.providers.categories.${row.category}`, NAMES[row.category] ?? row.category)}
          </Text>
          <Text size="small" className="text-ui-fg-subtle break-words">
            {String(line)}
          </Text>
          {problem ? (
            <Text size="small" className="text-ui-fg-error">
              {problem}
            </Text>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-x-2">
          {/* Each way to pay says whose it is, below. */}
          {methods.length ? null : <Status status={status} />}
          {/* Keeps the badges in one line where a row has no menu. */}
          {groups.length ? <ActionMenu groups={groups} /> : <div className="w-7" aria-hidden />}
        </div>
      </div>
      {methods.length ? (
        <div className="bg-ui-bg-subtle divide-y border-t">
          {methods.map((m) => (
            <PaymentMethodRow
              key={[m.provider, m.owner, m.mode, m.reason].join()}
              method={m}
              coveredByJyt={methods.some((o) => o.provider === m.provider && o.owner === "jyt" && o.ready)}
            />
          ))}
        </div>
      ) : null}
      {several ? (
        <div className="bg-ui-bg-subtle divide-y border-t">
          {accounts.map((account) => (
            <div
              key={account.id}
              className="flex items-center justify-between gap-x-4 py-3 pl-6 pr-6 md:pl-10"
              data-testid={`provider-account-${account.id}`}
            >
              <div className="flex min-w-0 flex-col">
                <Text size="small" className="text-ui-fg-subtle break-words">
                  {accountLine(account, t)}
                </Text>
                {account.needs_attention && account.id !== inUse?.id && account.last_check ? (
                  <Text size="xsmall" className="text-ui-fg-error">
                    {account.last_check.message}
                  </Text>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-x-2">
                {isInUse(account) ? (
                  <Text size="xsmall" weight="plus" className="text-ui-fg-subtle whitespace-nowrap">
                    {t("partner.providers.inUse", "In use")}
                  </Text>
                ) : null}
                <ActionMenu groups={actionsFor(account)} />
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export const SettingsProviders = () => {
  const { t } = useTranslation()
  const { data, isPending, isError, error } = usePartnerProviders()
  const providers = data?.providers ?? []

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet>
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading>{t("partner.providers.heading", "Providers")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.providers.intro", "The services your shop runs on. Use JYT's, or add your own account.")}
          </Text>
        </div>
        {isPending ? (
          <ListSkeleton rows={6} />
        ) : isServerNeedsUpdate(error) ? null : isError ? (
          <Text size="small" className="text-ui-fg-error px-6 py-4">
            {t("partner.providers.loadFailed", "Couldn't load your providers. Please try again.")}
          </Text>
        ) : (
          (data?.categories ?? []).map((row) => (
            <CategoryRow key={row.category} row={row} accounts={providers.filter((p) => p.category === row.category)} />
          ))
        )}
      </Container>
    </SingleColumnPage>
  )
}
