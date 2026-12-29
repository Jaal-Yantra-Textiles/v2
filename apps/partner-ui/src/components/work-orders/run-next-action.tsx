import { Button, Heading, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { getRunNextAction, type RunActionKey } from "../../lib/run-phase"

/**
 * The one thing the partner has to do, at the top of the page (#2018).
 *
 * Founder's ask: *"move the action first where they see what they have to
 * do"*. Everything the partner must DO used to sit at the bottom of nine
 * stacked sections, inside the largest file in the app.
 *
 * 🔑 This REPLACES two separate derivations of the same state: the header's
 * `primaryAction` chain (the button) and a stage-guidance helper (a banner saying
 * the same thing in words, computed independently). One state, described twice,
 * is how they drift; the label and the sentence under it now come from the same
 * call.
 *
 * Presentational only — the mutations, confirmation prompts and forms stay in
 * the card, which owns them. This decides WHAT to offer, never how to run it.
 */
export const RunNextAction = ({
  run,
  isSample,
  actionable,
  isPending,
  reworkOpen,
  onAction,
  onDecline,
  pay,
}: {
  run: any
  isSample?: boolean
  /** false when the partner's design assignment is cancelled — no actions. */
  actionable?: boolean
  isPending?: boolean
  /** The pieces came back to be redone: the Quality section carries the action. */
  reworkOpen?: boolean
  onAction: (key: RunActionKey) => void
  /** Turning the job down. Offered beside Accept only. */
  onDecline?: () => void
  /** What the job pays, shown while it can still be turned down. */
  pay?: { amount: string; pieces: number | null } | null
}) => {
  const { t } = useTranslation()
  const action = getRunNextAction(run, { isSample, actionable })

  if (!action) {
    // Nothing is owed. Say so plainly rather than rendering an empty block —
    // silence reads as "still loading", and a settled run must never show a
    // button (that is how work gets done twice).
    const status = String(run?.status || "")
    const doneKey =
      status === "cancelled"
        ? "partner.workOrders.nextAction.noneCancelled"
        : "partner.workOrders.nextAction.noneDone"
    if ((status !== "cancelled" && status !== "completed") || reworkOpen) {
      return null
    }
    return (
      <div className="bg-ui-bg-subtle px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          {t(doneKey)}
        </Text>
      </div>
    )
  }

  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-y-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        {/* The heading names the STAGE, the button names the ACT. Both read
            `action.labelKey` at first and the phone showed "Accept this run"
            twice, stacked. */}
        <Heading level="h3">{t("partner.workOrders.nextAction.heading")}</Heading>
        <Text size="small" className="text-ui-fg-subtle mt-1">
          {t(action.descriptionKey)}
        </Text>
        {action.key === "accept" && pay ? (
          <Text size="small" weight="plus" className="mt-1">
            {pay.pieces
              ? t("partner.workOrders.nextAction.pay", { amount: pay.amount, count: pay.pieces })
              : pay.amount}
          </Text>
        ) : null}
      </div>
      {/* Full-width on a phone — the primary action should not be a small
          target wedged beside text at 400px. */}
      <div className="flex w-full shrink-0 flex-col-reverse gap-2 sm:w-auto sm:flex-row">
        {action.key === "accept" && onDecline ? (
          <Button size="large" variant="secondary" disabled={isPending} onClick={onDecline} className="w-full sm:w-auto">
            {t("partner.workOrders.decline.button")}
          </Button>
        ) : null}
        <Button size="large" isLoading={isPending} onClick={() => onAction(action.key)} className="w-full sm:w-auto">
          {t(action.labelKey)}
        </Button>
      </div>
    </div>
  )
}
