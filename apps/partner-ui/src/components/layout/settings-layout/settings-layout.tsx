import { ArrowUturnLeft, MinusMini } from "@medusajs/icons"
import { clx, Divider, IconButton, Text } from "@medusajs/ui"
import { Collapsible as RadixCollapsible } from "radix-ui"
import { Fragment, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"

import { useInstanceState } from "../../../lib/client/instance"
import { useExtension } from "../../../providers/extension-provider"
import { INavItem, NavItem } from "../nav-item"
import { Shell } from "../shell"
import { UserMenu } from "../user-menu"
import { dedicatedSettingsRoute } from "./dedicated-route"

export const SettingsLayout = () => {
  return (
    <Shell>
      <SettingsSidebar />
    </Shell>
  )
}

const useSettingRoutes = (): INavItem[] => {
  const { t } = useTranslation()
  const hasInstance = useInstanceState().status !== "none"

  return useMemo(
    () => [
      { label: t("partner.settingsSidebar.store"), to: "/settings/store" },
      {
        label: t("partner.settingsSidebar.productionRuns"),
        to: "/settings/production-runs",
      },
      { label: t("partner.settingsSidebar.capabilities"), to: "/settings/capabilities" },
      { label: t("partner.settingsSidebar.regions"), to: "/settings/regions" },
      { label: t("partner.settingsSidebar.locationsShipping"), to: "/settings/locations" },
      { label: t("partner.settingsSidebar.salesChannels"), to: "/settings/sales-channels" },
      { label: t("partner.settingsSidebar.taxRegions"), to: "/settings/tax-regions" },
      { label: t("partner.settingsSidebar.returnReasons"), to: "/settings/return-reasons" },
      { label: t("partner.settingsSidebar.refundReasons"), to: "/settings/refund-reasons" },
      { label: t("partner.settingsSidebar.onboarding"), to: "/settings/onboarding" },
      { label: t("partner.settingsSidebar.people"), to: "/settings/people" },
      { label: t("partner.settingsSidebar.payments"), to: "/settings/payments" },
      // #2944 — moved here from the main menu, beside Payments.
      {
        label: t("app.nav.main.paymentSubmissions"),
        to: "/settings/payment-submissions",
      },
      { label: t("partner.settingsSidebar.paymentConfig"), to: "/settings/payment-providers" },
      // The wording of the emails the shop sends (shared and own server alike).
      { label: "Emails", to: "/settings/emails" },
      // #343 — the partner's own email (and later more) or JYT's default.
      { label: t("partner.settingsSidebar.providers", "Providers"), to: "/settings/providers" },
      ...dedicatedSettingsRoute(hasInstance, t("partner.settingsSidebar.dedicated")),
      { label: t("partner.settingsSidebar.planBilling"), to: "/settings/plan" },
      // #3062 — only a shop on its own server draws on this balance today.
      ...(hasInstance ? [{ label: t("partner.settingsSidebar.jytBalance"), to: "/settings/jyt-balance" }] : []),
      // #2732 — linked from the terms email.
      { label: "Terms", to: "/settings/terms" },
      // #2937 — AI apps (ChatGPT, Claude) connected to this account.
      { label: "Connected apps", to: "/settings/connected-apps" },
      // Two-step sign-in (authenticator-app codes) for the person signed in.
      { label: t("partner.settingsSidebar.security", "Security"), to: "/settings/security" },
    ],
    [t, hasInstance]
  )
}

const useDeveloperRoutes = (): INavItem[] => {
  const { t } = useTranslation()

  return useMemo(
    () => [],
    [t]
  )
}

const useMyAccountRoutes = (): INavItem[] => {
  const { t } = useTranslation()

  return useMemo(
    () => [
      {
        label: t("profile.domain"),
        to: "/settings/profile",
      },
    ],
    [t]
  )
}

/**
 * Ensure that the `from` prop is not another settings route, to avoid
 * the user getting stuck in a navigation loop.
 */
const getSafeFromValue = (from: string) => {
  if (from.startsWith("/settings")) {
    return "/"
  }

  return from
}

const SettingsSidebar = () => {
  const { getMenu } = useExtension()

  const routes = useSettingRoutes()
  const developerRoutes = useDeveloperRoutes()
  const myAccountRoutes = useMyAccountRoutes()
  const extensionRoutes = getMenu("settingsExtensions")

  const { t } = useTranslation()

  return (
    <aside className="relative flex flex-1 flex-col justify-between overflow-y-auto">
      <div className="bg-ui-bg-subtle sticky top-0">
        <Header />
        <div className="flex items-center justify-center px-3">
          <Divider variant="dashed" />
        </div>
      </div>
      <div className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col overflow-y-auto">
          <RadixCollapsibleSection
            label={t("app.nav.settings.general")}
            items={routes}
          />
          {developerRoutes.length > 0 && (
            <Fragment>
              <div className="flex items-center justify-center px-3">
                <Divider variant="dashed" />
              </div>
              <RadixCollapsibleSection
                label={t("app.nav.settings.developer")}
                items={developerRoutes}
              />
            </Fragment>
          )}
          <div className="flex items-center justify-center px-3">
            <Divider variant="dashed" />
          </div>
          <RadixCollapsibleSection
            label={t("app.nav.settings.myAccount")}
            items={myAccountRoutes}
          />
          {extensionRoutes.length > 0 && (
            <Fragment>
              <div className="flex items-center justify-center px-3">
                <Divider variant="dashed" />
              </div>
              <RadixCollapsibleSection
                label={t("app.nav.common.extensions")}
                items={extensionRoutes}
              />
            </Fragment>
          )}
        </div>
        <div className="bg-ui-bg-subtle sticky bottom-0">
          <UserSection />
        </div>
      </div>
    </aside>
  )
}

const Header = () => {
  const [from, setFrom] = useState("/")

  const { t } = useTranslation()
  const location = useLocation()

  useEffect(() => {
    if (location.state?.from) {
      setFrom(getSafeFromValue(location.state.from))
    }
  }, [location])

  return (
    <div className="bg-ui-bg-subtle p-3">
      <Link
        to={from}
        replace
        className={clx(
          "bg-ui-bg-subtle transition-fg flex items-center rounded-md outline-none",
          "hover:bg-ui-bg-subtle-hover",
          "focus-visible:shadow-borders-focus"
        )}
      >
        <div className="flex items-center gap-x-2.5 px-2 py-1">
          <div className="flex items-center justify-center">
            <ArrowUturnLeft className="text-ui-fg-subtle" />
          </div>
          <Text leading="compact" weight="plus" size="small">
            {t("app.nav.settings.header")}
          </Text>
        </div>
      </Link>
    </div>
  )
}

const RadixCollapsibleSection = ({
  label,
  items,
}: {
  label: string
  items: INavItem[]
}) => {
  return (
    <RadixCollapsible.Root defaultOpen className="py-3">
      <div className="px-3">
        <div className="text-ui-fg-muted flex h-7 items-center justify-between px-2">
          <Text size="small" leading="compact">
            {label}
          </Text>
          <RadixCollapsible.Trigger asChild>
            <IconButton size="2xsmall" variant="transparent" className="static">
              <MinusMini className="text-ui-fg-muted" />
            </IconButton>
          </RadixCollapsible.Trigger>
        </div>
      </div>
      <RadixCollapsible.Content>
        <div className="pt-0.5">
          <nav className="flex flex-col gap-y-0.5 px-3">
            {items.map((setting) => (
              <NavItem key={setting.to} type="setting" {...setting} />
            ))}
          </nav>
        </div>
      </RadixCollapsible.Content>
    </RadixCollapsible.Root>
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
