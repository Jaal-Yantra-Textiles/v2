import {
  Adjustments,
  BuildingStorefront,
  CogSixTooth,
  DocumentSeries,
  EllipsisHorizontal,
  EyeMini,
  EyeSlashMini,
  FolderOpen,
  House,
  MagnifyingGlass,
  OpenRectArrowOut,
  ShoppingCart,
  Sparkles,
  Cash,
  ReceiptPercent,
  Tag,
  TimelineVertical,
  Users,
} from "@medusajs/icons"
import { Avatar, Button, Divider, DropdownMenu, Kbd, Text, clx } from "@medusajs/ui"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import type { TFunction } from "i18next"

import {
  SIDEBAR_ZONE,
  DESIGNER_COMMERCE_ROUTE_IDS,
  getSidebarPreset,
  usePartnerLayoutConfiguration,
  useSetPartnerLayoutConfiguration,
  type LayoutPreference,
  type SidebarPreset,
} from "../../../hooks/api/layout-preferences"
import { LayoutCustomizer } from "./layout-customizer"

import { usePartnerStores } from "../../../hooks/api/partner-stores"
import { useMe } from "../../../hooks/api/users"
import { Skeleton } from "../../common/skeleton"
import { INavItem, NavItem } from "../../layout/nav-item"
import { Shell } from "../../layout/shell"
import { TermsReacceptGate } from "../terms-gate/terms-reaccept-gate"
import { SupplyTermsGate } from "../terms-gate/supply-terms-gate"

import { Link, useNavigate } from "react-router-dom"
import { useLogout } from "../../../hooks/api"
import { queryClient } from "../../../lib/query-client"
import {
  resolveWorkspaceType,
  type WorkspaceType,
} from "../../../lib/workspace-type"
import { contextualSidebarPreset, mergePresets, sidebarSignals } from "../../../lib/sidebar-fit"
import { UserMenu } from "../user-menu"
import { useDocumentDirection } from "../../../hooks/use-document-direction"
import { useSearch } from "../../../providers/search-provider"
import { jytFetch } from "../../../lib/client/client"
import { connectInstance, useInstanceState } from "../../../lib/client/instance"

export const MainLayout = () => {
  return (
    <>
      <Shell>
        <MainSidebar />
      </Shell>
      <TermsReacceptGate />
      <SupplyTermsGate />
      <InstanceUnreachableBanner />
    </>
  )
}

const MainSidebar = () => {
  return (
    <aside className="flex flex-1 flex-col justify-between overflow-y-auto">
      <div className="flex flex-1 flex-col">
        <div className="bg-ui-bg-subtle sticky top-0">
          <Header />
          <div className="px-3">
            <Divider variant="dashed" />
          </div>
        </div>
        <div className="flex flex-1 flex-col justify-between">
          <div className="flex flex-1 flex-col">
            <CoreRouteSection />
          </div>
          <UtilitySection />
        </div>
        <div className="bg-ui-bg-subtle sticky bottom-0">
          <UserSection />
        </div>
      </div>
    </aside>
  )
}

const Logout = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const { mutateAsync: logoutMutation } = useLogout()

  const handleLogout = async () => {
    await logoutMutation(undefined, {
      onSuccess: () => {
        /**
         * When the user logs out, we want to clear the query cache
         */
        queryClient.clear()
        navigate("/login")
      },
    })
  }

  return (
    <DropdownMenu.Item onClick={handleLogout}>
      <div className="flex items-center gap-x-2">
        <OpenRectArrowOut className="text-ui-fg-subtle" />
        <span>{t("app.menus.actions.logout")}</span>
      </div>
    </DropdownMenu.Item>
  )
}

/**
 * #343: a green dot by the store name when the shop runs on its own server,
 * amber while that server is not answering. Nothing for every other partner.
 */
const InstanceDot = () => {
  const instance = useInstanceState()
  if (instance.status === "none") return null
  const up = instance.status === "connected"
  return (
    <span
      title={up ? "Your shop runs on its own server" : "Your shop's server isn't answering"}
      aria-label={up ? "Own server, connected" : "Own server, not answering"}
      className={clx(
        "inline-block h-2 w-2 shrink-0 rounded-full",
        up ? "bg-ui-tag-green-icon" : "bg-ui-tag-orange-icon"
      )}
    />
  )
}

