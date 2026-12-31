import { bounceAlert, flagBouncedNotification } from "../flag-bounced-notification"

/**
 * 2026-12-03 — order #5024's confirmation hard-bounced (a mistyped address); we suppressed the address and the row still
 * read "success", so nobody knew she had no confirmation.
 */
const logger = { warn: jest.fn(), info: jest.fn() }

const scopeWith = (rows: any[]) => {
  const updateNotifications = jest.fn(async () => ({}))
  const createNotifications = jest.fn(async () => [])
  const listNotifications = jest.fn(async () => rows)
  return {
    updateNotifications,
    createNotifications,
    listNotifications,
    scope: {
      resolve: (key: string) => {
        if (key === "logger") return logger
        if (key === "notification") return { listNotifications, updateNotifications, createNotifications }
        throw new Error(`unexpected resolve ${key}`)
      },
    },
  }
}

const sentConfirmation = { id: "noti_1", template: "order-placed", to: "buyer@example.com", channel: "email", status: "success" }

beforeEach(() => jest.clearAllMocks())

describe("bounceAlert", () => {
  it("names the email in plain words and says what to do", () => {
    const a = bounceAlert("order-placed", "buyer@example.com", "hard_bounce")
    expect(a.title).toBe("Bounced: order confirmation to buyer@example.com")
    expect(a.description).toMatch(/correct it on the order, and send the email again/)
    expect(a.marks_failed).toBe(true)
  })

  it("a soft bounce warns but does not call the email failed", () => {
    expect(bounceAlert("order-placed", "a@b.co", "soft_bounce").marks_failed).toBe(false)
  })

  it("a spam complaint is a failure and says the address is suppressed", () => {
    const a = bounceAlert("order-placed", "a@b.co", "spam_complaint")
    expect(a.marks_failed).toBe(true)
    expect(a.description).toMatch(/suppressed/)
  })

  it("an unknown template or no match still produces a readable alert", () => {
    expect(bounceAlert("weekly-digest", "a@b.co", "hard_bounce").title).toBe('Bounced: "weekly-digest" email to a@b.co')
    expect(bounceAlert(null, "a@b.co", "hard_bounce").title).toBe("Bounced: an email to a@b.co")
  })
})

describe("flagBouncedNotification", () => {
  it("marks the exact sent email failed and alerts the admin feed (the order #5024 case)", async () => {
    const t = scopeWith([sentConfirmation])
    const out = await flagBouncedNotification(t.scope, {
      email_id: "01a23b6d-9189-7cd9-b436-3353bdfe6dc4",
      email: "buyer@example.com",
      reason: "hard_bounce",
    })
    expect(t.listNotifications).toHaveBeenCalledWith(
      { external_id: "01a23b6d-9189-7cd9-b436-3353bdfe6dc4" },
      expect.anything()
    )
    expect(t.updateNotifications).toHaveBeenCalledWith({ id: "noti_1", status: "failure" })
    const feed = (t.createNotifications.mock.calls[0] as any)[0][0]
    expect(feed).toMatchObject({ channel: "feed", template: "admin-ui" })
    expect(feed.data.title).toBe("Bounced: order confirmation to buyer@example.com")
    expect(out).toEqual({ matched: 1, alerted: true })
  })

  it("a soft bounce alerts without marking anything failed", async () => {
    const t = scopeWith([sentConfirmation])
    await flagBouncedNotification(t.scope, { email_id: "e1", email: "a@b.co", reason: "soft_bounce" })
    expect(t.updateNotifications).not.toHaveBeenCalled()
    expect(t.createNotifications).toHaveBeenCalled()
  })

  it("with no email id it does not query by an empty filter, and still alerts", async () => {
    const t = scopeWith([sentConfirmation])
    const out = await flagBouncedNotification(t.scope, { email_id: null, email: "a@b.co", reason: "hard_bounce" })
    expect(t.listNotifications).not.toHaveBeenCalled()
    expect(t.updateNotifications).not.toHaveBeenCalled()
    expect(out).toEqual({ matched: 0, alerted: true })
  })

  it("never throws: a broken feed write is logged, the webhook carries on", async () => {
    const t = scopeWith([sentConfirmation])
    t.createNotifications.mockRejectedValueOnce(new Error("db down"))
    const out = await flagBouncedNotification(t.scope, { email_id: "e1", email: "a@b.co", reason: "hard_bounce" })
    expect(out.alerted).toBe(false)
    expect(logger.warn).toHaveBeenCalled()
  })
})
