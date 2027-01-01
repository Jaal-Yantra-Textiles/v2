const runMock = jest.fn()
jest.mock("../../email/workflows/send-notification-email", () => ({
  sendNotificationEmailWorkflow: jest.fn(() => ({ run: runMock })),
}))

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  DEFAULT_OPS_ALERT_EMAIL,
  MANUAL_BOOKING_ALERT_TEMPLATES,
  adminInventoryOrderUrl,
  buildManualBookingAlertData,
  formatDimensions,
  formatWeight,
  resolveOpsAlertEmail,
  sendManualBookingAlert,
} from "../lib/manual-booking-alert"

const makeContainer = (partner: any = { id: "partner_1", name: "Chikankala" }) => {
  const warn = jest.fn()
  const services: Record<string, any> = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: jest.fn(async () => ({ data: [{ id: "inv_1", partner }] })),
    },
    [ContainerRegistrationKeys.LOGGER]: { warn, info: jest.fn() },
  }
  return { container: { resolve: (k: string) => services[k] }, warn, services }
}

const base = {
  orderId: "inv_1",
  shipmentId: "ishp_1",
  carrier: "india_post",
  weightGrams: 1250,
  dimensionsCm: { length: 30, breadth: 20, height: 10 },
  notes: "fragile",
  requestedAt: "2026-11-29T10:00:00.000Z",
  requestedBy: "p@x.com",
}

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  runMock.mockReset()
  runMock.mockResolvedValue({ result: { id: "notif_1" } })
  process.env = { ...ORIGINAL_ENV }
  delete process.env.OPS_ALERT_EMAIL
  delete process.env.ADMIN_BASE_URL
  delete process.env.MEDUSA_ADMIN_BACKEND_URL
  delete process.env.BACKEND_URL
})
afterAll(() => {
  process.env = ORIGINAL_ENV
})

describe("recipient + link resolution", () => {
  it("defaults to admin@jaalyantra.com and honours OPS_ALERT_EMAIL", () => {
    expect(resolveOpsAlertEmail({})).toBe("admin@jaalyantra.com")
    expect(DEFAULT_OPS_ALERT_EMAIL).toBe("admin@jaalyantra.com")
    expect(resolveOpsAlertEmail({ OPS_ALERT_EMAIL: " ops@x.com " })).toBe("ops@x.com")
    expect(resolveOpsAlertEmail({ OPS_ALERT_EMAIL: "not-an-email" })).toBe("admin@jaalyantra.com")
  })

  it("links to the admin inventory order page", () => {
    expect(adminInventoryOrderUrl("inv_1", {})).toBe("https://v3.jaalyantra.com/app/orders/inventory/inv_1")
    expect(adminInventoryOrderUrl("inv_1", { ADMIN_BASE_URL: "http://localhost:9000/" })).toBe(
      "http://localhost:9000/app/orders/inventory/inv_1"
    )
  })

  it("formats weight and dimensions, null when absent", () => {
    expect(formatWeight(1250)).toBe("1.25 kg (1250 g)")
    expect(formatWeight(900)).toBe("900 g")
    expect(formatWeight(null)).toBeNull()
    expect(formatDimensions({ length: 30, breadth: 20, height: 10 })).toBe("30 × 20 × 10 cm")
    expect(formatDimensions({})).toBeNull()
  })

  it("never renders undefined: optional fields come out null", () => {
    const data = buildManualBookingAlertData("requested", { orderId: "inv_1", shipmentId: "s", carrier: "india_post" }, {})
    for (const [k, v] of Object.entries(data)) {
      expect([k, v]).not.toEqual([k, undefined])
    }
    expect(data.partner_name).toBe("Unknown partner")
  })
})