/** #343: only the shop part stops when its server is down; say so, once. */
const InstanceUnreachableBanner = () => {
  const instance = useInstanceState()
  if (instance.status !== "unreachable") return null
  return (
    <div
      role="status"
      className="bg-ui-bg-base shadow-elevation-flyout fixed bottom-4 end-4 z-50 flex max-w-sm items-start gap-x-3 rounded-lg p-3"
    >
      <Text size="small" leading="compact">
        Your shop's server isn't answering. Orders and products can't load right
        now. Designs, runs and payouts still work.
      </Text>
      <Button
        size="small"
        variant="secondary"
        onClick={() => void connectInstance(jytFetch as any)}
      >
        Retry
      </Button>
    </div>
  )
}

const Header = () => {
  const { t } = useTranslation()
  const { stores, isPending, isError, error } = usePartnerStores()
  const { user } = useMe()
  const direction = useDocumentDirection()
  const activeStore = stores?.[0]
  const partnerName = user?.partner?.name || user?.first_name
  const partnerHandle = user?.partner?.handle
  const name = activeStore?.name || partnerName || "Partner Space"
  const secondary = partnerHandle ? `@${partnerHandle}` : t("app.nav.main.store")
  const fallback = name?.slice(0, 1).toUpperCase()

  const isLoaded = !isPending && !!name && !!fallback

  if (isError) {
    throw error
  }

  return (
    <div className="w-full p-3">
    <DropdownMenu
          dir={direction}>
        <DropdownMenu.Trigger
          disabled={!isLoaded}
          className={clx(
            "bg-ui-bg-subtle transition-fg grid w-full grid-cols-[24px_1fr_15px] items-center gap-x-3 rounded-md p-0.5 pe-2 outline-none",
            "hover:bg-ui-bg-subtle-hover",
            "data-[state=open]:bg-ui-bg-subtle-hover",
            "focus-visible:shadow-borders-focus"
          )}
        >
          {fallback ? (
            <Avatar variant="squared" size="xsmall" fallback={fallback} />
          ) : (
            <Skeleton className="h-6 w-6 rounded-md" />
          )}
          <div className="block overflow-hidden text-start">
            {name ? (
              <Text
                size="small"
                weight="plus"
                leading="compact"
                className="flex items-center gap-x-1.5 truncate"
              >
                <span className="truncate">{name}</span>
                <InstanceDot />
              </Text>
            ) : (
              <Skeleton className="h-[9px] w-[120px]" />
            )}
          </div>
          <EllipsisHorizontal className="text-ui-fg-muted" />
        </DropdownMenu.Trigger>
        {isLoaded && (
          <DropdownMenu.Content className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-0">
            <div className="flex items-center gap-x-3 px-2 py-1">
              <Avatar variant="squared" size="small" fallback={fallback} />
              <div className="flex flex-col overflow-hidden">
                <Text
                  size="small"
                  weight="plus"
                  leading="compact"
                  className="truncate"
                >
                  {name}
                </Text>
                <Text
                  size="xsmall"
                  leading="compact"
                  className="text-ui-fg-subtle"
                >
                  {secondary}
                </Text>
              </div>
            </div>
            <DropdownMenu.Separator />
            <DropdownMenu.Item className="gap-x-2" asChild>
              <Link to="/settings/store">
                <BuildingStorefront className="text-ui-fg-subtle" />
                {t("app.nav.main.store")}
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Separator />
            <Logout />
          </DropdownMenu.Content>
        )}
      </DropdownMenu>
    </div>
  )
}

// The persona type lives in lib/workspace-type.ts alongside the resolver that
// decides it (#2061). Re-exported here because the sidebar builders are the
// original home of the type and are imported by name across the app.
export type { WorkspaceType }

// #2948 — Orders is ONE list (the kinds are a Type filter on the page,
// components/orders-area). Its one sub-item is Quotes & requests: the quotes a
// partner sends and the buying requests they answer (founder, 2026-12-20).
const ordersNavItem = (t: TFunction): Omit<INavItem, "pathname"> => ({
  icon: <ShoppingCart />,
  label: t("app.nav.main.orders"),
  to: "/orders",
  items: [{ label: "Quotes & requests", to: "/orders/quotes" }],
})

/**
 * #2944 — the menu clean-up.
 *
 *  - Tasks is its own menu item. Tasks are standalone work sent to the
 *    partner; they used to sit under Designs, where they did not belong.
 *  - "What can you make?" (/inquiries) left the menu: it lives on
 *    Settings › Capabilities & Rates now, beside the rates and samples it asks
 *    about. /inquiries redirects there.
 *  - Payment submissions left the main menu for Settings
 *    (/settings/payment-submissions). /payment-submissions redirects there.
 */
const tasksNavItem = (t: TFunction): Omit<INavItem, "pathname"> => ({
  icon: <TimelineVertical />,
  label: t("app.nav.main.tasks"),
  to: "/tasks",
})

