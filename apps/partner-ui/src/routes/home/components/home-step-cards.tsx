import {
  BuildingStorefront,
  CheckCircleSolid,
  CogSixTooth,
  CreditCard,
  CurrencyDollar,
  PencilSquare,
  Sparkles,
  TruckFast,
  Users,
} from "@medusajs/icons"
import { Badge, Heading, Text, clx } from "@medusajs/ui"
import { ReactNode, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { usePartnerAssignedTasks } from "../../../hooks/api/partner-assigned-tasks"
import { sdk } from "../../../lib/client"
import { queryClient } from "../../../lib/query-client"
import { ActionCard } from "./home-action-cards"

/**
 * Getting started and Quick settings in the same card look as the cards at
 * the top of Home: one card per step or setting, each with a small drawn
 * preview (plain shapes, never screenshots), what it is, one line, and the
 * button. Founder's ask, 2026-12-19.
 */

const Section = ({
  title,
  description,
  aside,
  children,
}: {
  title: string
  description: string
  aside?: ReactNode
  children: ReactNode
}) => (
  <div className="flex flex-col gap-y-3">
    <div className="flex items-end justify-between gap-x-3">
      <div>
        <Heading level="h3">{title}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {description}
        </Text>
      </div>
      {aside}
    </div>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>
  </div>
)

const Done = () => {
  const { t } = useTranslation()
  return (
    <Badge size="2xsmall" color="green">
      {t("partner.home.gettingStarted.done")}
    </Badge>
  )
}

// ─── Previews ────────────────────────────────────────────────────────────────

const Frame = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={clx("bg-ui-bg-base shadow-elevation-card-rest w-full max-w-[200px] rounded-lg p-3", className)}>
    {children}
  </div>
)

const Bar = ({ className }: { className?: string }) => (
  <div className={clx("bg-ui-bg-component h-1.5 rounded-full", className)} />
)

/** Your details: an avatar and two filled fields. */
const OnboardingPreview = () => (
  <Frame className="flex flex-col gap-y-2">
    <div className="flex items-center gap-x-2">
      <div className="bg-ui-fg-base h-6 w-6 rounded-full" />
      <div className="bg-ui-fg-base h-2 w-16 rounded-full" />
    </div>
    <div className="rounded-md border px-2 py-1.5">
      <Bar className="w-3/4" />
    </div>
    <div className="rounded-md border px-2 py-1.5">
      <Bar className="w-1/2" />
    </div>
  </Frame>
)

const WORKSPACE_TYPES = [
  { value: "seller", icon: BuildingStorefront },
  { value: "manufacturer", icon: PencilSquare },
  { value: "designer", icon: Sparkles },
  { value: "individual", icon: Users },
] as const

/** The four kinds of workspace, the partner's own one picked. */
const WorkspacePreview = ({ current }: { current?: string }) => (
  <div className="grid w-full max-w-[200px] grid-cols-2 gap-2">
    {WORKSPACE_TYPES.map(({ value, icon: Icon }) => (
      <div
        key={value}
        className={clx(
          "bg-ui-bg-base shadow-elevation-card-rest flex h-10 items-center justify-center rounded-md",
          current === value && "ring-ui-fg-interactive ring-2"
        )}
      >
        <Icon className={current === value ? "text-ui-fg-interactive" : "text-ui-fg-muted"} />
      </div>
    ))}
  </div>
)

/** A document with a tick: checked by a person at JYT. */
const VerifyPreview = ({ done }: { done: boolean }) => (
  <div className="relative">
    <Frame className="flex w-[120px] flex-col gap-y-1.5">
      <div className="bg-ui-fg-base h-2 w-12 rounded-full" />
      <Bar className="w-full" />
      <Bar className="w-5/6" />
      <Bar className="w-2/3" />
      <Bar className="w-3/4" />
    </Frame>
    <CheckCircleSolid
      className={clx(
        "bg-ui-bg-base absolute -bottom-2 -right-2 h-6 w-6 rounded-full",
        done ? "text-ui-tag-green-icon" : "text-ui-fg-disabled"
      )}
    />
  </div>
)

/** The storefront from the top card, sized for a step card. */
const MiniStorePreview = () => (
  <Frame className="p-2.5">
    <div className="mb-2 flex items-center gap-x-1.5">
      <div className="bg-ui-fg-base h-1.5 w-8 rounded-full" />
      <div className="bg-ui-bg-component h-1.5 w-5 rounded-full" />
    </div>
    <div className="grid grid-cols-3 gap-1.5">
      {["#E7E1D6", "#5B6E2E", "#2F3A4A", "#C9B8A3", "#8C5A3C", "#D9D4CC"].map((c) => (
        <div key={c} className="h-6 rounded" style={{ backgroundColor: c }} />
      ))}
    </div>
  </Frame>
)

