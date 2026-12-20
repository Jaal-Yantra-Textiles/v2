import { ChevronDownMini, Plus } from "@medusajs/icons"
import { Button, DropdownMenu, Switch, Text, clx } from "@medusajs/ui"
import { useState } from "react"
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom"

import { usePartnerRoleSignals } from "../../hooks/api/partner-role"
import {
  CreateOrderChoice,
  OrdersTab,
  createChoiceFits,
  hasHiddenOrdersTabs,
  visibleCreateChoices,
  visibleOrdersTabs,
} from "../../lib/partner-role"

/**
 * #2943 — one Orders area. The order kinds that used to be a sub-menu are
 * tabs here, above every order list; each order's own page opens from its
 * row. Which tabs and Create-order choices show follows the partner's role
 * (#2942, `lib/partner-role.ts`); "Show all" reveals the rest.
 *
 * Incoming deliveries live inside Inventory (they are the delivery of an
 * inventory order), and the designs themselves inside Design, each as a
 * second switch under that tab.
 */

const TAB_LABEL: Record<OrdersTab, string> = {
  all: "All",
  design: "Design",
  inventory: "Inventory",
  "ship-for-sellers": "Ship for sellers",
  quotes: "Quotes",
  "buying-requests": "Buying requests",
}

const TAB_PATH: Record<OrdersTab, string> = {
  all: "/orders/all",
  design: "/orders/design",
  inventory: "/orders/inventory",
  "ship-for-sellers": "/orders/ship-for-sellers",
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
    label: "New design",
    hint: "Start a design to make or have made",
    to: "/designs/create",
  },
  draft: {
    label: "Draft order",
    hint: "An order for your own customer",
    to: "/orders/drafts/create",
  },
}

/** A second row of choices under some tabs (#2943). */
const SUB_SWITCH: Partial<Record<OrdersTab, { label: string; to: string }[]>> = {
  all: [
    { label: "All orders", to: "/orders/all" },
    { label: "Drafts", to: "/orders/drafts" },
  ],
  design: [
    { label: "Design orders", to: "/orders/design" },
    { label: "Designs", to: "/orders/designs" },
  ],
  inventory: [
    { label: "Orders", to: "/orders/inventory" },
    { label: "Incoming deliveries", to: "/orders/incoming" },
  ],
}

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
          pathname === s.to ||
          pathname.startsWith(`${s.to}/`) ||
          // `/orders` is the All tab's own address.
          (s.to === "/orders/all" && /^\/orders\/?$/.test(pathname))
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

/** Which tab a path belongs to. Incoming deliveries sit under Inventory. */
export const ordersTabForPath = (pathname: string): OrdersTab => {
  const seg = pathname.replace(/^\/orders\/?/, "").split("/")[0]
  switch (seg) {
    case "design":
    case "designs":
      return "design"
    case "inventory":
    case "incoming":
      return "inventory"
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
  const tabs = visibleOrdersTabs(signals, { showAll, current })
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

  return (
    <div className="flex flex-col gap-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav
          aria-label="Order kinds"
          className="flex gap-1 overflow-x-auto pb-1 sm:pb-0"
        >
          {tabs.map((tab) => (
            <Link
              key={tab}
              to={TAB_PATH[tab]}
              aria-current={tab === current ? "page" : undefined}
              className={clx(
                "txt-compact-small-plus shrink-0 rounded-full px-3 py-1.5 transition-colors",
                tab === current
                  ? "bg-ui-bg-base text-ui-fg-base shadow-borders-base"
                  : "text-ui-fg-subtle hover:bg-ui-bg-base-hover hover:text-ui-fg-base"
              )}
            >
              {TAB_LABEL[tab]}
            </Link>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-x-3">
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
        </div>
      </div>

      <SubSwitch
        pathname={pathname}
        items={
          // Drafts are for partners with their own store (#2942 table).
          current === "all" &&
          !showAll &&
          !pathname.startsWith("/orders/drafts") &&
          !createChoiceFits("draft", signals)
            ? undefined
            : SUB_SWITCH[current]
        }
      />

      <Outlet />
    </div>
  )
}