export const buildCoreRoutes = (
  workspaceType: WorkspaceType | undefined,
  t: TFunction
): Omit<INavItem, "pathname">[] => {
  // #338/#958 — Designer persona. A lean, design-first sidebar: the authoring
  // + production loop up top, with the full commerce surface present but
  // hidden by default (see DESIGNER_COMMERCE_ROUTE_IDS) and revealed on demand.
  if (workspaceType === "designer") {
    return [
      { icon: <House />, label: t("app.nav.main.home"), to: "/" },
      { icon: <Sparkles />, label: t("app.nav.main.assistant"), to: "/assistant" },
      // #2943 — Designs live inside Orders › Design (founder 2026-12-20).
      // #2944 — Tasks are their own work, not part of a design.
      tasksNavItem(t),
      ordersNavItem(t),
      { icon: <FolderOpen />, label: t("app.nav.main.sharedFolders"), to: "/shared-folders" },
      // Commerce group — hidden by default for designers (DESIGNER_COMMERCE_ROUTE_IDS).
      {
        icon: <Tag />,
        label: t("app.nav.main.products"),
        to: "/products",
        items: [
          { label: t("app.nav.main.categories"), to: "/categories" },
          { label: t("app.nav.main.collections"), to: "/collections" },
          { label: t("app.nav.main.productTypes"), to: "/product-types" },
          { label: t("app.nav.main.stock"), to: "/products/inventory" },
          // #2732 — your work sold on other sellers' stores.
          { label: "Made by you", to: "/products/made-by-you" },
          // #2732 — buying material from weavers sits beside your stock.
          { label: "Buy handwoven material", to: "/orders/purchases" },
          // Makers who can ship your products straight to your buyers.
          { label: "Find drop-ship makers", to: "/products/dropship-makers" },
        ],
      },
      { icon: <Users />, label: t("app.nav.main.customers"), to: "/customers" },
      // Coupons for the partner's own store (server-fenced to it).
      { icon: <ReceiptPercent />, label: t("app.nav.main.coupons", "Coupons"), to: "/promotions" },
      // Store credit the partner gives for their own store (they pay for it).
      { icon: <Cash />, label: t("app.nav.main.storeCredit"), to: "/store-credits" },
      {
        icon: <DocumentSeries />,
        label: t("app.nav.main.webStore"),
        to: "/content",
        items: [
          { label: t("app.nav.main.content"), to: "/content" },
          { label: t("app.nav.main.theme"), to: "/webstore/theme" },
          { label: t("app.nav.main.analytics"), to: "/webstore/analytics" },
        ],
      },
    ]
  }

  if (workspaceType === "seller") {
    return [
      { icon: <House />, label: t("app.nav.main.home"), to: "/" },
      { icon: <Sparkles />, label: t("app.nav.main.assistant"), to: "/assistant" },
      { icon: <FolderOpen />, label: t("app.nav.main.sharedFolders"), to: "/shared-folders" },
      {
        icon: <Tag />,
        label: t("app.nav.main.products"),
        to: "/products",
        items: [
          { label: t("app.nav.main.categories"), to: "/categories" },
          { label: t("app.nav.main.collections"), to: "/collections" },
          { label: t("app.nav.main.productTypes"), to: "/product-types" },
          { label: t("app.nav.main.stock"), to: "/products/inventory" },
          // #2732 — your work sold on other sellers' stores.
          { label: "Made by you", to: "/products/made-by-you" },
          // #2732 — buying material from weavers sits beside your stock.
          { label: "Buy handwoven material", to: "/orders/purchases" },
          // Makers who can ship your products straight to your buyers.
          { label: "Find drop-ship makers", to: "/products/dropship-makers" },
        ],
      },
      ordersNavItem(t),
      { icon: <Users />, label: t("app.nav.main.customers"), to: "/customers" },
      // Coupons for the partner's own store (server-fenced to it).
      { icon: <ReceiptPercent />, label: t("app.nav.main.coupons", "Coupons"), to: "/promotions" },
      // Store credit the partner gives for their own store (they pay for it).
      { icon: <Cash />, label: t("app.nav.main.storeCredit"), to: "/store-credits" },
      {
        icon: <DocumentSeries />,
        label: t("app.nav.main.webStore"),
        to: "/content",
        items: [
          { label: t("app.nav.main.content"), to: "/content" },
          { label: t("app.nav.main.theme"), to: "/webstore/theme" },
          { label: t("app.nav.main.analytics"), to: "/webstore/analytics" },
        ],
      },
    ]
  }

  if (workspaceType === "individual") {
    return [
      { icon: <House />, label: t("app.nav.main.home"), to: "/" },
      { icon: <Sparkles />, label: t("app.nav.main.assistant"), to: "/assistant" },
      tasksNavItem(t),
      { icon: <FolderOpen />, label: t("app.nav.main.sharedFolders"), to: "/shared-folders" },
    ]
  }

  return [
    { icon: <House />, label: t("app.nav.main.home"), to: "/" },
    { icon: <Sparkles />, label: t("app.nav.main.assistant"), to: "/assistant" },
    ordersNavItem(t),
    // #2943 — Designs live inside Orders › Design (founder 2026-12-20).
    // #2944 — Tasks are their own work, not part of a design.
    tasksNavItem(t),
    { icon: <FolderOpen />, label: t("app.nav.main.sharedFolders"), to: "/shared-folders" },
    {
      icon: <Tag />,
      label: t("app.nav.main.products"),
      to: "/products",
      items: [
        { label: t("app.nav.main.categories"), to: "/categories" },
        { label: t("app.nav.main.collections"), to: "/collections" },
        { label: t("app.nav.main.productTypes"), to: "/product-types" },
        { label: t("app.nav.main.stock"), to: "/products/inventory" },
        // #2732 — your work sold on other sellers' stores.
        { label: "Made by you", to: "/products/made-by-you" },
          // #2732 — buying material from weavers sits beside your stock.
          { label: "Buy handwoven material", to: "/orders/purchases" },
          // Makers who can ship your products straight to your buyers.
          { label: "Find drop-ship makers", to: "/products/dropship-makers" },
      ],
    },
    { icon: <Users />, label: t("app.nav.main.customers"), to: "/customers" },
      // Coupons for the partner's own store (server-fenced to it).
      { icon: <ReceiptPercent />, label: t("app.nav.main.coupons", "Coupons"), to: "/promotions" },
      // Store credit the partner gives for their own store (they pay for it).
      { icon: <Cash />, label: t("app.nav.main.storeCredit"), to: "/store-credits" },
    {
      icon: <DocumentSeries />,
      label: t("app.nav.main.webStore"),
      to: "/content",
      items: [
        { label: t("app.nav.main.content"), to: "/content" },
        { label: t("app.nav.main.theme"), to: "/webstore/theme" },
        { label: t("app.nav.main.analytics"), to: "/webstore/analytics" },
      ],
    },
  ]
}

