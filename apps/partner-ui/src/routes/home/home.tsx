import { Badge, Button, Container, FocusModal, Heading, Text, clx, toast } from "@medusajs/ui"
import { Outlet, useNavigate } from "react-router-dom"
import {
  Adjustments,
  ArrowPath,
  Plus,
  ShoppingBag,
  Sparkles,
} from "@medusajs/icons"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { usePartnerStores } from "../../hooks/api/partner-stores"
import { useMe } from "../../hooks/api/users"
import { WhatsNewCarousel } from "./whats-new/whats-new-carousel"
import { useDiscoverProducts, useCopyProduct, DiscoverProduct } from "../../hooks/api/discover"
import { resolveWorkspaceType } from "../../lib/workspace-type"
import {
  HOME_ZONE,
  usePartnerLayoutConfiguration,
} from "../../hooks/api/layout-preferences"
import { LayoutCustomizer } from "../../components/layout/main-layout/layout-customizer"
import { AskBar } from "./components/home-ask-bar"
import { HomeActionCards } from "./components/home-action-cards"
import { GettingStartedCards, QuickSettingsCards } from "./components/home-step-cards"
import { HomeAssistantPanel, useHomeAssistantOpen } from "./components/home-assistant-panel"
import { HomeWaitingOnYou } from "./components/home-waiting-on-you"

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
        span: 2,
        node: (
          <GettingStartedCards
            partnerId={partnerId}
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
        span: 2,
        node: <QuickSettingsCards hasStore={hasStore} />,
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
    <div className="flex min-w-0 flex-1 flex-col gap-y-6 pt-4">
      {/* One heading for the page, then the Assistant as a search bar, then
          everything else (founder's ask, 2026-12-19). */}
      <div className="flex flex-col gap-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Heading level="h1">{t("partner.home.dashboard")}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {store?.name || partner?.name
                ? t("partner.home.welcomeLine", { name: store?.name || partner?.name })
                : t("partner.home.welcomeLineNoName")}
            </Text>
          </div>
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
        <AskBar />
      </div>

      {/* #3041 — what the partner has to do, first. */}
      <HomeWaitingOnYou />

      <HomeActionCards hasStore={hasStore} />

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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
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
