import { Badge, Button, Checkbox, Container, FocusModal, Heading, Text, clx, toast } from "@medusajs/ui"
import { Outlet, useNavigate } from "react-router-dom"
import {
  Adjustments,
  ArrowPath,
  BuildingStorefront,
  CogSixTooth,
  CreditCard,
  CurrencyDollar,
  PencilSquare,
  Plus,
  ShoppingBag,
  Sparkles,
  TruckFast,
  Users,
} from "@medusajs/icons"
import { Link } from "react-router-dom"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { usePartnerAssignedTasks } from "../../hooks/api/partner-assigned-tasks"
import { usePartnerStores } from "../../hooks/api/partner-stores"
import { useMe } from "../../hooks/api/users"
import { WhatsNewCarousel } from "./whats-new/whats-new-carousel"
import { useDiscoverProducts, useCopyProduct, DiscoverProduct } from "../../hooks/api/discover"
import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { resolveWorkspaceType } from "../../lib/workspace-type"
import {
  HOME_ZONE,
  usePartnerLayoutConfiguration,
} from "../../hooks/api/layout-preferences"
import { LayoutCustomizer } from "../../components/layout/main-layout/layout-customizer"
import { HomeActionCards } from "./components/home-action-cards"
import { HomeAssistantPanel, useHomeAssistantOpen } from "./components/home-assistant-panel"

// ─── Main ────────────────────────────────────────────────────────────────────

