import { Modules } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

jest.setTimeout(120 * 1000)

const PASSWORD = "supersecret"

/**
 * Maker asks that used to reach nobody in the app (2026-12-24): a JYT quote
 * invite (email only), an assigned task (email only when `eventable`) and a
 * JYT design inquiry (WhatsApp only). Each now writes the bell row the
 * partner portal shows AND its phone push twin, and the push carries the
 * keys a tapped push needs to open the right screen.
 */
async function registerPartner(api: any, label: string) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `ask-${label}-${unique}@medusa-test.com`
  await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
  const login1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  const partnerRes = await api.post(
    "/partners",
    { name: `Ask ${label} ${unique}`, handle: `ask-${label}-${unique}`, admin: { email, first_name: "Asha", last_name: label } },
    { headers: { Authorization: `Bearer ${login1.data.token}` } }
  )
  const login2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  return { id: partnerRes.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${login2.data.token}` } } }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const bell = async (who: { headers: any }, trigger: string) =>
    ((await api.get(`/partners/notifications?trigger_type=${trigger}`, who.headers)).data.notifications as any[])

  const pushRows = async (partnerId: string, trigger: string) => {
    const notifications: any = getContainer().resolve(Modules.NOTIFICATION)
    return (await notifications.listNotifications({ receiver_id: partnerId, channel: "push", trigger_type: trigger })) as any[]
  }

  describe("Asks to a partner reach the bell and the phone", () => {
    let adminHeaders: any

    beforeEach(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("a JYT quote invite to a supplier", async () => {
      const producer = await registerPartner(api, "producer")
      const supplier = await registerPartner(api, "supplier")

      const res = await api.post(
        "/admin/quote-enquiries",
        { buyer_partner_id: producer.id, title: "Pashmina stoles", quantity: 5, supplier_partner_ids: [supplier.id] },
        adminHeaders
      )
      const enquiryId = res.data.enquiry?.id ?? res.data.quote_enquiry?.id
      expect(typeof enquiryId).toBe("string")

      const rows = await bell(supplier, "quote_enquiry_invite")
      expect(rows).toHaveLength(1)
      expect(rows[0].data.title).toBe("New buying request")
      expect(rows[0].data.description).toContain("5 × Pashmina stoles")
      expect(rows[0].data.url).toBe(`/orders/enquiries/${enquiryId}`)

      const push = await pushRows(supplier.id, "quote_enquiry_invite")
      expect(push).toHaveLength(1)
      expect(push[0].data).toMatchObject({ resource_type: "quote_enquiry", resource_id: enquiryId })

      // The producer asking is not told about their own request.
      expect(await bell(producer, "quote_enquiry_invite")).toHaveLength(0)
    })

    it("a task assigned to a partner, even when the task is not eventable", async () => {
      const maker = await registerPartner(api, "maker")

      const res = await api.post(
        `/admin/partners/${maker.id}/tasks`,
        { title: "Send swatch photos", description: "Three photos in daylight, please.", eventable: false },
        adminHeaders
      )
      expect(res.status).toBeLessThan(300)
      const taskId = res.data.task?.id ?? res.data.task?.[0]?.id
      expect(typeof taskId).toBe("string")

      const rows = await bell(maker, "task_assigned")
      expect(rows).toHaveLength(1)
      expect(rows[0].data.title).toBe("New task: Send swatch photos")
      expect(rows[0].data.url).toBe(`/tasks/${taskId}`)

      const push = await pushRows(maker.id, "task_assigned")
      expect(push).toHaveLength(1)
      expect(push[0].data).toMatchObject({ resource_type: "task", resource_id: taskId, trigger_type: "task_assigned" })
    })

    it("a JYT design inquiry to a partner with no WhatsApp number", async () => {
      const maker = await registerPartner(api, "weaver")
      const designRes = await api.post(
        "/admin/designs",
        { name: `Ask design ${Date.now()}`, description: "A shawl", design_type: "Original", status: "Approved", priority: "Medium" },
        adminHeaders
      )
      const inquiryRes = await api.post(
        `/admin/designs/${designRes.data.design.id}/inquiries`,
        { partner_ids: [maker.id], title: "Can you make this shawl?" },
        adminHeaders
      )
      expect(inquiryRes.status).toBe(201)
      const inquiryId = inquiryRes.data.inquiry?.id ?? inquiryRes.data.id

      const rows = await bell(maker, "design_inquiry_invite")
      expect(rows).toHaveLength(1)
      expect(rows[0].data.url).toBe(`/inquiries/${inquiryId}`)

      const push = await pushRows(maker.id, "design_inquiry_invite")
      expect(push).toHaveLength(1)
      expect(push[0].data).toMatchObject({ resource_type: "design_inquiry", resource_id: inquiryId })
    })
  })
})
