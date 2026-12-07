jest.mock("../../links/design-customer-link", () => ({ __esModule: true, default: { entryPoint: "design_customer" } }))
jest.mock("../../modules/designs", () => ({ DESIGN_MODULE: "design" }))
jest.mock("../../workflows/email", () => ({
  sendDesignAssignedEmailWorkflow: jest.fn(),
  sendDesignStatusUpdateEmailWorkflow: jest.fn(),
}))

import { joinDesignNames, readyNoticeGroups } from "../design-notices"

const row = (id: string, customer: string, kind: string, design: string, at: string) => ({
  id,
  customer_id: customer,
  kind,
  design_id: design,
  design_name: `Design ${design}`,
  created_at: at,
})

describe("design notices — one email per customer", () => {
  it("joins names the way an email reads them", () => {
    expect(joinDesignNames(["Blazer"])).toBe("Blazer")
    expect(joinDesignNames(["Blazer", "Shirts"])).toBe("Blazer and Shirts")
    expect(joinDesignNames(["Blazer", "Shirts", "Rajai"])).toBe("Blazer, Shirts and Rajai")
    expect(joinDesignNames(["A", "B", "C", "D", "E"])).toBe("A, B, C and 2 more")
    expect(joinDesignNames(["A", "A", "B"])).toBe("A and B")
  })

  it("groups a customer's notices by kind into one send, once the group has been quiet", () => {
    const now = new Date("2026-12-05T10:05:00Z")
    const rows = [
      // Sreeni: two designs assigned seconds apart → ONE email
      row("1", "sreeni", "assigned", "trouser", "2026-12-05T10:00:00Z"),
      row("2", "sreeni", "assigned", "shirt", "2026-12-05T10:00:05Z"),
      // Sreeni production started is a different email
      row("3", "sreeni", "production_started", "blazer", "2026-12-05T10:01:00Z"),
      // Rune: still collecting (newest only 20 s old)
      row("4", "rune", "production_started", "kethiya", "2026-12-05T10:02:00Z"),
      row("5", "rune", "production_started", "denim", "2026-12-05T10:04:40Z"),
    ]
    const ready = readyNoticeGroups(rows, now, 60_000)
    const key = (g: any) => `${g.customer_id}:${g.kind}`
    expect(ready.map(key).sort()).toEqual(["sreeni:assigned", "sreeni:production_started"])
    const assigned = ready.find((g) => g.kind === "assigned")!
    expect(assigned.designs.map((d) => d.design_id)).toEqual(["trouser", "shirt"])
  })

  it("counts a design notified twice in one burst once", () => {
    const now = new Date("2026-12-05T10:10:00Z")
    const ready = readyNoticeGroups(
      [
        row("1", "c", "production_started", "d1", "2026-12-05T10:00:00Z"),
        row("2", "c", "production_started", "d1", "2026-12-05T10:00:30Z"),
        row("3", "c", "production_started", "d2", "2026-12-05T10:01:00Z"),
      ],
      now
    )
    expect(ready[0].rows).toHaveLength(3) // all three marked sent
    expect(ready[0].designs.map((d) => d.design_id)).toEqual(["d1", "d2"]) // two lines in the email
  })
})
