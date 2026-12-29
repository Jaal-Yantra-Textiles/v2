import { Button } from "@medusajs/ui"
import type { ReactNode } from "react"

import { StackedDrawer } from "../../modals"

/**
 * More about something on a form, one tap away: a small link that opens a
 * drawer ON TOP of the form. Closing it (or Escape) closes only this layer;
 * the form underneath keeps everything typed, and focus returns to the link.
 *
 * Anything a person must know before agreeing (what they pay or are paid, what
 * cannot be undone, why something is blocked) stays on the form itself.
 *
 * Needs a `StackedModalProvider` above it: RouteFocusModal and RouteDrawer
 * bring one; wrap a plain Drawer's content in `<StackedModalProvider>`.
 */
export const InfoLayer = ({
  id,
  link,
  title,
  description,
  children,
}: {
  /** Unique on the form it is opened from. */
  id: string
  /** The words of the small link. */
  link: ReactNode
  title: ReactNode
  description?: ReactNode
  children: ReactNode
}) => (
  <StackedDrawer id={id}>
    <StackedDrawer.Trigger asChild>
      <Button
        type="button"
        size="small"
        variant="transparent"
        className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover -mx-2 w-fit shrink-0 px-2"
      >
        {link}
      </Button>
    </StackedDrawer.Trigger>
    <StackedDrawer.Content {...(description ? {} : { "aria-describedby": undefined })}>
      <StackedDrawer.Header>
        <StackedDrawer.Title>{title}</StackedDrawer.Title>
        {description ? (
          <StackedDrawer.Description className="txt-small text-ui-fg-subtle">{description}</StackedDrawer.Description>
        ) : null}
      </StackedDrawer.Header>
      <StackedDrawer.Body className="flex flex-1 flex-col gap-y-4 overflow-y-auto">{children}</StackedDrawer.Body>
    </StackedDrawer.Content>
  </StackedDrawer>
)
