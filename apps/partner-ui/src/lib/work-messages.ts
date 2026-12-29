export type WorkMessage = {
  id: string
  kind: "message" | "reminder" | "reply"
  text: string
  from: { id: string; name: string }
  to: { id: string; name: string }
  mine: boolean
  can_reply: boolean
  reply_to_id: string | null
  created_at: string
  /** Only on the viewer's own messages: which channels it went out on, in the server's words. */
  delivery: { summary: string } | null
}

type May = { allowed: boolean; reason: string | null }

export type WorkMessagesView = {
  about: { type: string; id: string; label: string }
  role: "producer" | "maker"
  other: { id: string; name: string }
  can_message: May
  can_remind: May
  /** Oldest first. */
  messages: WorkMessage[]
}

export const MAX_WORK_MESSAGE = 500

/** The message a maker's answer goes to: the newest one that can still be answered. */
export const messageToAnswer = (messages: WorkMessage[]): WorkMessage | null =>
  [...messages].reverse().find((m) => m.can_reply) ?? null

/** True while the newest message to the viewer has no answer from them. */
export const awaitsAnswer = (messages: WorkMessage[]): boolean => {
  const to = messageToAnswer(messages)
  return !!to && !messages.some((m) => m.mine && m.reply_to_id === to.id)
}

/** What the section offers. Nothing at all for work with no messages and nobody who may write. */
export const messageActions = (view: WorkMessagesView) => ({
  write: view.role === "producer" && view.can_message.allowed,
  remind: view.role === "producer" && view.can_remind.allowed,
  answer: view.role === "maker" && !!messageToAnswer(view.messages),
  hidden: !view.messages.length && !view.can_message.allowed && !view.can_remind.allowed,
})