describe("sendManualBookingAlert", () => {
  it("requested: emails the ops inbox with the request details and partner name", async () => {
    const t = makeContainer()
    const out = await sendManualBookingAlert(t.container, "requested", base)
    expect(out).toEqual({ sent: true, to: "admin@jaalyantra.com", reason: null })
    expect(runMock).toHaveBeenCalledTimes(1)
    const { input } = runMock.mock.calls[0][0]
    expect(input.to).toBe("admin@jaalyantra.com")
    expect(input.template).toBe(MANUAL_BOOKING_ALERT_TEMPLATES.requested)
    expect(input.template).toBe("manual-booking-requested-admin")
    expect(input.data).toMatchObject({
      event: "requested",
      partner_name: "Chikankala",
      partner_id: "partner_1",
      order_id: "inv_1",
      admin_url: "https://v3.jaalyantra.com/app/orders/inventory/inv_1",
      carrier: "India Post",
      weight_grams: 1250,
      dimensions: "30 × 20 × 10 cm",
      notes: "fragile",
      requested_at: "2026-11-29T10:00:00.000Z",
      title: "India Post booking requested by Chikankala",
    })
  })

  it("booked: carries the AWB, tracking and label links to OPS_ALERT_EMAIL", async () => {
    process.env.OPS_ALERT_EMAIL = "ops@jaalyantra.com"
    const t = makeContainer()
    await sendManualBookingAlert(t.container, "booked", {
      ...base,
      awb: "EK123456789IN",
      trackingUrl: "https://track/EK123456789IN",
      labelUrl: "https://files/label.pdf",
      bookedBy: "admin@x.com",
      bookedAt: "2026-11-29T11:00:00.000Z",
    })
    const { input } = runMock.mock.calls[0][0]
    expect(input.to).toBe("ops@jaalyantra.com")
    expect(input.template).toBe("manual-booking-booked-admin")
    expect(input.data).toMatchObject({
      event: "booked",
      awb: "EK123456789IN",
      tracking_url: "https://track/EK123456789IN",
      label_url: "https://files/label.pdf",
      booked_by: "admin@x.com",
    })
  })

  it("cancelled: carries the reason and whether it had been booked", async () => {
    const t = makeContainer()
    await sendManualBookingAlert(t.container, "cancelled", {
      ...base,
      reason: "partner sent it by hand",
      previousStatus: "booking_pending",
      cancelledAt: "2026-11-29T12:00:00.000Z",
    })
    const { input } = runMock.mock.calls[0][0]
    expect(input.template).toBe("manual-booking-cancelled-admin")
    expect(input.data).toMatchObject({ event: "cancelled", reason: "partner sent it by hand", was_booked: false })

    runMock.mockClear()
    await sendManualBookingAlert(t.container, "cancelled", { ...base, awb: "EK1", previousStatus: "created" })
    expect(runMock.mock.calls[0][0].input.data).toMatchObject({ was_booked: true, awb: "EK1", reason: null })
  })

  it("uses a given partner name without a lookup", async () => {
    const t = makeContainer()
    await sendManualBookingAlert(t.container, "requested", { ...base, partnerName: "Given" })
    expect(t.services[ContainerRegistrationKeys.QUERY].graph).not.toHaveBeenCalled()
    expect(runMock.mock.calls[0][0].input.data.partner_name).toBe("Given")
  })

  it("a mail failure never throws: it logs a warning with the reason", async () => {
    runMock.mockRejectedValue(new Error("Email template not found: manual-booking-requested-admin"))
    const t = makeContainer()
    const out = await sendManualBookingAlert(t.container, "requested", base)
    expect(out.sent).toBe(false)
    expect(out.reason).toMatch(/template not found/)
    expect(t.warn).toHaveBeenCalledWith(expect.stringMatching(/requested email for inv_1 .*NOT sent .*template not found/))
  })

  it("a failing partner lookup still sends, as 'Unknown partner'", async () => {
    const t = makeContainer()
    t.services[ContainerRegistrationKeys.QUERY].graph.mockRejectedValue(new Error("db down"))
    const out = await sendManualBookingAlert(t.container, "requested", base)
    expect(out.sent).toBe(true)
    expect(runMock.mock.calls[0][0].input.data.partner_name).toBe("Unknown partner")
  })
})