const useCoreRoutes = (
  workspaceType?: WorkspaceType
): Omit<INavItem, "pathname">[] => {
  const { t } = useTranslation()
  return buildCoreRoutes(workspaceType, t)
}

const Searchbar = () => {
  const { toggleSearch } = useSearch()
  const { t } = useTranslation()

  return (
    <button
      type="button"
      onClick={toggleSearch}
      className={clx(
        "bg-ui-bg-subtle transition-fg hover:bg-ui-bg-subtle-hover text-ui-fg-muted mx-3 flex items-center justify-between gap-x-2 rounded-md px-2 py-1.5 outline-none",
        "focus-visible:shadow-borders-focus"
      )}
    >
      <div className="flex items-center gap-x-2">
        <MagnifyingGlass />
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          {t("general.search")}
        </Text>
      </div>
      <div className="flex items-center gap-x-1">
        <Kbd>⌘</Kbd>
        <Kbd>K</Kbd>
      </div>
    </button>
  )
}


const CoreRouteSection = () => {
  const { t } = useTranslation()
  const { user } = useMe()
  // #2061 — the typed column decides the persona; the legacy
  // `metadata.use_type` blob no longer gets a vote. See lib/workspace-type.ts.
  const workspaceType = resolveWorkspaceType(user?.partner)
  const coreRoutes = useCoreRoutes(workspaceType)

  // #338 — the partner's saved sidebar personalization (hide/reorder). Errors
  // are non-fatal: the sidebar renders from persona defaults if the fetch fails.
  const { personal_configuration } = usePartnerLayoutConfiguration(SIDEBAR_ZONE)
  const { mutate: saveLayout, isPending: isSavingLayout } =
    useSetPartnerLayoutConfiguration(SIDEBAR_ZONE)

  const widgets = personal_configuration?.configuration?.widgets ?? {}

  // The persona's pre-saved layout preset — the bootstrap default before any
  // personal config. Apply precedence: personal override → persona preset →
  // natural (source) order/visible.
  //
  // #2808 — under the persona preset sits the partner's contextual fit: store
  // menus hidden for a partner with no JYT store, drop-ship menus hidden for
  // one not listed as a drop-ship maker. Same hidden flags Customize saves, so
  // the partner's own choice still wins.
  const partner = user?.partner as Parameters<typeof sidebarSignals>[0]
  const signals = sidebarSignals(partner)
  const preset = useMemo<SidebarPreset>(
    () =>
      mergePresets(
        // Unknown until the partner loads: hide nothing rather than guess.
        user?.partner ? contextualSidebarPreset(signals) : {},
        getSidebarPreset(workspaceType)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspaceType, !!user?.partner, signals.sellsDirect, signals.dropshipListed]
  )

  // Visible routes with saved ordering applied. Sub-items take the same
  // hidden flags as groups (widget ids are their `to` paths).
  const visibleRoutes = useMemo(() => {
    const hidden = (to: string) =>
      widgets[to]?.hidden ?? preset[to]?.hidden ?? false
    return coreRoutes
      .map((route, index) => ({ route, index }))
      .filter(({ route }) => !hidden(route.to))
      .sort((a, b) => {
        const oa = widgets[a.route.to]?.order ?? preset[a.route.to]?.order ?? a.index
        const ob = widgets[b.route.to]?.order ?? preset[b.route.to]?.order ?? b.index
        return oa - ob
      })
      .map(({ route }) =>
        route.items?.length
          ? { ...route, items: route.items.filter((item) => !hidden(item.to)) }
          : route
      )
  }, [coreRoutes, widgets, preset])

  // Commerce toggle (designer persona only): reveal or collapse the commerce
  // group, persisting the choice as explicit overrides on the current widgets.
  const anyCommerceHidden = DESIGNER_COMMERCE_ROUTE_IDS.some(
    (id) => widgets[id]?.hidden ?? preset[id]?.hidden ?? false
  )
  const toggleCommerce = () => {
    const nextHidden = !anyCommerceHidden
    const nextWidgets: LayoutPreference["widgets"] = { ...widgets }
    for (const id of DESIGNER_COMMERCE_ROUTE_IDS) {
      nextWidgets[id] = { ...(nextWidgets[id] ?? {}), hidden: nextHidden }
    }
    saveLayout({ configuration: { widgets: nextWidgets } })
  }

  // #338 — full sidebar edit mode (drag-reorder + hide/show any item).
  const [editMode, setEditMode] = useState(false)
  if (editMode) {
    return (
      <div className="px-3 py-3">
        <LayoutCustomizer
          zone={SIDEBAR_ZONE}
          items={coreRoutes.map((r) => ({
            id: r.to,
            label: r.label,
            icon: r.icon,
            children: r.items?.map((i) => ({ id: i.to, label: i.label })),
          }))}
          widgets={widgets}
          preset={preset}
          onClose={() => setEditMode(false)}
        />
      </div>
    )
  }

  return (
    <nav className="flex flex-col gap-y-1 py-3">
      <Searchbar />
      {/* 2.18 moved the side padding off NavItem onto its container. */}
      {visibleRoutes.map((route) => {
        return (
          <div key={route.to} className="px-3">
            <NavItem {...route} />
          </div>
        )
      })}
      {workspaceType === "designer" && (
        <button
          type="button"
          onClick={toggleCommerce}
          disabled={isSavingLayout}
          className={clx(
            "text-ui-fg-muted transition-fg hover:bg-ui-bg-subtle-hover mx-3 mt-1 flex items-center gap-x-2 rounded-md px-2 py-1.5 outline-none",
            "focus-visible:shadow-borders-focus disabled:opacity-60"
          )}
        >
          {anyCommerceHidden ? <EyeMini /> : <EyeSlashMini />}
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            {anyCommerceHidden
              ? t("app.nav.main.showCommerce")
              : t("app.nav.main.hideCommerce")}
          </Text>
        </button>
      )}
      <button
        type="button"
        onClick={() => setEditMode(true)}
        className={clx(
          "text-ui-fg-muted transition-fg hover:bg-ui-bg-subtle-hover mx-3 mt-1 flex items-center gap-x-2 rounded-md px-2 py-1.5 outline-none",
          "focus-visible:shadow-borders-focus"
        )}
      >
        <Adjustments />
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          {t("app.nav.customize.trigger")}
        </Text>
      </button>
    </nav>
  )
}

const UtilitySection = () => {
  const { t } = useTranslation()
  return (
    <div className="pb-3">
      <nav className="flex flex-col gap-y-1 px-3 py-3">
        <NavItem
          icon={<CogSixTooth />}
          label={t("app.nav.settings.header")}
          to="/settings"
          type="core"
        />
      </nav>
    </div>
  )
}

const UserSection = () => {
  return (
    <div>
      <div className="px-3">
        <Divider variant="dashed" />
      </div>
      <UserMenu />
    </div>
  )
}
