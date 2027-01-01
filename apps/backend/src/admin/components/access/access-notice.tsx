import { Skeleton, Text } from "@medusajs/ui"

import { useAccessMe } from "../../hooks/api/access"

/** One line at the top of each roles screen: which mode the server is in, and what this person may change. */
export const AccessNotice = () => {
  const { data, isLoading } = useAccessMe()
  if (isLoading) return <Skeleton className="h-10 w-full" />
  const me = data?.access
  if (!me) return null
  const mode =
    me.mode === "on"
      ? "Roles are switched on: each person can do only what their role allows."
      : me.mode === "off"
        ? "Roles are switched off on this server. Nothing is refused and nothing is recorded."
        : "Roles are being watched, not enforced. Everyone can still do their usual work. Only two things are refused: Company & investors, and changing roles, access scopes, API keys or connected apps. Both need Full access."
  return (
    <div className="bg-ui-bg-subtle border-ui-border-base flex flex-col gap-y-1 rounded-lg border px-4 py-3">
      <Text size="small">{mode}</Text>
      {!me.full_access && me.mode !== "off" && (
        <Text size="small" className="text-ui-fg-subtle">
          You can look at this page but not change it. Ask {me.ask.length ? me.ask.join(" or ") : "a person with Full access"}.
        </Text>
      )}
    </div>
  )
}