export const Home = () => {
  const { t } = useTranslation()
  const { user } = useMe()
  const partner = user?.partner
  const partnerId = user?.partner_id

  const navigate = useNavigate()
  const { stores, isPending: storesPending } = usePartnerStores()
  const store = stores?.[0]
  const hasStore = Boolean(store)

  const storageKey = useMemo(
    () => (partnerId ? `partner_onboarding_${partnerId}` : null),
    [partnerId]
  )

  // Track a render key so onboardingStatus re-evaluates after modal closes
  const [statusKey, setStatusKey] = useState(0)

  // #338/#958 — the durable "essentials captured" signal (name + persona from
  // the minimal gate), written to partner metadata so it survives across devices.
  const essentialsDone = Boolean(
    (partner?.metadata as any)?.onboarding_essentials_done
  )

  const onboardingStatus = useMemo(() => {
    if (!partnerId || !storageKey)
      return { completed: false, skipped: false, essentials_done: false }
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw)
        return { completed: false, skipped: false, essentials_done: false }
      const parsed = JSON.parse(raw)
      return {
        completed: Boolean(parsed?.completed),
        skipped: Boolean(parsed?.skipped),
        essentials_done: Boolean(parsed?.essentials_done),
      }
    } catch {
      return { completed: false, skipped: false, essentials_done: false }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerId, storageKey, statusKey])

  useEffect(() => {
    if (!partnerId || !storageKey || partner?.is_verified) return
    // Minimal gate already satisfied (durable server flag) — don't re-trap;
    // the rest of onboarding is progressive via the home checklist.
    if (essentialsDone) return
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) {
        navigate("/onboarding", { replace: true })
        return
      }
      const parsed = JSON.parse(raw)
      if (!parsed?.completed && !parsed?.skipped && !parsed?.essentials_done) {
        navigate("/onboarding", { replace: true })
      }
    } catch {
      navigate("/onboarding", { replace: true })
    }
  }, [partner?.is_verified, essentialsDone, partnerId, storageKey, navigate])

  const verified = Boolean(partner?.is_verified)
  const onboardingDone = Boolean(
    onboardingStatus.completed ||
      onboardingStatus.skipped ||
      onboardingStatus.essentials_done ||
      essentialsDone
  )
  // #2061 — the typed column, not the legacy `metadata.use_type` blob.
  const currentWorkspaceType = resolveWorkspaceType(partner) as string | undefined

  // #338 — composable dashboard sections. Each card is a widget in the "home"
  // zone; the partner can hide/reorder them via the LayoutCustomizer. `span: 2`
  // makes a section full-width in the 2-col grid; the grid reflows on reorder.
  const { personal_configuration } = usePartnerLayoutConfiguration(HOME_ZONE)
  const homeWidgets = personal_configuration?.configuration?.widgets ?? {}
  const [editLayout, setEditLayout] = useState(false)
  const [assistantOpen, setAssistantOpen] = useHomeAssistantOpen()

  const sections = useMemo(
    () => [
      {
        id: "getting-started",
        label: t("partner.home.gettingStarted.heading"),
        span: 1,
        node: (
          <GettingStartedCard
            partnerId={partnerId}
            partner={partner}
            verified={verified}
            onboardingDone={onboardingDone}
            hasStore={hasStore}
            storesPending={storesPending}
            currentWorkspaceType={currentWorkspaceType}
            onOpenOnboarding={() => navigate("/onboarding")}
          />
        ),
      },
      {
        id: "quick-settings",
        label: t("partner.home.quickSettings.heading"),
        span: 1,
        node: <QuickSettingsCard hasStore={hasStore} storeId={store?.id} />,
      },
      // Discover only has content once the partner has a store.
      ...(hasStore
        ? [
            {
              id: "discover",
              label: t("partner.home.discover.title"),
              span: 2,
              node: <DiscoverSection />,
            },
          ]
        : []),
    ],
    [
      partnerId,
      partner,
      verified,
      onboardingDone,
      hasStore,
      storesPending,
      currentWorkspaceType,
      store?.id,
      navigate,
      t,
    ]
  )

  const visibleSections = useMemo(() => {
    return sections
      .map((s, index) => ({ s, index }))
      .filter(({ s }) => !(homeWidgets[s.id]?.hidden ?? false))
      .sort((a, b) => {
        const oa = homeWidgets[a.s.id]?.order ?? a.index
        const ob = homeWidgets[b.s.id]?.order ?? b.index
        return oa - ob
      })
      .map(({ s }) => s)
  }, [sections, homeWidgets])

  return (
    <div className="flex items-start gap-x-4">
    <div className="flex min-w-0 flex-1 flex-col gap-y-3">
      {/* The big "what do you want to do" cards, then everything else. */}
      <div className="pt-4">
        <HomeActionCards name={store?.name || partner?.name} hasStore={hasStore} />
      </div>

      {/* Header */}
      <div className="flex items-center justify-between pt-4">
        <Heading level="h2">{t("partner.home.dashboard")}</Heading>
        <div className="flex items-center gap-x-2">
          {!assistantOpen && (
            <Button
              size="small"
              variant="secondary"
              className="hidden xl:inline-flex"
              onClick={() => setAssistantOpen(true)}
            >
              <Sparkles className="mr-1" />
              Assistant
            </Button>
          )}
          <Button
            size="small"
            variant="secondary"
            onClick={() => setEditLayout((v) => !v)}
          >
            <Adjustments className="mr-1" />
            {t("partner.home.customizeDashboard")}
          </Button>
        </div>
      </div>

      {/* What's new — dashboard changelog carousel (#342) */}
      <WhatsNewCarousel />

      {editLayout ? (
        <Container className="p-4">
          <LayoutCustomizer
            zone={HOME_ZONE}
            items={sections.map((s) => ({ id: s.id, label: s.label }))}
            widgets={homeWidgets}
            preset={{}}
            onClose={() => setEditLayout(false)}
          />
        </Container>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visibleSections.map((s) => (
            <div key={s.id} className={clx(s.span === 2 && "lg:col-span-2")}>
              {s.node}
            </div>
          ))}
        </div>
      )}

      <Outlet context={{ onOnboardingClose: () => setStatusKey((k) => k + 1) }} />
    </div>
    {assistantOpen && <HomeAssistantPanel onClose={() => setAssistantOpen(false)} />}
    </div>
  )
}

// ─── Getting Started Card ────────────────────────────────────────────────────

