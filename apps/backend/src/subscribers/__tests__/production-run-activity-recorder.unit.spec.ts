jest.mock("../../lib/notifications/create-partner-notification", () => ({
  createPartnerNotification: jest.fn(async () => undefined),
}))

import productionRunActivityRecorder from "../production-run-activity-recorder"
import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"

const run = async (name: string, data: Record<string, any>) => {
  const createProductionRunActivities = jest.fn(async (_row: any) => ({}))
  const container: any = {
    resolve: (key: string) =>
      key === "logger"
        ? { error: jest.fn(), warn: jest.fn(), info: jest.fn() }
        : { createProductionRunActivities },
  }
  await productionRunActivityRecorder({ event: { name, data }, container } as any)
  return createProductionRunActivities.mock.calls[0]?.[0] as any
}

describe("productionRunActivityRecorder — reminder cap retry (2026-10-09)", () => {
  it("does not claim a message was re-sent: the retry only restarts the count", async () => {
    const row = await run("production_run.reminder_retried_same_partner", {
      production_run_id: "prod_run_x",
      partner_id: "partner_x",
      reminder_kind: "assignment_pending",
    })
    expect(row.activity_type).toBe("lifecycle_event")
    expect(row.kind).toBe("reminder_retried_same_partner")
    expect(row.summary).not.toMatch(/re-sent/i)
    expect(row.summary).toMatch(/nothing sent/i)
    expect(row.channel).toBeNull()
    // Not a send, so the partner's bell/push is not touched either.
    expect(createPartnerNotification).not.toHaveBeenCalled()
  })
})

describe("productionRunActivityRecorder — bundles (#2500)", () => {
  it("records a design sent in a bundle as sent to partner on its own timeline", async () => {
    const row = await run("production_run.sent_in_bundle", {
      production_run_id: "prod_run_x",
      partner_id: "partner_x",
      design_id: "d_x",
    })
    expect(row.activity_type).toBe("lifecycle_event")
    expect(row.kind).toBe("sent_to_partner")
    expect(row.summary).toBe("Run sent to partner")
  })

  it("does not record the per-design fallback a second time", async () => {
    const row = await run("production_run.sent_to_partner", {
      production_run_id: "prod_run_x",
      partner_id: "partner_x",
      bundle_fallback: true,
    })
    expect(row).toBeUndefined()
  })
})

describe("productionRunActivityRecorder — bundled reminders (#2500)", () => {
  beforeEach(() => (createPartnerNotification as jest.Mock).mockClear())

  it("records a bundled design's reminder under its own kind, without a push of its own", async () => {
    const row = await run("production_run.reminder_in_bundle", {
      production_run_id: "prod_run_x",
      partner_id: "partner_x",
      reminder_kind: "assignment_pending",
      work_order_id: "order_5017",
    })
    expect(row.activity_type).toBe("reminder_sent")
    expect(row.kind).toBe("assignment_pending")
    expect(row.template_name).toBeNull()
    expect(row.payload).toMatchObject({ in_bundle: true, work_order_id: "order_5017" })
    expect(createPartnerNotification).not.toHaveBeenCalled()
  })

  it("does not record the per-design fallback reminder a second time", async () => {
    const row = await run("production_run.reminder_assignment_pending", {
      production_run_id: "prod_run_x",
      partner_id: "partner_x",
      bundle_fallback: true,
    })
    expect(row).toBeUndefined()
  })
})
