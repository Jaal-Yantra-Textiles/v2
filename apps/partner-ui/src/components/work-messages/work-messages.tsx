import { Button, Heading, Text, clx } from "@medusajs/ui"
import { useRef, useState, type MouseEvent } from "react"
import { useTranslation } from "react-i18next"

import { useWorkMessages, type WorkMessageRef } from "../../hooks/api/partner-work-messages"
import { useDate } from "../../hooks/use-date"
import { awaitsAnswer, messageActions } from "../../lib/work-messages"
import { WorkMessagesDrawer } from "./work-messages-drawer"

/**
 * The messages on one piece of work, in a few lines: the newest one, and
 * "Message maker" / "Remind" (producer) or "Answer" (maker). Draws nothing for
 * work where nothing was written and nothing can be, so pass padding in.
 */
export const WorkMessages = ({ about, className }: { about: WorkMessageRef; className?: string }) => {
  const { t } = useTranslation()
  const { getRelativeDate } = useDate()
  const { data } = useWorkMessages(about)
  const [open, setOpen] = useState<"message" | "reminder" | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const openAs = (kind: "message" | "reminder") => (e: MouseEvent<HTMLElement>) => {
    opener.current = e.currentTarget
    setOpen(kind)
  }
  const close = () => {
    setOpen(null)
    // Back to where they were, once the drawer has let go of the focus.
    setTimeout(() => opener.current?.focus())
  }
  if (!data) return null
  const can = messageActions(data)
  if (can.hidden) return null
  const last = data.messages[data.messages.length - 1]

  return (
    <div className={clx("flex flex-col gap-y-3", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading level="h3">{t("partner.workMessages.heading")}</Heading>
        <div className="flex items-center gap-2">
          {can.remind ? (
            <Button type="button" size="small" variant="transparent" onClick={openAs("reminder")}>
              {t("partner.workMessages.remind")}
            </Button>
          ) : null}
          {can.write || can.answer ? (
            <Button type="button" size="small" variant="secondary" onClick={openAs("message")}>
              {can.write
                ? t("partner.workMessages.messageMaker")
                : t(awaitsAnswer(data.messages) ? "partner.workMessages.answer" : "partner.workMessages.writeAgain")}
            </Button>
          ) : null}
        </div>
      </div>
      {last ? (
        <button
          type="button"
          className="focus-visible:shadow-borders-focus rounded text-left outline-none"
          aria-label={t("partner.workMessages.seeAll")}
          onClick={openAs("message")}
        >
          <Text size="xsmall" className="text-ui-fg-muted">
            {last.mine ? t("partner.workMessages.you") : last.from.name} · {getRelativeDate(last.created_at)}
          </Text>
          <Text size="small" className="line-clamp-2 break-words">
            {last.text}
          </Text>
          {data.messages.length > 1 ? (
            <Text size="small" className="text-ui-fg-interactive mt-1">
              {t("partner.workMessages.seeAllCount", { count: data.messages.length })}
            </Text>
          ) : null}
        </button>
      ) : null}
      {open ? <WorkMessagesDrawer about={about} kind={open} onClose={close} /> : null}
    </div>
  )
}
