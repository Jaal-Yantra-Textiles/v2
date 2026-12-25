import type { INavItem } from "../nav-item"

/**
 * #343 — the "Dedicated server" settings entry, only for a partner whose shop
 * runs on its own server (any instance state but "none"). Everyone else never
 * sees it.
 */
export const dedicatedSettingsRoute = (hasInstance: boolean, label: string): INavItem[] =>
  hasInstance ? [{ label, to: "/settings/dedicated" }] : []
