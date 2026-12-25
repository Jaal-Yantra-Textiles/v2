import { Badge, Button, Container, Heading, Text, toast } from "@medusajs/ui"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { SingleColumnPage } from "../../../components/layout/pages"
import {
  DEDICATED_STATUS_QUERY_KEY,
  useDedicatedStatus,
  type DedicatedStatus,
  type ProviderMode,
} from "../../../hooks/api/dedicated"
import { jytFetch } from "../../../lib/client/client"
import { connectInstance, useInstanceState } from "../../../lib/client/instance"
import { queryClient } from "../../../lib/query-client"

/**
 * #343 — Settings → Dedicated server. Only for a partner whose shop runs on
 * its own server: the sidebar entry is hidden for everyone else, and this page
 * says so if opened directly.
 *
 * Top: the server (address, plan, whether this session is signed in to it,
 * and a sign-in button that runs the usual JYT sign-on). Below: per provider,
 * the partner's own account or JYT's default, as the instance reports it.
 */

type Status = Extract<DedicatedStatus, { dedicated: true }>

const Row = ({
  testId,
  label,
  detail,
  badge,
  action,
}: {
  testId: string
  label: string
  detail?: ReactNode
  badge?: ReactNode
  action?: ReactNode
}) => (
  <div className="flex items-center justify-between gap-x-4 px-6 py-4" data-testid={testId}>
    <div className="flex min-w-0 flex-col">
      <Text size="small" weight="plus" className="text-ui-fg-base">
        {label}
      </Text>
      {detail ? (
        <Text size="small" className="text-ui-fg-subtle break-all">
          {detail}
        </Text>
      ) : null}
    </div>
    <div className="flex shrink-0 items-center gap-x-2">
      {badge}
      {action}
    </div>
  </div>
)

const ModeBadge = ({ mode, viaJyt }: { mode: ProviderMode; viaJyt?: boolean }) => {
  const { t } = useTranslation()
  if (mode === "own") {
    return (
      <Badge color="green" size="2xsmall">
        {t("partner.dedicated.providers.mode.own")}
      </Badge>
    )
  }
  if (mode === "default") {
    return (
      <Badge color="grey" size="2xsmall">
        {viaJyt
          ? t("partner.dedicated.providers.mode.viaJyt")
          : t("partner.dedicated.providers.mode.default")}
      </Badge>
    )
  }
  return (
    <Badge color="orange" size="2xsmall">
      {t("partner.dedicated.providers.mode.notSet")}
    </Badge>
  )
}

const ManageLink = ({ to, label }: { to: string; label: string }) => (
  <Button size="small" variant="secondary" asChild>
    <Link to={to}>{label}</Link>
  </Button>
)

const ProviderRows = ({ status }: { status: Status }) => {
  const { t } = useTranslation()
  const { email, payments, files, couriers } = status.providers

  const paymentDetail = !payments.registered
    ? t("partner.dedicated.providers.payments.notRegistered")
    : payments.mode === "own"
      ? t("partner.dedicated.providers.payments.own", {
          mode:
            payments.payu_mode === "live"
              ? t("partner.dedicated.providers.payments.modeLive")
              : t("partner.dedicated.providers.payments.modeTest"),
        })
      : !payments.can_store_secrets
        ? t("partner.dedicated.providers.payments.noSecrets")
        : t("partner.dedicated.providers.payments.notSet")

  return (
    <>
      <Row
        testId="dedicated-provider-email"
        label={t("partner.dedicated.providers.email.label")}
        detail={
          email.mode === "own"
            ? t("partner.dedicated.providers.email.own", { label: email.label ?? "" })
            : t("partner.dedicated.providers.email.default")
        }
        badge={<ModeBadge mode={email.mode} />}
        action={<ManageLink to="/settings/providers" label={t("partner.dedicated.providers.manage")} />}
      />
      <Row
        testId="dedicated-provider-payments"
        label={t("partner.dedicated.providers.payments.label")}
        detail={paymentDetail}
        badge={<ModeBadge mode={payments.mode} />}
        action={
          payments.registered && payments.can_store_secrets ? (
            <ManageLink
              to="/settings/payment-providers"
              label={
                payments.mode === "own"
                  ? t("partner.dedicated.providers.manage")
                  : t("partner.dedicated.providers.payments.add")
              }
            />
          ) : null
        }
      />
      <Row
        testId="dedicated-provider-files"
        label={t("partner.dedicated.providers.files.label")}
        detail={
          files.folder
            ? t("partner.dedicated.providers.files.folder", { folder: files.folder })
            : t("partner.dedicated.providers.files.noFolder")
        }
        badge={<ModeBadge mode={files.mode} />}
      />
      <Row
        testId="dedicated-provider-couriers"
        label={t("partner.dedicated.providers.couriers.label")}
        detail={
          couriers.mode === "own"
            ? t("partner.dedicated.providers.couriers.own")
            : couriers.linked
            ? t("partner.dedicated.providers.couriers.linked")
            : t("partner.dedicated.providers.couriers.notLinked")
        }
        badge={<ModeBadge mode={couriers.mode} viaJyt />}
        action={<ManageLink to="/settings/providers" label={t("partner.dedicated.providers.manage")} />}
      />
    </>
  )
}

