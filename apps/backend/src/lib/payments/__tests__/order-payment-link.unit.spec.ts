const createPc = jest.fn()
const sendEmail = jest.fn()
jest.mock("@medusajs/medusa/core-flows", () => ({
  createOrderPaymentCollectionWorkflow: () => ({ run: (a: any) => createPc(a) }),
}))
jest.mock("../../../workflows/email/workflows/send-notification-email", () => ({
  sendNotificationEmailWorkflow: () => ({ run: (a: any) => sendEmail(a) }),
}))
jest.mock("../../../workflows/email/lib/pickup-point", () => ({
  resolvePickupPoint: async () => ({ name: "Australia — In Person (Melbourne)", place: "Melbourne, VIC" }),
}))

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  orderPaymentLinkUrl,
  pickReusableCollection,
  sendOrderPaymentLink,
} from "../order-payment-link"
import { PAYMENT_SCHEDULE_MODULE } from "../../../modules/payment_schedule"

const ORDER = {
  id: "order_1",
  display_id: 42,
  email: "levi@example.com",
  currency_code: "aud",
  summary: { pending_difference: 120 },
  items: [{ title: "Baggy Centre Stitch Trousers", variant_title: "Handloom Denim / M (32)", quantity: 1 }],
  shipping_address: { first_name: "Levi", country_code: "au" },
  shipping_methods: [{ shipping_option_id: "so_mel" }],
  payment_collections: [] as any[],
}

/** What each collection's metadata was set to. */
let stored: Record<string, any> = {}
const payment = {
  retrievePaymentCollection: async (id: string) => ({ id, metadata: stored[id] ?? { kept: true } }),
  updatePaymentCollections: async (id: string, patch: any) => {
    stored[id] = patch.metadata
  },
}

const container = (order: any, schedule: any = null) =>
  ({
    resolve: (k: string) =>
      k === ContainerRegistrationKeys.QUERY
        ? { graph: async () => ({ data: order ? [order] : [] }) }
        : k === PAYMENT_SCHEDULE_MODULE
          ? { findByOrderId: async () => schedule }
          : k === Modules.LOCKING
            ? { execute: async (_key: string, run: () => unknown) => run() }
            : k === Modules.PAYMENT
              ? payment
              : undefined,
  }) as any

beforeEach(() => {
  stored = {}
  createPc.mockReset().mockResolvedValue({ result: [{ id: "paycol_new" }] })
  sendEmail.mockReset().mockResolvedValue({})
  delete process.env.MEDUSA_STOREFRONT_URL
})

describe("order payment link", () => {
  it("builds the storefront page link with the order's country", () => {
    expect(orderPaymentLinkUrl("https://cicilabel.com/", "AU", "paycol_1")).toBe(
      "https://cicilabel.com/au/payment-collection/paycol_1"
    )
    expect(orderPaymentLinkUrl("https://cicilabel.com", null, "paycol_1")).toBe(
      "https://cicilabel.com/payment-collection/paycol_1"
    )
    expect(() => orderPaymentLinkUrl("https://x", "au", "../evil")).toThrow()
  })

  it("reuses only an OPEN collection for exactly the amount owed", () => {
    const cols = [
      { id: "a", status: "authorized", amount: 120 },
      { id: "b", status: "not_paid", amount: 100 },
      { id: "c", status: "not_paid", amount: { value: "120" } },
    ]
    expect(pickReusableCollection(cols, 120)).toEqual({ id: "c" })
    expect(pickReusableCollection(cols, 99)).toBeNull()
  })

  it("preview writes nothing and sends nothing", async () => {
    const r = await sendOrderPaymentLink(container({ ...ORDER }), { order_id: "order_1", preview: true })
    expect(r).toMatchObject({ sent: false, preview: true, to: "levi@example.com", pay_url: null, created_collection: false })
    expect(r.amount_due).toMatch(/120/)
    expect(createPc).not.toHaveBeenCalled()
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("creates one collection for the outstanding amount and emails the link", async () => {
    const r = await sendOrderPaymentLink(container({ ...ORDER }), { order_id: "order_1" })
    expect(createPc).toHaveBeenCalledWith({ input: { order_id: "order_1", amount: 120 } })
    expect(r).toMatchObject({ sent: true, created_collection: true, pay_url: "https://cicilabel.com/au/payment-collection/paycol_new" })
    const sent = sendEmail.mock.calls[0][0].input
    expect(sent.to).toBe("levi@example.com")
    expect(sent.template).toBe("order-payment-link")
    expect(sent.data).toMatchObject({ customer_first_name: "Levi", order_display_id: "#42", pay_url: r.pay_url, pickup: { place: "Melbourne, VIC" } })
  })

  it("remembers on the collection what was sent, and why a send failed", async () => {
    await sendOrderPaymentLink(container({ ...ORDER }), { order_id: "order_1" })
    expect(stored.paycol_new).toMatchObject({ kept: true, payment_link: { amount: 120, emailed: true } })
    await sendOrderPaymentLink(container({ ...ORDER }), { order_id: "order_1", notify: false })
    expect(stored.paycol_new.payment_link).toMatchObject({ emailed: false })
    sendEmail.mockRejectedValueOnce(new Error("mail is down"))
    await expect(sendOrderPaymentLink(container({ ...ORDER }), { order_id: "order_1" })).rejects.toThrow("mail is down")
    expect(stored.paycol_new.payment_link).toMatchObject({ emailed: false, error: "mail is down" })
  })

  it("a resend reuses the same link", async () => {
    const order = { ...ORDER, payment_collections: [{ id: "paycol_old", status: "not_paid", amount: 120 }] }
    const r = await sendOrderPaymentLink(container(order), { order_id: "order_1" })
    expect(createPc).not.toHaveBeenCalled()
    expect(r.pay_url).toBe("https://cicilabel.com/au/payment-collection/paycol_old")
  })

  it("refuses a deposit order, a paid order and an order with no email", async () => {
    await expect(sendOrderPaymentLink(container({ ...ORDER }, { id: "sched_1" }), { order_id: "order_1" })).rejects.toThrow(/send_order_invoice/)
    await expect(sendOrderPaymentLink(container({ ...ORDER, summary: { pending_difference: 0 } }), { order_id: "order_1" })).rejects.toThrow(/nothing left to pay/)
    await expect(sendOrderPaymentLink(container({ ...ORDER, email: null }), { order_id: "order_1" })).rejects.toThrow(/no email/)
    expect(sendEmail).not.toHaveBeenCalled()
  })
})
