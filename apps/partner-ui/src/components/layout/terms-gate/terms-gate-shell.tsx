import { Button, Heading, Text } from "@medusajs/ui"
import type { ReactNode } from "react"

/**
 * The frame both terms gates share: a fixed header, the terms scrolling in
 * the middle, and a footer that is always on screen with the tick box and the
 * button. Before this the whole card scrolled, so on a laptop the button sat
 * half off the bottom edge and the summary was a boxed card inside the card.
 */
export const TermsGateShell = ({
  testId,
  title,
  intro,
  body,
  consent,
  buttonLabel,
  buttonTestId,
  disabled,
  loading,
  onButton,
}: {
  testId: string
  title: string
  intro: string
  body: ReactNode
  consent?: ReactNode
  buttonLabel: string
  buttonTestId: string
  disabled: boolean
  loading: boolean
  onButton: () => void
}) => (
  <div
    className="bg-ui-bg-overlay fixed inset-0 z-[100] backdrop-blur-sm flex items-end justify-center sm:items-center sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby={`${testId}-title`}
    data-testid={testId}
  >
    <div className="bg-ui-bg-base shadow-elevation-modal flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-xl sm:max-h-[85vh] sm:max-w-xl sm:rounded-xl">
      <div className="border-ui-border-base flex flex-col gap-y-1 border-b px-6 py-4">
        <Heading level="h2" id={`${testId}-title`}>
          {title}
        </Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {intro}
        </Text>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{body}</div>
      <div className="border-ui-border-base bg-ui-bg-subtle flex flex-col gap-y-3 border-t px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
        <div className="min-w-0 flex-1">{consent}</div>
        <Button
          size="small"
          className="w-full shrink-0 sm:w-auto"
          onClick={onButton}
          disabled={disabled}
          isLoading={loading}
          data-testid={buttonTestId}
        >
          {buttonLabel}
        </Button>
      </div>
    </div>
  </div>
)
