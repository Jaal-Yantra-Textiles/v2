"use client"

import { clx } from "@medusajs/ui"
import { ArrowRightOnRectangle } from "@medusajs/icons"
import { useParams, usePathname } from "next/navigation"

import ChevronDown from "@modules/common/icons/chevron-down"
import User from "@modules/common/icons/user"
import MapPin from "@modules/common/icons/map-pin"
import Package from "@modules/common/icons/package"
import { Sparkles } from "@medusajs/icons"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { HttpTypes } from "@medusajs/types"
import { signout } from "@lib/data/customer"

const AccountNav = ({
  customer,
}: {
  customer: HttpTypes.StoreCustomer | null
}) => {
  const route = usePathname()
  const { countryCode } = useParams() as { countryCode: string }

  const handleLogout = async () => {
    await signout(countryCode)
  }

  return (
    <div>
      <div className="small:hidden" data-testid="mobile-account-nav">
        {route !== `/${countryCode}/account` ? (
          <LocalizedClientLink
            href="/account"
            className="flex items-center gap-x-2 text-small-regular py-2"
            data-testid="account-main-link"
          >
            <>
              <ChevronDown className="transform rotate-90" />
              <span>Account</span>
            </>
          </LocalizedClientLink>
        ) : (
          // The overview itself now shows on a phone, so the menu is a row of
          // links above it instead of taking the whole screen.
          <ul className="-mx-2 mb-6 flex gap-2 overflow-x-auto px-2 pb-1 text-small-regular">
            {[
              { href: "/account/orders", label: "Orders", testid: "orders-link" },
              { href: "/account/designs", label: "My designs", testid: "designs-link" },
              { href: "/account/store-credit", label: "Store credit", testid: "store-credit-link" },
              { href: "/account/addresses", label: "Addresses", testid: "addresses-link" },
              { href: "/account/profile", label: "Profile", testid: "profile-link" },
            ].map((l) => (
              <li key={l.href} className="flex-none">
                <LocalizedClientLink
                  href={l.href}
                  className="block rounded-full border border-ui-border-base px-4 py-2"
                  data-testid={l.testid}
                >
                  {l.label}
                </LocalizedClientLink>
              </li>
            ))}
            <li className="flex-none">
              <button
                type="button"
                className="block rounded-full border border-ui-border-base px-4 py-2 text-ui-fg-subtle"
                onClick={handleLogout}
                data-testid="logout-button"
              >
                Log out
              </button>
            </li>
          </ul>
        )}
      </div>
      <div className="hidden small:block" data-testid="account-nav">
        <div>
          <div className="pb-4">
            <h3 className="text-base-semi">Account</h3>
          </div>
          <div className="text-base-regular">
            <ul className="flex mb-0 justify-start items-start flex-col gap-y-4">
              <li>
                <AccountNavLink
                  href="/account"
                  route={route!}
                  data-testid="overview-link"
                >
                  Overview
                </AccountNavLink>
              </li>
              <li>
                <AccountNavLink
                  href="/account/profile"
                  route={route!}
                  data-testid="profile-link"
                >
                  Profile
                </AccountNavLink>
              </li>
              <li>
                <AccountNavLink
                  href="/account/addresses"
                  route={route!}
                  data-testid="addresses-link"
                >
                  Addresses
                </AccountNavLink>
              </li>
              <li>
                <AccountNavLink
                  href="/account/orders"
                  route={route!}
                  data-testid="orders-link"
                >
                  Orders
                </AccountNavLink>
              </li>
              <li>
                <AccountNavLink
                  href="/account/designs"
                  route={route!}
                  data-testid="designs-link"
                >
                  My Designs
                </AccountNavLink>
              </li>
              <li>
                <AccountNavLink
                  href="/account/store-credit"
                  route={route!}
                  data-testid="store-credit-link"
                >
                  Store credit
                </AccountNavLink>
              </li>
              <li className="text-grey-700">
                <button
                  type="button"
                  onClick={handleLogout}
                  data-testid="logout-button"
                >
                  Log out
                </button>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}

type AccountNavLinkProps = {
  href: string
  route: string
  children: React.ReactNode
  "data-testid"?: string
}

const AccountNavLink = ({
  href,
  route,
  children,
  "data-testid": dataTestId,
}: AccountNavLinkProps) => {
  const { countryCode }: { countryCode: string } = useParams()

  const active = route.split(countryCode)[1] === href
  return (
    <LocalizedClientLink
      href={href}
      className={clx("text-ui-fg-subtle hover:text-ui-fg-base", {
        "text-ui-fg-base font-semibold": active,
      })}
      data-testid={dataTestId}
    >
      {children}
    </LocalizedClientLink>
  )
}

export default AccountNav
