import {
  RENEWAL_REMINDERS_KEY,
  renewalEmailData,
  renewalReminderStage,
  sendRenewalReminder,
} from "../partner-plan-renewal-email"

const NOW = new Date("2026-12-09T00:00:00Z")
const DAY = 24 * 60 * 60 * 1000
const growth = { name: "Your own payment account", price: 1000, currency_code: "inr" }
const sub = (over: Record<string, any> = {}) => ({
  id: "psub_1",
  partner_id: "partner_1",
  status: "active",
  current_period_end: new Date(NOW.getTime() + 2 * DAY).toISOString(),
  plan: growth,
  metadata: null,
  ...over,
})

describe("renewalReminderStage", () => {
  it("upcoming: an active paid plan ending within 3 days, not before", () => {
    expect(renewalReminderStage(sub(), NOW)).toBe("upcoming")
    expect(renewalReminderStage(sub({ current_period_end: new Date(NOW.getTime() + 5 * DAY) }), NOW)).toBeNull()
  })
  it("due, then final 5 days after the period ended", () => {
    const ended = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString()
    expect(renewalReminderStage(sub({ status: "past_due", current_period_end: ended(0) }), NOW)).toBe("due")
    expect(renewalReminderStage(sub({ status: "past_due", current_period_end: ended(4) }), NOW)).toBe("due")
    expect(renewalReminderStage(sub({ status: "past_due", current_period_end: ended(5) }), NOW)).toBe("final")
  })
  it("ended: only a recent expiry", () => {
    const ended = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString()
    expect(renewalReminderStage(sub({ status: "expired", current_period_end: ended(8) }), NOW)).toBe("ended")
    expect(renewalReminderStage(sub({ status: "expired", current_period_end: ended(40) }), NOW)).toBeNull()
  })
  it("never mails a free plan (starter renews itself)", () => {
    expect(renewalReminderStage(sub({ plan: { price: 0 } }), NOW)).toBeNull()
    expect(renewalReminderStage(sub({ status: "past_due", plan: { price: 0 } }), NOW)).toBeNull()
  })
})

describe("renewalEmailData", () => {
  it("states the amount, the due date and the switch-off date (7 days later)", () => {
    const d = renewalEmailData(
      sub({ status: "past_due", current_period_end: "2026-12-08T00:00:00Z" }),
      "due",
      { name: "Loomcraft Fabric Studio", first_name: "Asha" },
      "https://partner.jaalyantra.com/"
    )
    expect(d.amount).toBe("₹1,000")
    expect(d.period_end).toBe("8 December 2026")
    expect(d.switch_off_date).toBe("15 December 2026")
    expect(d.pay_url).toBe("https://partner.jaalyantra.com/settings/plan")
    expect(d.is_due).toBe(true)
  })
})

describe("sendRenewalReminder", () => {
  const containerWith = (admins: any[]) => {
    const createNotifications = jest.fn()
    const container = {
      resolve: (key: string) => {
        if (key === "logger") return { info: jest.fn(), warn: jest.fn() }
        if (key === "query")
          return { graph: jest.fn().mockResolvedValue({ data: [{ id: "partner_1", name: "Woven", admins }] }) }
        if (key === "notification") return { createNotifications }
        throw new Error("no template row")
      },
    } as any
    return { container, createNotifications }
  }

  it("mails every active admin once and records the stage for this period", async () => {
    const { container, createNotifications } = containerWith([
      { email: "Owner@x.com", first_name: "Asha", role: "owner" },
      { email: "staff@x.com", role: "admin" },
      { email: "gone@x.com", is_active: false },
    ])
    const update = jest.fn()
    const r = await sendRenewalReminder(container, sub(), "upcoming", { updateSubscription: update })
    expect(r.sent).toBe(true)
    expect(createNotifications.mock.calls.map((c) => c[0].to)).toEqual(["owner@x.com", "staff@x.com"])
    expect(createNotifications.mock.calls[0][0].data._template_from).toBe("updates@updates.jaalyantra.com")
    expect(r.subject).toBe("Your JYT plan renews on 11 December 2026")
    const [, metadata] = update.mock.calls[0]
    expect(Object.keys(metadata[RENEWAL_REMINDERS_KEY])).toEqual(["2026-12-11:upcoming"])
  })

  it("does not mail the same stage twice in one period", async () => {
    const { container, createNotifications } = containerWith([{ email: "o@x.com" }])
    const r = await sendRenewalReminder(
      container,
      sub({ metadata: { [RENEWAL_REMINDERS_KEY]: { "2026-12-11:upcoming": "2026-12-08" } } }),
      "upcoming"
    )
    expect(r.sent).toBe(false)
    expect(createNotifications).not.toHaveBeenCalled()
  })
})