const GettingStartedCard = ({
  partnerId,
  partner: _partner,
  verified,
  onboardingDone,
  hasStore,
  storesPending,
  currentWorkspaceType,
  onOpenOnboarding,
}: {
  partnerId?: string
  partner: any
  verified: boolean
  onboardingDone: boolean
  hasStore: boolean
  storesPending: boolean
  currentWorkspaceType?: string
  onOpenOnboarding: () => void
}) => {
  const { t } = useTranslation()
  const [savingWorkspaceType, setSavingWorkspaceType] = useState(false)

  const handleWorkspaceTypeChange = async (workspaceType: string) => {
    if (workspaceType === currentWorkspaceType) return
    setSavingWorkspaceType(true)
    try {
      await sdk.client.fetch("/partners/update", {
        method: "PUT",
        body: { workspace_type: workspaceType },
      })
      queryClient.invalidateQueries({ queryKey: ["users", "me"] })
    } catch (e) {
      console.error("Failed to update workspace type", e)
    } finally {
      setSavingWorkspaceType(false)
    }
  }

  const { tasks, count: tasksCount = 0 } = usePartnerAssignedTasks()
  const tasksPending = useMemo(
    () => (tasks || []).filter((t) => String(t.status || "") === "pending").length,
    [tasks]
  )
  const tasksTotal = tasksCount || (tasks || []).length

  const completedSteps = [
    onboardingDone,
    !!currentWorkspaceType,
    verified,
    hasStore,
  ].filter(Boolean).length
  const totalSteps = 4

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <div className="flex items-center justify-between">
          <Heading level="h2">{t("partner.home.gettingStarted.heading")}</Heading>
          <Badge size="2xsmall" color={completedSteps === totalSteps ? "green" : "grey"}>
            {completedSteps}/{totalSteps}
          </Badge>
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.home.gettingStarted.description")}
        </Text>
      </div>

      <div className="divide-y">
        <ChecklistItem
          done={onboardingDone}
          label={t("partner.home.gettingStarted.onboardingLabel")}
          description={t("partner.home.gettingStarted.onboardingDescription")}
          action={
            !onboardingDone && partnerId ? (
              <button
                type="button"
                className="text-ui-fg-interactive whitespace-nowrap text-sm"
                onClick={onOpenOnboarding}
              >
                {t("partner.home.gettingStarted.open")}
              </button>
            ) : null
          }
        />

        <div className="flex items-start gap-3 p-4">
          <Checkbox checked={!!currentWorkspaceType} disabled className="mt-0.5" />
          <div className="min-w-0 flex-1">
            <Text size="small" weight="plus">
              {t("partner.home.gettingStarted.workspaceLabel")}
            </Text>
            {currentWorkspaceType ? (
              <div className="flex items-center gap-2 mt-0.5">
                <Text size="xsmall" className="text-ui-fg-subtle">
                  {currentWorkspaceType === "seller"
                    ? t("partner.home.gettingStarted.seller")
                    : currentWorkspaceType === "individual"
                      ? t("partner.home.gettingStarted.individual")
                      : currentWorkspaceType === "designer"
                        ? t("partner.home.gettingStarted.designer")
                        : t("partner.home.gettingStarted.manufacturer")}
                </Text>
                <Link to="/settings/onboarding" className="text-ui-fg-interactive">
                  <Text size="xsmall">{t("partner.home.gettingStarted.change")}</Text>
                </Link>
              </div>
            ) : (
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  disabled={savingWorkspaceType}
                  onClick={() => handleWorkspaceTypeChange("seller")}
                  className="flex items-center gap-1.5 rounded-md border border-ui-border-base px-2.5 py-1.5 text-xs hover:shadow-elevation-card-hover outline-none focus-visible:shadow-borders-focus"
                >
                  <BuildingStorefront className="h-3.5 w-3.5 text-ui-fg-subtle" />
                  {t("partner.home.gettingStarted.seller")}
                </button>
                <button
                  type="button"
                  disabled={savingWorkspaceType}
                  onClick={() => handleWorkspaceTypeChange("manufacturer")}
                  className="flex items-center gap-1.5 rounded-md border border-ui-border-base px-2.5 py-1.5 text-xs hover:shadow-elevation-card-hover outline-none focus-visible:shadow-borders-focus"
                >
                  <PencilSquare className="h-3.5 w-3.5 text-ui-fg-subtle" />
                  {t("partner.home.gettingStarted.manufacturer")}
                </button>
                <button
                  type="button"
                  disabled={savingWorkspaceType}
                  onClick={() => handleWorkspaceTypeChange("designer")}
                  className="flex items-center gap-1.5 rounded-md border border-ui-border-base px-2.5 py-1.5 text-xs hover:shadow-elevation-card-hover outline-none focus-visible:shadow-borders-focus"
                >
                  <Sparkles className="h-3.5 w-3.5 text-ui-fg-subtle" />
                  {t("partner.home.gettingStarted.designer")}
                </button>
                <button
                  type="button"
                  disabled={savingWorkspaceType}
                  onClick={() => handleWorkspaceTypeChange("individual")}
                  className="flex items-center gap-1.5 rounded-md border border-ui-border-base px-2.5 py-1.5 text-xs hover:shadow-elevation-card-hover outline-none focus-visible:shadow-borders-focus"
                >
                  <Users className="h-3.5 w-3.5 text-ui-fg-subtle" />
                  {t("partner.home.gettingStarted.individual")}
                </button>
              </div>
            )}
          </div>
        </div>

        <ChecklistItem
          done={verified}
          label={t("partner.home.gettingStarted.verifyLabel")}
          description={t("partner.home.gettingStarted.verifyDescription")}
          action={
            !verified ? (
              <Button size="small" variant="secondary" asChild>
                <Link to="/verification">{t("partner.home.gettingStarted.upload")}</Link>
              </Button>
            ) : null
          }
        />

        <ChecklistItem
          done={hasStore}
          label={t("partner.home.gettingStarted.storeLabel")}
          description={t("partner.home.gettingStarted.storeDescription")}
          action={
            !storesPending && !hasStore ? (
              <Button size="small" variant="secondary" asChild disabled={!partnerId}>
                <Link to="/create-store">{t("partner.home.gettingStarted.create")}</Link>
              </Button>
            ) : null
          }
        />
      </div>

      {hasStore && tasksTotal > 0 && (
        <div className="px-6 py-3 flex items-center justify-between">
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
    </Container>
  )
}

const ChecklistItem = ({
  done,
  label,
  description,
  action,
}: {
  done: boolean
  label: string
  description: string
  action?: React.ReactNode
}) => (
  <div className="flex items-start gap-3 p-4">
    <Checkbox checked={done} disabled className="mt-0.5" />
    <div className="min-w-0 flex-1">
      <Text size="small" weight="plus">{label}</Text>
      <Text size="xsmall" className="text-ui-fg-subtle">{description}</Text>
    </div>
    {action}
  </div>
)

// ─── Quick Settings Card ─────────────────────────────────────────────────────

const QuickSettingsCard = ({
  hasStore,
  storeId: _storeId,
}: {
  hasStore: boolean
  storeId?: string
}) => {
  const { t } = useTranslation()
  const settingsItems = [
    {
      icon: <CreditCard className="h-5 w-5" />,
      label: t("partner.home.quickSettings.paymentProviders"),
      description: t("partner.home.quickSettings.paymentProvidersDescription"),
      to: "/settings/payments",
    },
    {
      icon: <TruckFast className="h-5 w-5" />,
      label: t("partner.home.quickSettings.shippingSetup"),
      description: t("partner.home.quickSettings.shippingSetupDescription"),
      to: "/settings/locations",
    },
    {
      icon: <CurrencyDollar className="h-5 w-5" />,
      label: t("partner.home.quickSettings.taxRegions"),
      description: t("partner.home.quickSettings.taxRegionsDescription"),
      to: "/settings/tax-regions",
    },
    {
      icon: <CogSixTooth className="h-5 w-5" />,
      label: t("partner.home.quickSettings.storeSettings"),
      description: t("partner.home.quickSettings.storeSettingsDescription"),
      to: "/settings/store",
    },
  ]

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">{t("partner.home.quickSettings.heading")}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.home.quickSettings.description")}
        </Text>
      </div>

      <div className="grid grid-cols-1 gap-0 divide-y sm:grid-cols-2 sm:divide-y-0 sm:divide-x">
        {settingsItems.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={clx(
              "flex items-start gap-3 p-4 transition-colors",
              "hover:bg-ui-bg-base-hover",
              !hasStore && "pointer-events-none opacity-50"
            )}
          >
            <div className="text-ui-fg-subtle mt-0.5">{item.icon}</div>
            <div className="min-w-0">
              <Text size="small" weight="plus">{item.label}</Text>
              <Text size="xsmall" className="text-ui-fg-subtle">
                {item.description}
              </Text>
            </div>
          </Link>
        ))}
      </div>
    </Container>
  )
}

