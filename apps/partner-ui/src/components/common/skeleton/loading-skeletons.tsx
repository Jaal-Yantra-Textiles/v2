import { Container, clx } from "@medusajs/ui"
import { ComponentProps } from "react"

import { LoadingRegion } from "./loading-region"
import { RowsSkeleton } from "./rows-skeleton"
import { GeneralSectionSkeleton, HeadingSkeleton, Skeleton, TextSkeleton } from "./skeleton"

/**
 * The shapes for a first load. Pick the one closest to what will be drawn, so
 * the page does not jump. Show them only while there is no data yet
 * (`isPending`), never on a background refresh, and check the error first.
 */

const range = (n: number) => Array.from({ length: n }, (_, i) => i)

/** Rows of a list, inside a container whose heading is already drawn. */
export const ListSkeleton = ({ thumbnail, ...props }: ComponentProps<typeof RowsSkeleton> & { thumbnail?: boolean }) => (
  <LoadingRegion>
    {thumbnail ? (
      <div className="flex flex-col divide-y" aria-hidden>
        {range(props.rows ?? 3).map((i) => (
          <div key={i} className={clx("flex items-center gap-x-4", props.className ?? "px-6 py-4")}>
            <Skeleton className="h-10 w-10 shrink-0 rounded-md" />
            <div className="flex min-w-0 flex-col gap-y-1 overflow-hidden">
              <TextSkeleton characters={14} />
              <TextSkeleton characters={22} />
            </div>
          </div>
        ))}
      </div>
    ) : (
      <RowsSkeleton {...props} />
    )}
  </LoadingRegion>
)

/** One whole section: heading and rows in their own container. */
export const SectionSkeleton = ({ rows = 3, amount }: { rows?: number; amount?: boolean }) => (
  <Container className="divide-y p-0">
    <div className="px-6 py-4" aria-hidden>
      <HeadingSkeleton level="h2" characters={16} />
    </div>
    <ListSkeleton rows={rows} amount={amount} />
  </Container>
)

/** Labels and inputs of a form, in a drawer, a modal body or a section. */
export const FormSkeleton = ({ fields = 4, className = "p-6" }: { fields?: number; className?: string }) => (
  <LoadingRegion className={clx("flex flex-col gap-y-4", className)}>
    {range(fields).map((i) => (
      <div key={i} className="flex flex-col gap-y-1.5" aria-hidden>
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-full rounded-md" />
      </div>
    ))}
  </LoadingRegion>
)

/** Cards in a grid. Pass the grid classes the real cards use. */
export const CardGridSkeleton = ({
  cards = 6,
  className = "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3",
  cardClassName = "h-40",
  picture,
}: {
  cards?: number
  className?: string
  cardClassName?: string
  /** A photo on top, then a few lines and a button, like a product card. */
  picture?: boolean
}) => (
  <LoadingRegion className={className}>
    {range(cards).map((i) =>
      picture ? (
        <div key={i} className="overflow-hidden rounded-lg border" aria-hidden>
          <Skeleton className="aspect-[4/3] h-auto w-full rounded-none" />
          <div className="flex flex-col gap-y-2 p-4">
            <TextSkeleton characters={16} />
            <TextSkeleton characters={10} />
            <TextSkeleton characters={20} />
            <Skeleton className="mt-2 h-7 w-full rounded-md" />
          </div>
        </div>
      ) : (
        <Skeleton key={i} className={clx("w-full rounded-lg", cardClassName)} />
      )
    )}
  </LoadingRegion>
)

/** A focus modal whose header, body and footer all wait for the data. */
export const FocusModalSkeleton = ({ body = "form" }: { body?: "form" | "table" }) => (
  <LoadingRegion className="flex h-full flex-col overflow-hidden">
    <div className="flex h-[52px] shrink-0 items-center border-b px-4" aria-hidden>
      <Skeleton className="h-7 w-32 rounded-md" />
    </div>
    {body === "table" ? (
      <div className="flex flex-1 flex-col divide-y overflow-hidden" aria-hidden>
        {range(12).map((i) => (
          <Skeleton key={i} className="h-10 w-full shrink-0 rounded-none" />
        ))}
      </div>
    ) : (
      <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-y-6 overflow-hidden px-6 py-10 md:py-16" aria-hidden>
        <HeadingSkeleton characters={16} />
        {range(4).map((i) => (
          <div key={i} className="flex flex-col gap-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-9 w-full rounded-md" />
          </div>
        ))}
      </div>
    )}
    <div className="flex shrink-0 justify-end gap-x-2 border-t p-4" aria-hidden>
      <Skeleton className="h-7 w-16 rounded-md" />
      <Skeleton className="h-7 w-16 rounded-md" />
    </div>
  </LoadingRegion>
)

/** The whole app frame, while we check who is signed in. */
export const AppShellSkeleton = () => (
  <LoadingRegion className="flex h-dvh overflow-hidden">
    <div className="hidden w-[220px] shrink-0 flex-col gap-y-4 border-r p-3 lg:flex" aria-hidden>
      <Skeleton className="h-8 w-full rounded-md" />
      {range(7).map((i) => (
        <Skeleton key={i} className="h-5 w-3/4" />
      ))}
    </div>
    <div className="flex flex-1 flex-col" aria-hidden>
      <div className="flex h-[49px] shrink-0 items-center border-b px-3">
        <Skeleton className="h-5 w-32" />
      </div>
      <div className="flex flex-col gap-y-3 p-3">
        <GeneralSectionSkeleton rowCount={2} />
        <GeneralSectionSkeleton rowCount={5} />
      </div>
    </div>
  </LoadingRegion>
)