/** A payment card next to a UPI pill. */
const PaymentPreview = () => (
  <div className="flex items-center gap-x-2">
    <div className="shadow-elevation-card-rest flex h-[60px] w-[96px] flex-col justify-between rounded-lg bg-[#2F3A4A] p-2">
      <div className="h-2.5 w-4 rounded-sm bg-[#C9B8A3]" />
      <div className="h-1.5 w-14 rounded-full bg-white/40" />
    </div>
    <div className="bg-ui-bg-base shadow-elevation-card-rest txt-compact-xsmall-plus text-ui-fg-subtle rounded-full px-2.5 py-1">
      UPI
    </div>
  </div>
)

/** From your workshop to the buyer: two stops on a dashed route. */
const ShippingPreview = () => (
  <Frame className="flex items-center gap-x-2">
    <div className="bg-ui-fg-base h-3 w-3 shrink-0 rounded-full" />
    <div className="border-ui-border-strong h-0 flex-1 border-t-2 border-dashed" />
    <TruckFast className="text-ui-fg-subtle shrink-0" />
    <div className="border-ui-border-strong h-0 flex-1 border-t-2 border-dashed" />
    <div className="border-ui-fg-base h-3 w-3 shrink-0 rounded-full border-2" />
  </Frame>
)

/** Two tax rates. */
const TaxPreview = () => (
  <Frame className="flex flex-col p-0">
    {[
      ["India", "5%"],
      ["GST", "12%"],
    ].map(([k, v]) => (
      <div key={k} className="flex items-center justify-between border-b px-3 py-2 last:border-b-0">
        <Text size="xsmall" className="font-mono">
          {k}
        </Text>
        <Text size="xsmall" className="text-ui-fg-muted">
          {v}
        </Text>
      </div>
    ))}
  </Frame>
)

/** Name / currency / location rows. */
const StoreSettingsPreview = () => (
  <Frame className="flex flex-col gap-y-2">
    {["w-16", "w-10", "w-12"].map((w) => (
      <div key={w} className="flex items-center justify-between">
        <Bar className="w-10" />
        <div className={clx("bg-ui-fg-subtle h-1.5 rounded-full", w)} />
      </div>
    ))}
  </Frame>
)

// ─── Getting started ─────────────────────────────────────────────────────────

