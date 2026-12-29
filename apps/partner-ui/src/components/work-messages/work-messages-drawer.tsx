import { Button, Drawer, Label, Text, Textarea, clx } from "@medusajs/ui"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { useSendWorkMessage, useWorkMessages, type WorkMessageRef } from "../../hooks/api/partner-work-messages"
import { useDate } from "../../hooks/use-date"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { MAX_WORK_MESSAGE, messageToAnswer, type WorkMessage } from "../../lib/work-messages"
import { ListSkeleton } from "../common/skeleton"

/**
 * Every message on one piece of work, and the box to write in. The producer
 * writes or reminds; the maker answers. What happened to a message is said in
 * the server's own words: it knows which channels it used, never who read it.
 */
export const WorkMessagesDrawer = ({
  about,
  kind = "message",
  onClose,
}: {
  about: WorkMessageRef
  /** `reminder` opens with a line already written, which can be changed. */
  kind?: "message" | "reminder"
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const { data, error } = useWorkMessages(about)
  const send = useSendWorkMessage()
  const [text, setText] = useState(() => (kind === "reminder" ? t("partner.workMessages.reminderText") : ""))
  const [mode, setMode] = useState(kind)
  // One key per message written here, so a second tap or a retry never sends it twice.
  const [key, setKey] = useState(() => crypto.randomUUID())
  const end = useRef<HTMLDivElement>(null)
  const count = data?.messages.length ?? 0
  const lastSent = data?.messages.filter((m) => m.mine).pop()?.id
  useEffect(() => end.current?.scrollIntoView({ block: "nearest" }), [count])

  const replyTo = data?.role === "maker" ? messageToAnswer(data.messages) : null
  const may = mode === "reminder" ? data?.can_remind : data?.can_message
  const canWrite = data?.role === "maker" ? !!replyTo : !!may?.allowed

  const submit = async () => {
    try {
      await send.mutateAsync(
        replyTo
          ? { kind: "reply", reply_to: replyTo.id, text, request_key: key }
          : { kind: mode, ref: about, text, request_key: key }
      )
      setText("")
      setMode("message")
      setKey(crypto.randomUUID())
    } catch {
      // Said under the box; what was written stays.
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>
            {data ? t("partner.workMessages.with", { name: data.other.name }) : t("partner.workMessages.heading")}
          </Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">{data?.about.label}</Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          {error ? (
            <Text size="small" className="text-ui-fg-error">
              {extractErrorMessage(error)}
            </Text>
          ) : !data ? (
            <ListSkeleton rows={2} className="" />
          ) : (
            <>
              {count ? (
                <ol className="flex flex-col gap-y-3">
                  {data.messages.map((m) => (
                    <Message key={m.id} message={m} latest={m.id === lastSent} />
                  ))}
                </ol>
              ) : null}
              <div ref={end} />
              {canWrite ? (
                <div className="flex flex-col gap-y-2">
                  <Label size="small" weight="plus" htmlFor="work-message">
                    {t(
                      replyTo
                        ? "partner.workMessages.yourAnswer"
                        : mode === "reminder"
                        ? "partner.workMessages.yourReminder"
                        : "partner.workMessages.yourMessage"
                    )}
                  </Label>
                  <Textarea
                    id="work-message"
                    rows={4}
                    maxLength={MAX_WORK_MESSAGE}
                    value={text}
                    aria-invalid={send.isError}
                    onChange={(e) => {
                      setText(e.target.value)
                      if (send.isError) send.reset()
                    }}
                  />
                  {send.isError ? (
                    <Text size="small" className="text-ui-fg-error" role="alert">
                      {extractErrorMessage(send.error)}
                    </Text>
                  ) : (
                    <Text size="small" className="text-ui-fg-subtle">
                      {t("partner.workMessages.hint")}
                    </Text>
                  )}
                </div>
              ) : data.role === "producer" && may?.reason ? (
                <Text size="small" className="text-ui-fg-subtle">
                  {may.reason}
                </Text>
              ) : null}
            </>
          )}
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.close")}
          </Button>
          {canWrite ? (
            <Button size="small" disabled={!text.trim()} isLoading={send.isPending} onClick={() => void submit()}>
              {t("partner.workMessages.send")}
            </Button>
          ) : null}
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

/** How it went out is said on the newest one sent; on every message it would bury the thread. */
const Message = ({ message: m, latest }: { message: WorkMessage; latest: boolean }) => {
  const { t } = useTranslation()
  const { getRelativeDate } = useDate()
  return (
    <li className={clx("rounded-lg px-4 py-3", m.mine ? "bg-ui-bg-subtle ml-6" : "shadow-borders-base mr-6")}>
      <Text size="xsmall" className="text-ui-fg-muted">
        {[
          m.mine ? t("partner.workMessages.you") : m.from.name,
          m.kind === "reminder" ? t("partner.workMessages.reminder") : null,
          getRelativeDate(m.created_at),
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
      <Text size="small" className="whitespace-pre-line break-words">
        {m.text}
      </Text>
      {latest && m.delivery?.summary ? (
        <Text size="xsmall" className="text-ui-fg-subtle mt-2">
          {m.delivery.summary}
        </Text>
      ) : null}
    </li>
  )
}
