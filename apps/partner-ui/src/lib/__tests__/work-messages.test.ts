import { describe, expect, it } from "vitest"

import {
  awaitsAnswer,
  messageActions,
  messageToAnswer,
  type WorkMessage,
  type WorkMessagesView,
} from "../work-messages"

const yes = { allowed: true, reason: null }
const no = { allowed: false, reason: "This job is finished." }
const msg = (id: string, over: Partial<WorkMessage> = {}): WorkMessage => ({
  id,
  kind: "message",
  text: "Hello",
  from: { id: "p", name: "Neel Studio" },
  to: { id: "m", name: "Asha Tailoring" },
  mine: false,
  can_reply: true,
  reply_to_id: null,
  created_at: "2026-12-29T10:00:00Z",
  delivery: null,
  ...over,
})
const answer = (id: string, to: string) => msg(id, { kind: "reply", mine: true, can_reply: false, reply_to_id: to })
const view = (over: Partial<WorkMessagesView>): WorkMessagesView => ({
  about: { type: "production_run", id: "run", label: "Field shirt" },
  role: "producer",
  other: { id: "m", name: "Asha Tailoring" },
  can_message: yes,
  can_remind: yes,
  messages: [],
  ...over,
})

describe("messages on shared work", () => {
  it("answers the newest message, not the first", () => {
    expect(messageToAnswer([msg("a"), msg("b"), answer("c", "b")])?.id).toBe("b")
    expect(messageToAnswer([msg("old", { can_reply: false })])).toBeNull()
  })

  it("waits for an answer until the newest message has one", () => {
    expect(awaitsAnswer([msg("a")])).toBe(true)
    expect(awaitsAnswer([msg("a"), answer("b", "a")])).toBe(false)
    expect(awaitsAnswer([msg("a"), answer("b", "a"), msg("c")])).toBe(true)
  })

  it("lets the producer write and remind, and the maker only answer", () => {
    expect(messageActions(view({}))).toEqual({ write: true, remind: true, answer: false, hidden: false })
    const maker = view({ role: "maker", can_message: no, can_remind: no })
    expect(messageActions(maker).hidden).toBe(true)
    expect(messageActions({ ...maker, messages: [msg("a")] })).toEqual({
      write: false,
      remind: false,
      answer: true,
      hidden: false,
    })
  })

  it("is not shown on finished work nobody wrote about, and stays readable where they did", () => {
    const done = view({ can_message: no, can_remind: no })
    expect(messageActions(done).hidden).toBe(true)
    expect(messageActions({ ...done, messages: [msg("a")] })).toMatchObject({ hidden: false, write: false })
  })
})