export const GettingStartedCards = ({
  partnerId,
  verified,
  onboardingDone,
  hasStore,
  storesPending,
  currentWorkspaceType,
  onOpenOnboarding,
}: {
  partnerId?: string
  verified: boolean
  onboardingDone: boolean
  hasStore: boolean
  storesPending: boolean
  currentWorkspaceType?: string
  onOpenOnboarding: () => void
}) => {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)

  const setWorkspaceType = async (workspaceType: string) => {
    if (workspaceType === currentWorkspaceType) return
    setSaving(true)
    try {
      await sdk.client.fetch("/partners/update", {
        method: "PUT",
        body: { workspace_type: workspaceType },
      })
      queryClient.invalidateQueries({ queryKey: ["users", "me"] })
    } catch (e) {
      console.error("Failed to update workspace type", e)
    } finally {
      setSaving(false)
    }
  }

  const { tasks, count: tasksCount = 0 } = usePartnerAssignedTasks()
  const tasksPending = useMemo(
    () => (tasks || []).filter((task) => String(task.status || "") === "pending").length,
    [tasks]
  )
  const tasksTotal = tasksCount || (tasks || []).length

  const steps = [onboardingDone, !!currentWorkspaceType, verified, hasStore]
  const completed = steps.filter(Boolean).length
  // A start, not a fixture: once every step is done the section goes.
  if (completed === steps.length && !(hasStore && tasksTotal > 0)) return null

  const typeLabel = (value?: string) =>
    value === "seller"
      ? t("partner.home.gettingStarted.seller")
      : value === "individual"
        ? t("partner.home.gettingStarted.individual")
        : value === "designer"
          ? t("partner.home.gettingStarted.designer")
          : t("partner.home.gettingStarted.manufacturer")

  return (
    <div className="flex flex-col gap-y-2">
      {completed < steps.length && (
        <Section
          title={t("partner.home.gettingStarted.heading")}
          description={t("partner.home.gettingStarted.description")}
          aside={
            <Badge size="2xsmall" color="grey">
              {completed}/{steps.length}
            </Badge>
          }
        >
          <ActionCard
            compact
            preview={<OnboardingPreview />}
            eyebrow={t("partner.home.gettingStarted.stepN", { n: 1 })}
            title={t("partner.home.gettingStarted.onboardingLabel")}
            body={t("partner.home.gettingStarted.onboardingDescription")}
            badge={onboardingDone ? <Done /> : undefined}
            cta={
              !onboardingDone && partnerId
                ? { label: t("partner.home.gettingStarted.open"), onClick: onOpenOnboarding, primary: true }
                : undefined
            }
          />
          <ActionCard
            compact
            preview={<WorkspacePreview current={currentWorkspaceType} />}
            eyebrow={t("partner.home.gettingStarted.stepN", { n: 2 })}
            title={t("partner.home.gettingStarted.workspaceLabel")}
            body={currentWorkspaceType ? typeLabel(currentWorkspaceType) : t("partner.home.gettingStarted.workspacePick")}
            badge={currentWorkspaceType ? <Done /> : undefined}
            cta={currentWorkspaceType ? { label: t("partner.home.gettingStarted.change"), to: "/settings/onboarding" } : undefined}
            footer={
              currentWorkspaceType ? undefined : (
                <div className="grid grid-cols-2 gap-2">
                  {WORKSPACE_TYPES.map(({ value, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      disabled={saving}
                      onClick={() => setWorkspaceType(value)}
                      className="border-ui-border-base hover:shadow-elevation-card-hover focus-visible:shadow-borders-focus flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs outline-none disabled:opacity-60"
                    >
                      <Icon className="text-ui-fg-subtle h-3.5 w-3.5" />
                      {typeLabel(value)}
                    </button>
                  ))}
                </div>
              )
            }
          />
          <ActionCard
            compact
            preview={<VerifyPreview done={verified} />}
            eyebrow={t("partner.home.gettingStarted.stepN", { n: 3 })}
            title={t("partner.home.gettingStarted.verifyLabel")}
            body={t("partner.home.gettingStarted.verifyDescription")}
            badge={verified ? <Done /> : undefined}
            cta={!verified ? { label: t("partner.home.gettingStarted.upload"), to: "/verification", primary: true } : undefined}
          />
          <ActionCard
            compact
            preview={<MiniStorePreview />}
            eyebrow={t("partner.home.gettingStarted.stepN", { n: 4 })}
            title={t("partner.home.gettingStarted.storeLabel")}
            body={t("partner.home.gettingStarted.storeDescription")}
            badge={hasStore ? <Done /> : undefined}
            cta={
              !storesPending && !hasStore && partnerId
                ? { label: t("partner.home.gettingStarted.create"), to: "/create-store", primary: true }
                : undefined
            }
          />
        </Section>
      )}

      {hasStore && tasksTotal > 0 && (
        <div className="flex items-center justify-between px-1">
          <Text size="xsmall" className="text-ui-fg-subtle">
            {t("partner.home.gettingStarted.taskSummary", {
              count: tasksTotal,
              total: tasksTotal,
              pending: tasksPending,
            })}
          </Text>
          <Link to="/tasks" className="text-ui-fg-interactive text-xs">
            {t("partner.home.gettingStarted.viewTasks")}
          </Link>
        </div>
      )}
    </div>
  )
}

// ─── Quick settings ──────────────────────────────────────────────────────────

export const QuickSettingsCards = ({ hasStore }: { hasStore: boolean }) => {
  const { t } = useTranslation()
  const open = t("partner.home.quickSettings.open")
  const needsStore = t("partner.home.quickSettings.needsStore")
  const items = [
    {
      preview: <PaymentPreview />,
      icon: CreditCard,
      title: t("partner.home.quickSettings.paymentProviders"),
      body: t("partner.home.quickSettings.paymentProvidersDescription"),
      to: "/settings/payments",
    },
    {
      preview: <ShippingPreview />,
      icon: TruckFast,
      title: t("partner.home.quickSettings.shippingSetup"),
      body: t("partner.home.quickSettings.shippingSetupDescription"),
      to: "/settings/locations",
    },
    {
      preview: <TaxPreview />,
      icon: CurrencyDollar,
      title: t("partner.home.quickSettings.taxRegions"),
      body: t("partner.home.quickSettings.taxRegionsDescription"),
      to: "/settings/tax-regions",
    },
    {
      preview: <StoreSettingsPreview />,
      icon: CogSixTooth,
      title: t("partner.home.quickSettings.storeSettings"),
      body: t("partner.home.quickSettings.storeSettingsDescription"),
      to: "/settings/store",
    },
  ]

  return (
    <Section
      title={t("partner.home.quickSettings.heading")}
      description={t("partner.home.quickSettings.description")}
    >
      {items.map(({ preview, icon: Icon, title, body, to }) => (
        <ActionCard
          key={to}
          compact
          disabled={!hasStore}
          preview={preview}
          eyebrow={t("partner.home.quickSettings.eyebrow")}
          badge={<Icon className="text-ui-fg-muted" />}
          title={title}
          body={body}
          meta={hasStore ? undefined : needsStore}
          cta={{ label: open, to }}
        />
      ))}
    </Section>
  )
}