// ─── Discover Products ───────────────────────────────────────────────────────

function getLowestPrice(product: DiscoverProduct): string | null {
  const prices = (product.variants || []).flatMap((v) => v.prices || [])
  if (!prices.length) return null
  const lowest = prices.reduce((min, p) => (p.amount < min.amount ? p : min))
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: lowest.currency_code?.toUpperCase() || "USD",
    minimumFractionDigits: 0,
  }).format(lowest.amount)
}

const DiscoverProductCard = ({ product }: { product: DiscoverProduct }) => {
  const { t } = useTranslation()
  const { mutateAsync: copyProduct, isPending: isCopying } = useCopyProduct()

  const handleCopy = async () => {
    try {
      await copyProduct(product.id)
      toast.success(t("partner.home.discover.copySuccess"), {
        description: t("partner.home.discover.copySuccessDescription", { title: product.title }),
      })
    } catch (e: any) {
      toast.error(t("partner.home.discover.copyFailed"), {
        description: e?.message || t("partner.home.discover.somethingWrong"),
      })
    }
  }

  const price = getLowestPrice(product)
  const variantCount = product.variants?.length || 0

  return (
    <div className="bg-ui-bg-base border border-ui-border-base rounded-lg overflow-hidden flex flex-col">
      <div className="aspect-square bg-ui-bg-subtle relative">
        {product.thumbnail ? (
          <img
            src={product.thumbnail}
            alt={product.title}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <ShoppingBag className="h-8 w-8 text-ui-fg-muted" />
          </div>
        )}
        {product.type && (
          <Badge size="2xsmall" color="grey" className="absolute top-2 left-2">
            {product.type.value}
          </Badge>
        )}
      </div>
      <div className="p-3 flex flex-col gap-y-1 flex-1">
        <Text size="small" weight="plus" className="truncate">
          {product.title}
        </Text>
        <div className="flex items-center gap-x-2">
          {price && <Text size="small">{price}</Text>}
          <Text size="xsmall" className="text-ui-fg-muted">
            {t("partner.home.discover.variant", { count: variantCount })}
          </Text>
        </div>
      </div>
      <div className="px-3 pb-3">
        <Button
          variant="secondary"
          size="small"
          className="w-full"
          onClick={handleCopy}
          disabled={isCopying}
        >
          <Plus className="mr-1 h-3 w-3" />
          {isCopying ? t("partner.home.discover.copying") : t("partner.home.discover.addToStore")}
        </Button>
      </div>
    </div>
  )
}

