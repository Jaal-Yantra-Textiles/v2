import { clx } from "@medusajs/ui"

import { TextSkeleton } from "./skeleton"

/** Title and detail lines, for the first load of a list or section inside a container that is already drawn. */
export const RowsSkeleton = ({
  rows = 3,
  amount = false,
  className = "px-6 py-4",
}: {
  rows?: number
  /** A figure on the right of each row. */
  amount?: boolean
  className?: string
}) => (
  <div className="flex flex-col divide-y" aria-hidden data-testid="rows-skeleton">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className={clx("flex items-start justify-between gap-x-4", className)}>
        <div className="flex min-w-0 flex-col gap-y-1 overflow-hidden">
          <TextSkeleton characters={14} />
          <TextSkeleton characters={22} />
        </div>
        {amount ? <TextSkeleton characters={7} /> : null}
      </div>
    ))}
  </div>
)
