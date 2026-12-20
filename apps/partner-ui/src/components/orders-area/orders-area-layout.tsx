import { ChevronDownMini, Plus } from "@medusajs/icons"
import { Button, DropdownMenu, Switch, Text, clx } from "@medusajs/ui"
import { useState } from "react"
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom"

import { usePartnerRoleSignals } from "../../hooks/api/partner-role"
import {
  CreateOrderChoice,
  OrdersTab,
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
 * inventory order), as a second switch under that tab.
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
  draft: {
    label: "Draft order",
    hint: "An order for your own customer",
    // The partner app has draft orders; the portal page is the next slice.
    to: "",
  },
}

const SHOW_ALL_KEY = "jyt_orders_show_all"

/** Which tab a path belongs to. Incoming deliveries sit under Inventory. */
export const ordersTabForPath = (pathname: string): OrdersTab => {
  const seg = pathname.replace(/^\/orders\/?/, "").split("/")[0]
  switch (seg) {
    case "design":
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
  const choices = visibleCreateChoices(signals, { showAll }).filter((c) => CREATE[c].to)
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

      {current === "inventory" ? (
        <div className="flex gap-1">
          {[
            { label: "Orders", to: "/orders/inventory", on: !pathname.startsWith("/orders/incoming") },
            { label: "Incoming deliveries", to: "/orders/incoming", on: pathname.startsWith("/orders/incoming") },
          ].map((s) => (
            <Link
              key={s.to}
              to={s.to}
              aria-current={s.on ? "page" : undefined}
              className={clx(
                "txt-compact-xsmall-plus rounded-md px-2.5 py-1",
                s.on
                  ? "bg-ui-bg-component text-ui-fg-base"
                  : "text-ui-fg-subtle hover:text-ui-fg-base"
              )}
            >
              {s.label}
            </Link>
          ))}
        </div>
      ) : null}

      <Outlet />
    </div>
  )
}
