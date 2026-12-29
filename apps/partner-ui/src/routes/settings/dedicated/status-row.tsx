import { Text } from "@medusajs/ui"
import type { ReactNode } from "react"

/** One line of a settings card: what it is, where it stands, a badge and maybe a button. */
export const StatusRow = ({
  testId,
  label,
  detail,
  badge,
  action,
}: {
  testId: string
  label: string
  detail?: ReactNode
  badge?: ReactNode
  action?: ReactNode
}) => (
  <div
    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-4 sm:flex-nowrap"
    data-testid={testId}
  >
    <div className="flex min-w-0 basis-40 grow flex-col">
      <Text size="small" weight="plus" className="text-ui-fg-base">
        {label}
      </Text>
      {detail ? (
        <Text size="small" className="text-ui-fg-subtle break-words">
          {detail}
        </Text>
      ) : null}
    </div>
    {badge || action ? (
      <div className="flex shrink-0 items-center gap-x-2">
        {badge}
        {action}
      </div>
    ) : null}
  </div>
)
