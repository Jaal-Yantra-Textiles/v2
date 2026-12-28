import { ageDays, sortAsks, type PartnerAsk } from "../partner-asks"

const a = (over: Partial<PartnerAsk>): PartnerAsk => ({
  id: over.id ?? "task:x",
  kind: "task",
  title: "t",
  line: null,
  priority: "normal",
  since: null,
  due_at: null,
  age_days: null,
  resource_type: "task",
  resource_id: "x",
  related: {},
  web_path: "/tasks/x",
  app: { screen: "task", id: "x" },
  ...over,
})

describe("partner asks — pure helpers", () => {
  it("ageDays counts whole days and never goes negative", () => {
    const now = new Date("2026-12-28T12:00:00Z")
    expect(ageDays(null, now)).toBeNull()
    expect(ageDays("2026-12-28T11:00:00Z", now)).toBe(0)
    expect(ageDays("2026-12-25T12:00:00Z", now)).toBe(3)
    expect(ageDays("2027-01-01T00:00:00Z", now)).toBe(0)
  })

  it("orders high before normal, then soonest due date, then newest", () => {
    const sorted = sortAsks([
      a({ id: "n-old", since: "2026-12-01T00:00:00Z" }),
      a({ id: "n-new", since: "2026-12-20T00:00:00Z" }),
      a({ id: "n-due-late", due_at: "2027-01-10T00:00:00Z" }),
      a({ id: "n-due-soon", due_at: "2026-12-30T00:00:00Z" }),
      a({ id: "h-old", priority: "high", since: "2026-11-01T00:00:00Z" }),
      a({ id: "h-new", priority: "high", since: "2026-12-27T00:00:00Z" }),
    ])
    expect(sorted.map((x) => x.id)).toEqual(["h-new", "h-old", "n-due-soon", "n-due-late", "n-new", "n-old"])
  })

  it("is stable on full ties and does not mutate its input", () => {
    const input = [a({ id: "b" }), a({ id: "a" })]
    expect(sortAsks(input).map((x) => x.id)).toEqual(["a", "b"])
    expect(input.map((x) => x.id)).toEqual(["b", "a"])
  })
})
