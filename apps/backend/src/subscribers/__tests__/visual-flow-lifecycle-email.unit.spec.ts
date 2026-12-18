const run = jest.fn().mockResolvedValue({})
jest.mock("../../workflows/email", () => ({
  sendNotificationEmailWorkflow: () => ({ run }),
}))

import handler, { __testing } from "../visual-flow-lifecycle-email"

const createNotifications = jest.fn().mockResolvedValue([])
const logger = { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() }
const container: any = {
  resolve: (key: string) =>
    key === "logger" ? logger : key === "notification" ? { createNotifications } : undefined,
}

const fire = (name: string, data: Record<string, any>) =>
  handler({ event: { name, data }, container } as any)

describe("visual-flow lifecycle: starts go to the feed, failures to email", () => {
  beforeEach(() => {
    __testing.clearThrottle()
    run.mockClear()
    createNotifications.mockClear()
    process.env.VISUAL_FLOW_FAILURE_EMAIL = "ops@example.com"
  })

  it("a start writes one feed notice and sends NO email", async () => {
    await fire("visual_flow_execution.started", {
      flow_id: "vflow_1",
      flow_name: "Order WhatsApp",
      execution_id: "vexec_1",
      flow_trigger_type: "event",
      triggered_by_event: "order.placed",
    })
    expect(run).not.toHaveBeenCalled()
    expect(createNotifications).toHaveBeenCalledTimes(1)
    expect(createNotifications.mock.calls[0][0]).toMatchObject({
      channel: "feed",
      template: "admin-ui",
      data: {
        title: "Flow started: Order WhatsApp",
        metadata: { kind: "visual_flow_started", execution_id: "vexec_1" },
      },
    })
  })

  it("a scheduled flow's start writes nothing (#418 default)", async () => {
    await fire("visual_flow_execution.started", {
      flow_id: "vflow_2",
      execution_id: "vexec_2",
      flow_trigger_type: "schedule",
    })
    expect(createNotifications).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })

  it("a start still reaches the feed with no email recipient configured", async () => {
    delete process.env.VISUAL_FLOW_FAILURE_EMAIL
    const from = process.env.MAILJET_FROM_EMAIL
    delete process.env.MAILJET_FROM_EMAIL
    await fire("visual_flow_execution.started", {
      flow_id: "vflow_3",
      execution_id: "vexec_3",
      flow_trigger_type: "manual",
    })
    process.env.MAILJET_FROM_EMAIL = from
    expect(createNotifications).toHaveBeenCalledTimes(1)
  })

  it("a failure still emails, and writes no feed notice", async () => {
    await fire("visual_flow_execution.failed", {
      flow_id: "vflow_1",
      execution_id: "vexec_4",
      error_message: "Meta rejected template",
    })
    expect(run).toHaveBeenCalledTimes(1)
    expect(run.mock.calls[0][0].input).toMatchObject({
      to: "ops@example.com",
      template: "visual-flow-failure",
    })
    expect(createNotifications).not.toHaveBeenCalled()
  })
})