export const SettingsDedicated = () => {
  const { t } = useTranslation()
  const instance = useInstanceState()
  const connected = instance.status === "connected"
  const { data, isPending, isError } = useDedicatedStatus({ enabled: connected })
  const [signingIn, setSigningIn] = useState(false)

  if (instance.status === "none") {
    return (
      <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
        <Container className="px-6 py-4" data-testid="dedicated-none">
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.dedicated.notDedicated")}
          </Text>
        </Container>
      </SingleColumnPage>
    )
  }

  const onSignIn = async () => {
    setSigningIn(true)
    try {
      const next = await connectInstance(jytFetch as any)
      if (next.status === "connected") {
        await queryClient.invalidateQueries({ queryKey: DEDICATED_STATUS_QUERY_KEY })
      } else {
        toast.error(t("partner.dedicated.server.signInFailed"))
      }
    } finally {
      setSigningIn(false)
    }
  }

  const status = data && data.dedicated ? (data as Status) : null

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
      <Container className="divide-y p-0" data-testid="dedicated-server">
        <div className="px-6 py-4">
          <Heading level="h2">{t("partner.dedicated.heading")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.dedicated.subHeading")}
          </Text>
        </div>
        <Row testId="dedicated-address" label={t("partner.dedicated.server.address")} detail={instance.api_url} />
        <Row
          testId="dedicated-plan"
          label={t("partner.dedicated.server.plan")}
          detail={t("partner.dedicated.server.planValue")}
        />
        <Row
          testId="dedicated-session"
          label={t("partner.dedicated.server.session")}
          badge={
            connected ? (
              <Badge color="green" size="2xsmall">
                {t("partner.dedicated.server.signedIn")}
              </Badge>
            ) : (
              <Badge color="orange" size="2xsmall">
                {t("partner.dedicated.server.notSignedIn")}
              </Badge>
            )
          }
          action={
            connected ? null : (
              <Button size="small" variant="secondary" onClick={onSignIn} isLoading={signingIn}>
                {t("partner.dedicated.server.signIn")}
              </Button>
            )
          }
        />
      </Container>
      <Container className="divide-y p-0" data-testid="dedicated-providers">
        <div className="px-6 py-4">
          <Heading level="h2">{t("partner.dedicated.providers.heading")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.dedicated.providers.subHeading")}
          </Text>
        </div>
        {!connected ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">
              {t("partner.dedicated.providers.signInFirst")}
            </Text>
          </div>
        ) : isPending ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">
              {t("labels.loading")}
            </Text>
          </div>
        ) : isError || !status ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">
              {t("partner.dedicated.providers.loadFailed")}
            </Text>
          </div>
        ) : (
          <ProviderRows status={status} />
        )}
      </Container>
    </SingleColumnPage>
  )
}