/**
 * Compact discover card for the dashboard — shows stacked thumbnails
 * and opens a FocusModal with the full product grid.
 */
const DiscoverSection = () => {
  const { t } = useTranslation()
  const { products, count, isPending, isError, refetch } =
    useDiscoverProducts({ limit: 8 })
  const [modalOpen, setModalOpen] = useState(false)

  if (isError) return null

  // Take first 3 for the stacked preview
  const previewProducts = (products || []).slice(0, 3)
  const totalCount = count || 0

  return (
    <>
      <Container className="p-0 overflow-hidden">
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="flex w-full items-center gap-x-4 px-6 py-4 text-left transition-colors hover:bg-ui-bg-base-hover"
        >
          {/* Stacked thumbnails — z-index is scoped to this container via isolation */}
          <div className="relative h-16 w-24 shrink-0" style={{ isolation: "isolate" }}>
            {isPending ? (
              <div className="h-16 w-16 rounded-lg bg-ui-bg-subtle animate-pulse" />
            ) : previewProducts.length > 0 ? (
              previewProducts.map((p, i) => (
                <div
                  key={p.id}
                  className="absolute rounded-lg border-2 border-ui-bg-base bg-ui-bg-subtle overflow-hidden shadow-elevation-card-rest"
                  style={{
                    width: 52,
                    height: 52,
                    left: i * 14,
                    top: i * 4,
                    zIndex: previewProducts.length - i,
                  }}
                >
                  {p.thumbnail ? (
                    <img
                      src={p.thumbnail}
                      alt={p.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <ShoppingBag className="h-4 w-4 text-ui-fg-muted" />
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-ui-bg-subtle border border-ui-border-base">
                <ShoppingBag className="h-5 w-5 text-ui-fg-muted" />
              </div>
            )}
          </div>

          {/* Text */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-x-2">
              <Text size="small" weight="plus">
                {t("partner.home.discover.title")}
              </Text>
              {totalCount > 0 && (
                <Badge size="2xsmall" color="blue">
                  {totalCount}
                </Badge>
              )}
            </div>
            <Text size="xsmall" className="text-ui-fg-subtle mt-0.5">
              {t("partner.home.discover.preview")}
            </Text>
          </div>

          {/* Arrow */}
          <Text size="small" className="text-ui-fg-muted shrink-0">
            &rsaquo;
          </Text>
        </button>
      </Container>

      {/* Full discover modal */}
      <FocusModal open={modalOpen} onOpenChange={setModalOpen}>
        <FocusModal.Content>
          <FocusModal.Header>
            <div className="flex items-center justify-between w-full">
              <div>
                <FocusModal.Title asChild>
                  <Heading>{t("partner.home.discover.title")}</Heading>
                </FocusModal.Title>
                <Text size="small" className="text-ui-fg-subtle mt-0.5">
                  {t("partner.home.discover.modalDescription")}
                </Text>
              </div>
              <Button
                variant="transparent"
                size="small"
                onClick={() => refetch()}
                disabled={isPending}
              >
                <ArrowPath
                  className={clx("h-4 w-4", isPending && "animate-spin")}
                />
                {t("partner.home.discover.shuffle")}
              </Button>
            </div>
          </FocusModal.Header>

          <FocusModal.Body className="overflow-auto p-6">
            {isPending ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div
                    key={i}
                    className="bg-ui-bg-subtle animate-pulse rounded-lg aspect-square"
                  />
                ))}
              </div>
            ) : !products?.length ? (
              <div className="flex flex-col items-center justify-center py-16 gap-y-2">
                <ShoppingBag className="h-8 w-8 text-ui-fg-muted" />
                <Text size="small" className="text-ui-fg-subtle">
                  {t("partner.home.discover.emptyTitle")}
                </Text>
                <Text size="xsmall" className="text-ui-fg-muted">
                  {t("partner.home.discover.emptyDescription")}
                </Text>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                  {products.map((product) => (
                    <DiscoverProductCard key={product.id} product={product} />
                  ))}
                </div>
                {totalCount > 8 && (
                  <Text
                    size="xsmall"
                    className="text-ui-fg-muted mt-4 text-center"
                  >
                    {t("partner.home.discover.showing", { total: totalCount })}
                  </Text>
                )}
              </>
            )}
          </FocusModal.Body>
        </FocusModal.Content>
      </FocusModal>
    </>
  )
}
