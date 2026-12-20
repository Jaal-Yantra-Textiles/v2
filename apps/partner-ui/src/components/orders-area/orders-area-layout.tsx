import { ChevronDownMini, Plus } from "@medusajs/icons"
import { Button, DropdownMenu, Heading, Switch, Text, clx } from "@medusajs/ui"
import { ReactNode, createContext, useContext, useState } from "react"
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom"

import { usePartnerRoleSignals } from "../../hooks/api/partner-role"
import {
  CreateOrderChoice,
  OrdersTab,
  createChoiceFits,
  hasHiddenOrdersTabs,
  visibleCreateChoices,
  visibleOrderTypes,
  visibleRequestSections,
} from "../../lib/partner-role"

/**
 * #2948 — ONE Orders list (founder, 2026-12-20). Sales, design orders,
 * inventory orders, drop-ship orders for other sellers, incoming deliveries
 * and designs not ordered yet are all rows of the same list; the kinds are a
 * Type filter on it, not separate pages. Quotes and Buying requests sit
 * together under Orders › Quotes & requests (the sidebar sub-menu).
 *
 * Which Types and Create-order choices show follows the partner's role
 * (#2942, `lib/partner-role.ts`); "Show all" reveals the rest.
 *
 * Layout (founder, 2026-12-20): each page's card starts with its own header
 * (title, the page's actions, then Show all + Create order on the right), and
 * the Type chips sit right under that header. The layout only supplies those
 * pieces; every page under it draws them through `OrdersAreaHeader`.
 */

const TAB_LABEL: Record<OrdersTab, string> = {
  all: "All",
  retail: "Retail",
  design: "Design",
  inventory: "Inventory",
  "ship-for-sellers": "Ship for sellers",
  incoming: "Incoming deliveries",
  quotes: "Quotes",
  "buying-requests": "Buying requests",
}

const TAB_PATH: Record<OrdersTab, string> = {
  all: "/orders",
  retail: "/orders/retail",
  design: "/orders/design",
  inventory: "/orders/inventory",
  "ship-for-sellers": "/orders/ship-for-sellers",
  incoming: "/orders/incoming",
  quotes: "/orders/quotes",
  "buying-requests": "/orders/enquiries",
}

const CREATE: Record<CreateOrderChoice, { label: string; hint: string; to: string }> = {
  inventory: {
    label: "Inventory order",
    hint: "Buy material or stock from a supplier",
    to: "/orders/purchases/create",
  },
  quote: {
    label: "Quote",
    hint: "Prices for a business buyer",
    to: "/orders/quotes/create",
  },
  design: {
    label: "Design order",
    hint: "Start a design to make or have made",
    to: "/designs/create",
  },
  draft: {
    label: "Draft order",
    hint: "An order for your own customer",
    to: "/orders/drafts/create",
  },
}

/** Under All: the orders, or the drafts not placed yet. */
const ALL_SWITCH = [
  { label: "All orders", to: "/orders" },
  { label: "Drafts", to: "/orders/drafts" },
]

const SubSwitch = ({
  pathname,
  items,
}: {
  pathname: string
  items?: { label: string; to: string }[]
}) => {
  if (!items) return null
  return (
    <div className="flex gap-1">
      {items.map((s) => {
        const on =
          s.to === "/orders"
            ? /^\/orders(\/all)?\/?$/.test(pathname)
            : pathname === s.to || pathname.startsWith(`${s.to}/`)
        return (
          <Link
            key={s.to}
            to={s.to}
            aria-current={on ? "page" : undefined}
            className={clx(
              "txt-compact-xsmall-plus rounded-md px-2.5 py-1",
              on ? "bg-ui-bg-component text-ui-fg-base" : "text-ui-fg-subtle hover:text-ui-fg-base"
            )}
          >
            {s.label}
          </Link>
        )
      })}
    </div>
  )
}

const SHOW_ALL_KEY = "jyt_orders_show_all"

/** What the layout hands its pages: the Type chips and the header actions. */
type OrdersAreaChrome = { nav: ReactNode; actions: ReactNode }

const OrdersAreaContext = createContext<OrdersAreaChrome | null>(null)

/**
 * The top of a card under Orders: title (and subtitle) on the left; the page's
 * own actions, then Show all and Create order, on the right; the Type chips
 * (or the Quotes & requests sections) in the row under it. Put it first inside
 * a `<Container className="divide-y p-0">`. Outside the Orders area it is just
 * the title row.
 */
