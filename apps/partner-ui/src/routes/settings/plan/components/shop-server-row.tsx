import { Badge, Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { ListSkeleton } from "../../../../components/common/skeleton"
import { useServerStatus } from "../../../../hooks/api/dedicated"
import { StatusRow } from "../../dedicated/status-row"

/** Shared or Dedicated, in one line. The details are only there for a shop that has its own server. */
export const ShopServerRow = () => {
  const { t } = useTranslation()
  const { data, isPending } = useServerStatus()
  if (isPending) return <ListSkeleton rows={1} />
  // Could not be read: say nothing rather than guess which one it is.
  if (!data) return null
  const own = data.plan === "dedicated"
  return (
    <StatusRow
      testId="plan-server"
      label={t("partner.plan.server.label")}
      detail={own ? t("partner.plan.server.dedicatedDetail") : t("partner.plan.server.sharedDetail")}
      badge={
        <Badge color={own ? "blue" : "grey"} size="2xsmall">
          {own ? t("partner.plan.server.dedicated") : t("partner.plan.server.shared")}
        </Badge>
      }
      action={
        own ? (
          <Button size="small" variant="secondary" asChild>
            <Link to="/settings/dedicated">{t("partner.plan.server.open")}</Link>
          </Button>
        ) : null
      }
    />
  )
}
