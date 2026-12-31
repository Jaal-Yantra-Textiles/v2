import { Alert } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useLocation } from "react-router-dom"

import { useThisPageNeedsUpdate } from "../../../lib/client/needs-update"

/** Above a page that the shop's own server is too old to answer. */
export const NeedsUpdateNotice = () => {
  const { t } = useTranslation()
  useLocation() // render again on every move
  if (!useThisPageNeedsUpdate()) return null
  return (
    <Alert variant="warning" className="w-full" data-testid="server-needs-update">
      {t("partner.dedicated.needsUpdate")}
    </Alert>
  )
}