export const OrdersAreaHeader = ({
  title,
  subtitle,
  children,
}: {
  title: ReactNode
  subtitle?: ReactNode
  /** The page's own actions, placed before Show all / Create order. */
  children?: ReactNode
}) => {
  const chrome = useContext(OrdersAreaContext)
  return (
    <>
      <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Heading>{title}</Heading>
          {subtitle ? (
            <Text size="small" className="text-ui-fg-subtle">
              {subtitle}
            </Text>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
          {children}
          {chrome?.actions}
        </div>
      </div>
      {chrome?.nav ? <div className="px-6 py-3">{chrome.nav}</div> : null}
    </>
  )
}

/** Which Type (or Quotes & requests section) a path belongs to. */
export const ordersTabForPath = (pathname: string): OrdersTab => {
  const seg = pathname.replace(/^\/orders\/?/, "").split("/")[0]
  switch (seg) {
    case "retail":
      return "retail"
    case "design":
    case "designs":
      return "design"
    case "inventory":
      return "inventory"
    case "incoming":
      return "incoming"
    case "ship-for-sellers":
      return "ship-for-sellers"
    case "quotes":
      return "quotes"
    case "enquiries":
      return "buying-requests"
    // Drafts are orders not yet placed, so they sit under All.
    case "drafts":
    default:
      return "all"
  }
}

/** Orders › Quotes & requests, or the one Orders list. */
export const isRequestsTab = (tab: OrdersTab): boolean =>
  tab === "quotes" || tab === "buying-requests"

export const OrdersAreaLayout = () => {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { signals } = usePartnerRoleSignals()
  const [showAll, setShowAll] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SHOW_ALL_KEY) === "1"
    } catch {
      return false
    }
  })

  const current = ordersTabForPath(pathname)
  const requests = isRequestsTab(current)
  const tabs = requests
    ? visibleRequestSections(signals, { showAll, current })
    : visibleOrderTypes(signals, { showAll, current })
  const choices = visibleCreateChoices(signals, { showAll })
  const canReveal = hasHiddenOrdersTabs(signals)

  const toggleShowAll = (next: boolean) => {
    setShowAll(next)
    try {
      localStorage.setItem(SHOW_ALL_KEY, next ? "1" : "0")
    } catch {
      // private mode: the switch just won't persist
    }
  }

  const subSwitch = (
    <SubSwitch
      pathname={pathname}
      items={
        // Drafts are for partners with their own store (#2942 table).
        current !== "all" ||
        (!showAll &&
          !pathname.startsWith("/orders/drafts") &&
          !createChoiceFits("draft", signals))
          ? undefined
          : ALL_SWITCH
      }
    />
  )

  const nav = (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <nav
        aria-label={requests ? "Quotes and requests" : "Order type"}
        className="flex items-center gap-1 overflow-x-auto py-0.5"
      >
        {requests ? (
          <Text size="small" weight="plus" className="mr-2 shrink-0">
            Quotes &amp; requests
          </Text>
        ) : null}
        {tabs.map((tab) => (
          <Link
            key={tab}
            to={TAB_PATH[tab]}
            aria-current={tab === current ? "page" : undefined}
            className={clx(
              // A filled tab, no ring: the row scrolls sideways, and a ring
              // (box-shadow) got clipped top and bottom into half-circles.
              "txt-compact-small-plus shrink-0 rounded-md px-3 py-1.5 transition-colors",
              tab === current
                ? "bg-ui-bg-component text-ui-fg-base"
                : "text-ui-fg-subtle hover:bg-ui-bg-base-hover hover:text-ui-fg-base"
            )}
          >
            {TAB_LABEL[tab]}
          </Link>
        ))}
      </nav>
      {subSwitch}
    </div>
  )

  const actions = (
    <>
      {canReveal || showAll ? (
        <label className="flex items-center gap-x-2">
          <Switch checked={showAll} onCheckedChange={toggleShowAll} />
          <Text size="small" className="text-ui-fg-subtle">
            Show all
          </Text>
        </label>
      ) : null}
      {choices.length ? (
        <DropdownMenu>
          <DropdownMenu.Trigger asChild>
            <Button size="small" variant="secondary">
              <Plus />
              Create order
              <ChevronDownMini />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end">
            {choices.map((c) => (
              <DropdownMenu.Item
                key={c}
                onClick={() => navigate(CREATE[c].to)}
                className="flex flex-col items-start gap-y-0.5"
              >
                <Text size="small" weight="plus">
                  {CREATE[c].label}
                </Text>
                <Text size="xsmall" className="text-ui-fg-subtle">
                  {CREATE[c].hint}
                </Text>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu>
      ) : null}
    </>
  )

  return (
    <OrdersAreaContext.Provider value={{ nav, actions }}>
      <Outlet />
    </OrdersAreaContext.Provider>
  )
}
