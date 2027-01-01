import { Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import type { Say } from "../../lib/design-plan"
import { type PortalParcel, parcelLine } from "../../lib/parcel-line"

/** "India Post NA123456789IN · Tracking not available yet", the number linked when it can be. */
export const ParcelLine = ({ parcel, className }: { parcel: PortalParcel | null | undefined; className?: string }) => {
  const { t } = useTranslation()
  const line = parcelLine(parcel, t as unknown as Say)
  if (!line) return null
  return (
    <Text size="xsmall" className={className ?? "text-ui-fg-subtle break-words"} data-testid="parcel-line">
      {line.number &&
        (line.number.href ? (
          <a href={line.number.href} target="_blank" rel="noreferrer" className="text-ui-fg-interactive hover:underline">
            {line.number.text}
          </a>
        ) : (
          line.number.text
        ))}
      {line.number && line.where ? " · " : null}
      {line.where}
    </Text>
  )
}
