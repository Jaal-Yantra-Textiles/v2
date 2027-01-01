/**
 * The "a buyer filed a delivery claim" email. On a dedicated store it went to
 * JYT's order desk from JYT's address. It is the shop's claim: it goes to the
 * shop, from the instance's own sender.
 */
jest.mock("@medusajs/medusa/core-flows", () => ({ uploadFilesWorkflow: jest.fn() }))
jest.mock("../order-approval/order-approval", () => ({ ORDER_DESK_EMAIL: "desk@jyt.test" }))
jest.mock("../../modules/order-approval", () => ({ ORDER_APPROVAL_MODULE: "orderApproval" }))
let storeInstance = false
jest.mock("../instance-profile", () => ({ isStoreInstance: () => storeInstance }))
jest.mock("../store-email-templates/send-context", () => ({
  storeEmailSendContext: async () =>
    storeInstance ? { store: { support_email: "hello@a-shop.test" }, reply_to: "hello@a-shop.test" } : null,
}))

import { alertDesk, deliveryClaimDeskEnvelope } from "../delivery-claim"
import { UPDATES_FROM_EMAIL } from "../email-senders"

const order = { id: "order_1", display_id: 5024, email: "buyer@example.com", shipping_address: { first_name: "Asha" } }
const claim = { id: "dclaim_1", kind: "damaged", description: "Torn seam", photos: [], contact_email: "buyer@example.com" }

function run() {
  const createNotifications = jest.fn().mockResolvedValue({})
  const container = { resolve: () => ({ createNotifications }) }
  return alertDesk(container, order, claim, { warn: jest.fn(), info: jest.fn() }, new Date("2026-12-28")).then(() =>
    createNotifications.mock.calls.map((c: any[]) => c[0]).filter((n: any) => n.channel === "email")
  )
}

describe("delivery-claim email sender", () => {
  const saved = process.env.ADMIN_NOTIFY_EMAIL
  beforeEach(() => {
    delete process.env.ADMIN_NOTIFY_EMAIL
  })
  afterAll(() => {
    if (saved === undefined) delete process.env.ADMIN_NOTIFY_EMAIL
    else process.env.ADMIN_NOTIFY_EMAIL = saved
  })

  it("on a dedicated store: to the shop, from the instance's own sender, replies to the buyer", async () => {
    storeInstance = true
    const [mail] = await run()
    expect(mail.to).toBe("hello@a-shop.test")
    expect(mail.data._template_from).toBe("")
    expect(mail.data._template_reply_to).toBe("buyer@example.com")
  })

  it("on JYT: to the order desk, from the updates address", async () => {
    storeInstance = false
    const [mail] = await run()
    expect(mail.to).toBe("desk@jyt.test")
    expect(mail.data._template_from).toBe(UPDATES_FROM_EMAIL)
    expect(mail.data._template_reply_to).toBe("buyer@example.com")
  })

  it("a store with no address of its own sends nothing rather than mailing JYT", () => {
    const e = deliveryClaimDeskEnvelope({ storeInstance: true, shopEmail: null, buyerEmail: "b@x.test", env: {} })
    expect(e.to).toBe("")
  })
})
