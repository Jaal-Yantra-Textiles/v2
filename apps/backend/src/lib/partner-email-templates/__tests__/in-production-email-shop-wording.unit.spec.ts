/**
 * The "your order is being made" email (`tellBuyerInProduction`) must go out in
 * the wording of the shop the order belongs to. The helper sends `order_id` as
 * the DISPLAY number, which names no order, so it also sends `_order_id`: the
 * real id the template lookup reads to find the shop. Without it a partner's
 * buyer gets JYT's wording.
 */
jest.mock("../../../modules/partner_billing/resolve-retail-partner", () => ({
  resolveRetailPartnerId: async (_c: any, sc: string | null) =>
    ({ sc_partner_a: "partner_a" } as Record<string, string>)[sc ?? ""] ?? null,
}))

const sentInputs: any[] = []
jest.mock("../../../workflows/email/workflows/send-notification-email", () => ({
  sendNotificationEmailWorkflow: () => ({
    run: async ({ input }: any) => {
      sentInputs.push(input)
      return { result: {} }
    },
  }),
}))

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { tellBuyerInProduction } from "../../jyt-production-buyer-email"
import { __resetStoreEmailBranding } from "../../store-email-templates/branding"
import { savePartnerEmail } from "../manage"
import { prepareEmail } from "../prepare-email"
import { fakeContainer, fakeTemplates } from "./fake"

const JYT_IN_PRODUCTION = {
  template_key: "order-in-production",
  name: "Order in production",
  subject: "JYT: your order {{order_id}} is being made",
  html_content: "<p>JYT is making order {{order_id}}.</p>",
}

const order = (salesChannelId: string) =>
  ({
    sales_channel_id: salesChannelId,
    display_id: 42,
    email: "buyer@example.test",
    items: [{ title: "Scarf", quantity: 1 }],
    shipping_address: { first_name: "Asha" },
  } as any)

function container(orders: Record<string, any>) {
  const templates = fakeTemplates([JYT_IN_PRODUCTION])
  const base: any = fakeContainer({ templates, orders })
  const pg = { raw: async () => ({ rows: [{ id: "npj_1" }] }) }
  return {
    ...base,
    resolve(key: string) {
      if (key === ContainerRegistrationKeys.PG_CONNECTION) return pg
      return base.resolve(key)
    },
  }
}

const ENV = { ...process.env }
beforeEach(() => {
  sentInputs.length = 0
  delete process.env.JYT_INSTANCE_PROFILE
})
afterEach(() => {
  process.env = { ...ENV }
  __resetStoreEmailBranding()
})

describe("the in-production email picks the wording of the order's shop", () => {
  it("a partner shop's order goes out in the partner's own wording", async () => {
    const c: any = container({ order_partner1: order("sc_partner_a") })
    await savePartnerEmail(c, "partner_a", "order-in-production", {
      subject: "Your piece {{order_id}} is on the loom",
      html_content: "<p>Hello {{customer_name}}, we have started.</p>",
    })

    expect(await tellBuyerInProduction(c, "ref_1", "order_partner1")).toBe(true)
    expect(sentInputs).toHaveLength(1)
    // The display number alone names no order; the real id is what finds the shop.
    expect(sentInputs[0].data.order_id).toBe(42)
    expect(sentInputs[0].data._order_id).toBe("order_partner1")

    const out = await prepareEmail(c, { templateKey: sentInputs[0].template, data: sentInputs[0].data })
    expect(out.sender_partner_id).toBe("partner_a")
    expect(out.subject).toBe("Your piece 42 is on the loom")
    expect(out.html_content).toBe("<p>Hello Asha, we have started.</p>")
  })

  it("an order from JYT's own shop keeps JYT's wording, even when a partner has written their own", async () => {
    const c: any = container({ order_jyt1: order("sc_jyt") })
    await savePartnerEmail(c, "partner_a", "order-in-production", {
      subject: "Your piece {{order_id}} is on the loom",
      html_content: "<p>Hello {{customer_name}}, we have started.</p>",
    })

    expect(await tellBuyerInProduction(c, "ref_2", "order_jyt1")).toBe(true)
    const out = await prepareEmail(c, { templateKey: sentInputs[0].template, data: sentInputs[0].data })
    expect(out.sender_partner_id ?? null).toBeNull()
    expect(out.subject).toBe("JYT: your order 42 is being made")
  })
})
