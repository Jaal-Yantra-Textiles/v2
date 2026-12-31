import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"

jest.setTimeout(180 * 1000)

const PASSWORD = "supersecret"

/**
 * #3041 slice 2 — GET /partners/asks ("Waiting on you").
 *
 * Builder: each kind shows up for the partner it waits on, with the path the
 * portal opens, and goes away once the partner acts.
 * Adversarial: another partner's asks never show; a stranger's run, bill,
 * inquiry, material or task never leaks across; an unknown kind is refused;
 * no session is 401.
 */
async function registerPartner(api: any, label: string) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `asks-${label}-${unique}@medusa-test.com`
  await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
  const login1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  const partnerRes = await api.post(
    "/partners",
    { name: `Asks ${label} ${unique}`, handle: `asks-${label}-${unique}`, admin: { email, first_name: "Asha", last_name: label } },
    { headers: { Authorization: `Bearer ${login1.data.token}` } }
  )
  const login2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  return { id: partnerRes.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${login2.data.token}` } } }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const asksOf = async (who: { headers: any }, kinds?: string) =>
    (await api.get(`/partners/asks${kinds ? `?kinds=${kinds}` : ""}`, who.headers)).data as {
      asks: any[]
      count: number
      partial: string[]
    }

  const seedRun = async (partnerId: string, status = "sent_to_partner") => {
    const runs: any = getContainer().resolve(PRODUCTION_RUNS_MODULE)
    const [run] = await runs.createProductionRuns([
      {
        partner_id: partnerId,
        status,
        quantity: 6,
        role: "stitching",
        snapshot: { design: { name: "Asks Test Top" } },
        captured_at: new Date(),
      },
    ])
    return run
  }

  const seedInquiry = async (partnerId: string) => {
    const svc: any = getContainer().resolve(DESIGN_INQUIRY_MODULE)
    const [inquiry] = await svc.createDesignInquiries([
      { design_id: `design_asks_${Date.now()}`, title: "Price for 6 tops", kind: "estimate", status: "open" },
    ])
    await svc.createDesignInquiryResponses([{ inquiry_id: inquiry.id, partner_id: partnerId, invited_at: new Date() }])
    return inquiry
  }

  const seedBill = async (partnerId: string) => {
    const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
    const [bill] = await svc.createPurchaseBills([
      { buyer_partner_id: partnerId, total: 2400, payment_mode: "full", currency_code: "inr" },
    ])
    return bill
  }

  const seedMaterial = async (makerId: string, producerId: string) => {
    const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
    const [bill] = await svc.createPurchaseBills([
      { buyer_partner_id: producerId, total: 1000, payment_mode: "full", currency_code: "inr" },
    ])
    const [line] = await svc.createPurchaseBillMaterials([
      {
        bill_id: bill.id,
        design_id: `design_mat_${Date.now()}`,
        producer_partner_id: producerId,
        maker_partner_id: makerId,
        inventory_item_id: "iitem_asks_test",
        title: "Matka silk",
        unit: "m",
        source: "jyt_location",
        location_id: "sloc_asks_test",
        quantity: 4.8,
        unit_cost: 1500,
        fee_bps: 0,
        gst_bps: 0,
        cost_amount: 7200,
        fee_amount: 0,
        gst_amount: 0,
        amount: 7200,
        terms: "prepaid",
        status: "active",
        transfer_id: `gtrf_asks_${Date.now()}`,
      },
    ])
    return line
  }

  describe("GET /partners/asks", () => {
    let adminHeaders: any

    beforeEach(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("lists what waits on the partner, each with the page it opens, and drops a row once acted on", async () => {
      const maker = await registerPartner(api, "maker")
      const producer = await registerPartner(api, "producer")

      const run = await seedRun(maker.id)
      const inquiry = await seedInquiry(maker.id)
      const material = await seedMaterial(maker.id, producer.id)
      const taskRes = await api.post(
        `/admin/partners/${maker.id}/tasks`,
        { title: "Upload run photos", description: "Six photos, daylight", priority: "high" },
        adminHeaders
      )
      const taskId = taskRes.data.task?.id ?? taskRes.data.tasks?.[0]?.id
      expect(typeof taskId).toBe("string")

      const enquiryRes = await api.post(
        "/admin/quote-enquiries",
        { buyer_partner_id: producer.id, title: "Pashmina stoles", quantity: 5, supplier_partner_ids: [maker.id] },
        adminHeaders
      )
      const enquiryId = enquiryRes.data.enquiry?.id ?? enquiryRes.data.quote_enquiry?.id

      const mine = await asksOf(maker)
      expect(mine.partial).toEqual([])
      const byKind = (k: string) => mine.asks.filter((a) => a.kind === k)

      expect(byKind("run_to_accept")).toEqual([
        expect.objectContaining({
          id: `run_to_accept:${run.id}`,
          resource_id: run.id,
          priority: "high",
          web_path: `/production-runs/${run.id}`,
          app: { screen: "run", id: run.id },
          line: "6 pieces · stitching",
        }),
      ])
      expect(byKind("estimate_request")).toEqual([
        expect.objectContaining({ resource_id: inquiry.id, web_path: `/inquiries/${inquiry.id}`, title: "Send a price" }),
      ])
      expect(byKind("material_to_confirm")).toEqual([
        expect.objectContaining({
          resource_id: material.id,
          web_path: `/orders/incoming/materials/${material.id}/receive`,
          line: "4.8 m",
        }),
      ])
      expect(byKind("task").map((a) => a.resource_id)).toContain(taskId)
      expect(byKind("quote_invite")).toEqual([
        expect.objectContaining({ resource_id: enquiryId, web_path: `/orders/enquiries/${enquiryId}` }),
      ])

      // High before normal.
      const firstNormal = mine.asks.findIndex((a) => a.priority === "normal")
      const lastHigh = mine.asks.map((a) => a.priority).lastIndexOf("high")
      expect(lastHigh).toBeLessThan(firstNormal === -1 ? Infinity : firstNormal)

      // Narrowing by kind.
      const onlyRuns = await asksOf(maker, "run_to_accept")
      expect(onlyRuns.asks.map((a) => a.kind)).toEqual(["run_to_accept"])

      // JYT's own step is not the partner's to do, so it is never asked of them.
      const taskSvc: any = getContainer().resolve("tasks")
      await taskSvc.updateTasks({ id: taskId, done_by: "jyt" })
      expect((await asksOf(maker)).asks.find((a) => a.resource_id === taskId)).toBeUndefined()
      await taskSvc.updateTasks({ id: taskId, done_by: "partner" })
      expect((await asksOf(maker)).asks.find((a) => a.resource_id === taskId)).toBeDefined()

      // Acting removes the row: accept the run, finish the task.
      await api.post(`/partners/production-runs/${run.id}/accept`, {}, maker.headers)
      const runs: any = getContainer().resolve(PRODUCTION_RUNS_MODULE)
      expect((await runs.retrieveProductionRun(run.id)).status).toBe("in_progress")
      const tasks: any = getContainer().resolve("tasks")
      await tasks.updateTasks({ id: taskId, status: "completed" })
      const after = await asksOf(maker)
      expect(after.asks.find((a) => a.resource_id === run.id)).toBeUndefined()
      expect(after.asks.find((a) => a.resource_id === taskId)).toBeUndefined()
    })

    it("a producer's bill with money due shows as high, and stops once nothing is due", async () => {
      const producer = await registerPartner(api, "payer")
      const bill = await seedBill(producer.id)
      const due = (await asksOf(producer, "bill_to_pay")).asks
      expect(due).toEqual([
        expect.objectContaining({ resource_id: bill.id, priority: "high", title: "Payment due: INR 2,400" }),
      ])
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      await svc.updatePurchaseBills({ id: bill.id, status: "cancelled" })
      expect((await asksOf(producer, "bill_to_pay")).asks).toEqual([])
    })

    describe("adversarial", () => {
      it("another partner's asks never show, kind by kind", async () => {
        const owner = await registerPartner(api, "owner")
        const stranger = await registerPartner(api, "stranger")
        const run = await seedRun(owner.id)
        const inquiry = await seedInquiry(owner.id)
        const bill = await seedBill(owner.id)
        const material = await seedMaterial(owner.id, owner.id)
        const taskRes = await api.post(`/admin/partners/${owner.id}/tasks`, { title: "Owner only" }, adminHeaders)
        const taskId = taskRes.data.task?.id ?? taskRes.data.tasks?.[0]?.id

        const ownerIds = (await asksOf(owner)).asks.map((a) => a.resource_id)
        for (const id of [run.id, inquiry.id, bill.id, material.id, taskId]) expect(ownerIds).toContain(id)

        const theirs = await asksOf(stranger)
        expect(theirs.asks).toEqual([])
        expect(theirs.count).toBe(0)
      })

      it("a run sent to someone else, or already accepted, is not an ask", async () => {
        const me = await registerPartner(api, "me")
        const other = await registerPartner(api, "other")
        await seedRun(other.id)
        await seedRun(me.id, "in_progress")
        expect((await asksOf(me, "run_to_accept")).asks).toEqual([])
      })

      it("an answered estimate request or a closed inquiry is not an ask", async () => {
        const me = await registerPartner(api, "answered")
        const svc: any = getContainer().resolve(DESIGN_INQUIRY_MODULE)
        const answered = await seedInquiry(me.id)
        const [resp] = await svc.listDesignInquiryResponses({ inquiry_id: answered.id, partner_id: me.id })
        await svc.updateDesignInquiryResponses({ id: resp.id, submitted_at: new Date() })
        const closed = await seedInquiry(me.id)
        await svc.updateDesignInquiries({ id: closed.id, status: "closed" })
        expect((await asksOf(me, "estimate_request")).asks).toEqual([])
      })

      it("an unknown kind is refused, and no session is 401", async () => {
        const me = await registerPartner(api, "kinds")
        await expect(api.get(`/partners/asks?kinds=run_to_accept,everything`, me.headers)).rejects.toMatchObject({
          response: { status: 400 },
        })
        await expect(api.get(`/partners/asks`)).rejects.toMatchObject({ response: { status: 401 } })
      })
    })
  })
})
