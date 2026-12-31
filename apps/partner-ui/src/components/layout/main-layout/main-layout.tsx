import {
  Adjustments,
  ArchiveBox,
  BuildingStorefront,
  CogSixTooth,
  DocumentSeries,
  EllipsisHorizontal,
  EyeMini,
  EyeSlashMini,
  House,
  MagnifyingGlass,
  OpenRectArrowOut,
  Photo,
  ShoppingCart,
  Sparkles,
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

import { Link, useLocation, useNavigate } from "react-router-dom"
import { useLogout } from "../../../hooks/api"
import { queryClient } from "../../../lib/query-client"
import {
  resolveWorkspaceType,
  type WorkspaceType,
} from "../../../lib/workspace-type"
import {
  CUSTOMERS_GROUP_ID,
  MEDIA_GROUP_ID,
  STOCK_GROUP_ID,
  activeMenuPath,
  carryOverSidebar,
  customizeChildren,
  menuId,
  visibleMenu,
  type MenuRoute,
} from "../../../lib/sidebar-menu"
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

/** A menu row: what NavItem draws, plus its saved-settings id. */
type CoreRoute = INavItem & Pick<MenuRoute, "id" | "ownPageLabel">

// #2948 — Orders is ONE list (the kinds are a Type filter on the page,
// components/orders-area). Its one sub-item is Quotes & requests: the quotes a
// partner sends and the buying requests they answer (founder, 2026-12-20).
const ordersNavItem = (t: TFunction): CoreRoute => ({
  icon: <ShoppingCart />,
  label: t("app.nav.main.orders"),
  to: "/orders",
  items: [{ label: t("app.nav.main.quotesAndRequests"), to: "/orders/quotes" }],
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
const tasksNavItem = (t: TFunction): CoreRoute => ({
  icon: <TimelineVertical />,
  label: t("app.nav.main.tasks"),
  to: "/tasks",
})

/** What the partner's catalogue is made of. Stock and buying have their own group. */
const productsNavItem = (t: TFunction): CoreRoute => ({
  icon: <Tag />,
  label: t("app.nav.main.products"),
  to: "/products",
  items: [
    { label: t("app.nav.main.categories"), to: "/categories" },
    { label: t("app.nav.main.collections"), to: "/collections" },
    { label: t("app.nav.main.productTypes"), to: "/product-types" },
    // #2732 — your work sold on other sellers' stores.
    { label: t("app.nav.main.madeByYou"), to: "/products/made-by-you" },
  ],
})

/**
 * What you hold and where you get more. A grouping row: it has no page of its
 * own, so its header opens the first item that is showing (lib/sidebar-menu).
 */
const stockNavItem = (t: TFunction): CoreRoute => ({
  id: STOCK_GROUP_ID,
  icon: <ArchiveBox />,
  label: t("app.nav.main.stockAndBuying"),
  to: "/products/inventory",
  items: [
    { label: t("app.nav.main.stock"), to: "/products/inventory" },
    // #2732 — buying material from weavers.
    { label: t("app.nav.main.buyHandwoven"), to: "/orders/purchases" },
    // Makers who can ship your products straight to your buyers.
    { label: t("app.nav.main.findDropshipMakers"), to: "/products/dropship-makers" },
  ],
})

/** The partner's own files, and the folders JYT shares with them. */
const mediaNavItem = (t: TFunction): CoreRoute => ({
  id: MEDIA_GROUP_ID,
  icon: <Photo />,
  label: t("app.nav.main.media"),
  to: "/media",
  items: [
    { label: t("app.nav.main.allMedia"), to: "/media" },
    { label: t("app.nav.main.sharedFolders"), to: "/shared-folders" },
  ],
})

/** Customers of the partner's own store, and what the partner gives them. */
const customersNavItem = (t: TFunction): CoreRoute => ({
  id: CUSTOMERS_GROUP_ID,
  icon: <Users />,
  label: t("app.nav.main.customers"),
  ownPageLabel: t("app.nav.main.allCustomers"),
  to: "/customers",
  items: [
    // Coupons for the partner's own store (server-fenced to it).
    { label: t("app.nav.main.coupons"), to: "/promotions" },
    // One budget and one set of dates for several of those coupons.
    { label: t("campaigns.domain"), to: "/campaigns" },
    // Store credit the partner gives for their own store (they pay for it).
    { label: t("app.nav.main.storeCredit"), to: "/store-credits" },
  ],
})

const webStoreNavItem = (t: TFunction): CoreRoute => ({
  icon: <DocumentSeries />,
  label: t("app.nav.main.webStore"),
  to: "/content",
  items: [
    { label: t("app.nav.main.content"), to: "/content" },
    { label: t("app.nav.main.theme"), to: "/webstore/theme" },
    { label: t("app.nav.main.analytics"), to: "/webstore/analytics" },
  ],
})

/**
 * The menu of each kind of partner. The rows are the same shared pieces; only
 * which ones, and in what order, differs.
 */
export const buildCoreRoutes = (
  workspaceType: WorkspaceType | undefined,
  t: TFunction
): CoreRoute[] => {
  const top: CoreRoute[] = [
    { icon: <House />, label: t("app.nav.main.home"), to: "/" },
    { icon: <Sparkles />, label: t("app.nav.main.assistant"), to: "/assistant" },
  ]
  const store = [customersNavItem(t), webStoreNavItem(t)]

  // #2943 — Designs live inside Orders › Design (founder 2026-12-20).
  // #2944 — Tasks are their own work, not part of a design.
  switch (workspaceType) {
    // #338/#958 — design and production up top; the commerce rows are here but
    // hidden until the designer asks for them (DESIGNER_COMMERCE_ROUTE_IDS).
    case "designer":
      return [
        ...top,
        tasksNavItem(t),
        ordersNavItem(t),
        mediaNavItem(t),
        productsNavItem(t),
        stockNavItem(t),
        ...store,
      ]
    case "seller":
      return [
        ...top,
        mediaNavItem(t),
        productsNavItem(t),
        stockNavItem(t),
        ordersNavItem(t),
        ...store,
      ]
    case "individual":
      return [...top, tasksNavItem(t), mediaNavItem(t)]
    default:
      return [
        ...top,
        ordersNavItem(t),
        tasksNavItem(t),
        mediaNavItem(t),
        productsNavItem(t),
        stockNavItem(t),
        ...store,
      ]
  }
}

const useCoreRoutes = (
  workspaceType?: WorkspaceType
): CoreRoute[] => {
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

  // Arrangements saved before the menu was regrouped keep working.
  const savedWidgets = personal_configuration?.configuration?.widgets
  const widgets = useMemo(() => carryOverSidebar(savedWidgets ?? {}), [savedWidgets])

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
  // hidden flags as groups.
  const visibleRoutes = useMemo(
    () => visibleMenu(coreRoutes, widgets, preset),
    [coreRoutes, widgets, preset]
  )
  const { pathname } = useLocation()
  const activePath = activeMenuPath(coreRoutes, pathname)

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
            id: menuId(r),
            label: r.label,
            icon: r.icon,
            children: customizeChildren(r),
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
      {visibleRoutes.map((route) => (
        <div key={menuId(route)} className="px-3">
          <NavItem
            icon={route.icon}
            label={route.label}
            to={route.to}
            items={route.items}
            activePath={activePath}
          />
        </div>
      ))}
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
