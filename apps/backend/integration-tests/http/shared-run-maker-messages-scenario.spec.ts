/**
 * Who hears what, and how many times, as SHARED-store work moves — through
 * the real routes, every message read back as a row:
 *
 *   1. A design run from dispatch to completion: the maker (bell + phone
 *      push), JYT staff (admin feed), the maker's admins (email) and the
 *      design's customer (batched design emails).
 *   2. When it does not go to plan: decline, cancel, a staff finish, a
 *      review decision. Where the code deliberately tells nobody, the test
 *      says so by counting.
 *   3. A maker (drop-ship) order: the maker on the app, push and WhatsApp,
 *      one reminder however often the job runs, the buyer's and the seller's
 *      emails.
 *
 * Stand-ins: WhatsApp (the service's send methods record instead of sending),
 * Delhivery (`DELHIVERY_STUB=1`). Push has no APNs/FCM credentials in tests,
 * so a push is its row. Email goes to the `notification-local` provider, so an
 * email is its row too.
 *
 * Not here: the run / payout WhatsApp sent by visual flows. Those flows send
 * only through a configured WhatsApp SocialPlatform, which the test
 * environment does not have (see inventory-order-status-flow-execution.spec).
 */
// The carrier fulfilment provider is registered only when this is set at
// boot; put it back after this file (tests share one process).
const FLOW_B_ENV = { ENABLE_CARRIER_FULFILLMENT: "1", DELHIVERY_API_TOKEN: "test-delhivery-token", DELHIVERY_STUB: "1" } as const
const savedEnv: Record<string, string | undefined> = {}
for (const [k, v] of Object.entries(FLOW_B_ENV)) {
  savedEnv[k] = process.env[k]
  process.env[k] = v
}
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { flushDesignNotices } from "../../src/lib/design-notices"
import { remindMakersOfWaitingOrders } from "../../src/lib/dropship-maker-alerts"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { EMAIL_TEMPLATES_MODULE } from "../../src/modules/email_templates"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { SOCIAL_PROVIDER_MODULE } from "../../src/modules/social-provider"
import { emailTemplatesData } from "../../src/scripts/seed-email-templates"

jest.setTimeout(300 * 1000)

const PASSWORD = "supersecret"
const MAKER_PHONE = "919000000777"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("shared store: who hears what as a run and a maker order move", () => {
    let adminHeaders: { headers: Record<string, string> }
    let seller: QuoteFixture
    let wa: Array<{ type: string; to: string; payload: any }> = []
    let restoreWa: () => void = () => undefined

    const v = (p: Promise<any>) => p.then((r) => r, (e) => e.response)
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

    /** Every notification row (email, feed, push), oldest first. */
    const allRows = async () => {
      const n: any = getContainer().resolve(Modules.NOTIFICATION)
      return (await n.listNotifications({}, { take: 5000, order: { created_at: "ASC" } })) as any[]
    }
    /** Rows matching `pick`, waiting for async subscribers to write at least `want`. */
    const rows = async (pick: (r: any) => boolean, want = 1) => {
      let out: any[] = []
      for (let i = 0; i < 40; i++) {
        out = (await allRows()).filter(pick)
        if (out.length >= want) break
        await sleep(250)
      }
      return out
    }
    /** Subscribers run after the response: give them time, then count. */
    const quiet = () => sleep(2000)

    const adminFeed = (runId: string) => (r: any) =>
      r.channel === "feed" && r.template === "admin-ui" && r.data?.metadata?.production_run_id === runId
    const emailTo = (to: string, template: string) => (r: any) => r.to === to && r.template === template
    const bellFor = (partnerId: string, trigger: string, resourceId: string) => (r: any) =>
      r.receiver_id === partnerId && r.trigger_type === trigger && r.resource_id === resourceId
    const titles = (list: any[]) => list.map((r) => r.data?.title)

    const outbound = async () =>
      ((await (getContainer().resolve(MESSAGING_MODULE) as any).listMessagingMessages(
        { direction: "outbound" },
        { take: 500 }
      )) as any[]).map((m) => [m.context_type, m.context_id])

    /** A maker with a login, a WhatsApp thread and a warehouse a courier can collect from. */
    const makePartner = async (tag: string) => {
      const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
      const email = `msg-${tag}-${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      const res = await api.post(
        "/partners",
        { name: `Msg ${tag} ${unique}`, handle: `msg-${tag}-${unique}`, admin: { email, first_name: "Meera", last_name: tag } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const id = res.data.partner.id as string
      await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({
        id,
        status: "active",
        whatsapp_number: MAKER_PHONE,
        whatsapp_verified: true,
      })
      await (getContainer().resolve(MESSAGING_MODULE) as any).createMessagingConversations({
        partner_id: id,
        phone_number: MAKER_PHONE,
        title: `Maker ${tag}`,
        status: "active",
      })
      const stock: any = getContainer().resolve(Modules.STOCK_LOCATION)
      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      const loc = await stock.createStockLocations({
        name: `Workshop ${unique}`,
        address: { address_1: "12 Bolpur Road", city: "Santiniketan", province: "WB", postal_code: "731235", country_code: "in", phone: "+919000000002" },
      })
      await link.create({ [PARTNER_MODULE]: { partner_id: id }, [Modules.STOCK_LOCATION]: { stock_location_id: loc.id } })
      const l2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      return { id, email, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    const makeTemplate = async (tag: string) => {
      const name = `msg-${tag}-${Date.now()}${Math.random().toString(36).slice(2, 5)}`
      const r = await api.post(
        "/admin/task-templates",
        { name, description: "Cutting", priority: "medium", estimated_duration: 30, eventable: false, notifiable: false, metadata: { workflow_type: "production_run" }, category: `Msg ${name}` },
        adminHeaders
      )
      expect(r.status).toBe(201)
      return name
    }

    const makeDesign = async (name: string, customerId: string) => {
      const d = (
        await api.post(
          "/admin/designs",
          { name, design_type: "Original", status: "In_Development", priority: "Medium", estimated_cost: 500, cost_currency: "inr" },
          adminHeaders
        )
      ).data.design
      const linked = await api.post(`/admin/designs/${d.id}/customer`, { customer_id: customerId }, adminHeaders)
      expect(linked.status).toBeLessThan(300)
      return d.id as string
    }

    const makeCustomer = async (tag: string) => {
      const customers: any = getContainer().resolve(Modules.CUSTOMER)
      return customers.createCustomers({ email: `buyer-${tag}-${Date.now()}@jyt.test`, first_name: "Sreeni" })
    }

    beforeAll(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
      // Plain templates for the run and design mails: what matters is that the
      // mail is sent, to whom, once.
      for (const key of [
        "design-assigned",
        "design-production-started",
        "design-production-completed",
        "partner-production-run-completed",
        "partner-production-run-cancelled",
      ]) {
        await api
          .post(
            "/admin/email-templates",
            { name: key, template_key: key, subject: `${key} {{design_name}}`, html_content: "<p>{{design_name}}</p>", from: "t@t.com", variables: {}, template_type: "email" },
            adminHeaders
          )
          .catch(() => undefined)
      }
      // The REAL order mails (their markup loops over the items).
      const svc: any = getContainer().resolve(EMAIL_TEMPLATES_MODULE)
      for (const key of ["order-placed", "partner-order-placed"]) {
        const data: any = emailTemplatesData.find((t: any) => t.template_key === key)
        if (!data) continue
        const payload = {
          name: data.name,
          template_key: data.template_key,
          subject: data.subject,
          html_content: data.html_content,
          from: data.from,
          template_type: data.template_type,
          locale: "en",
          is_active: true,
        }
        const [existing] = await svc.listEmailTemplates({ template_key: key })
        if (existing) await svc.updateEmailTemplates({ id: existing.id, ...payload })
        else await svc.createEmailTemplates(payload)
      }

      // A seller who can list a maker's product (drop-ship needs a producer plan).
      seller = await setupQuoteFixture(api, getContainer)
      const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
      const plan = await plans.createPartnerPlans({
        name: `Producer ${seller.partnerId}`,
        slug: `producer-${seller.unique}`,
        price: 2000,
        currency_code: "inr",
        features: { producer: true },
      })
      await plans.createPartnerSubscriptions({ partner_id: seller.partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
    })

    beforeEach(() => {
      // WhatsApp records instead of sending, whichever way the code finds its sender.
      const sp: any = getContainer().resolve(SOCIAL_PROVIDER_MODULE)
      const whatsapp = sp.getWhatsApp(getContainer())
      const originals = {
        sendTextMessage: whatsapp.sendTextMessage.bind(whatsapp),
        sendInteractiveMessage: whatsapp.sendInteractiveMessage.bind(whatsapp),
        sendTemplateMessage: whatsapp.sendTemplateMessage.bind(whatsapp),
      }
      const record = (type: string) => async (to: string, payload: any) => {
        wa.push({ type, to, payload })
        return { messages: [{ id: `wamid.mock_${Date.now()}_${wa.length}` }] }
      }
      whatsapp.sendTextMessage = record("text")
      whatsapp.sendInteractiveMessage = record("interactive")
      whatsapp.sendTemplateMessage = record("template")
      const getters = { r: sp.getWhatsAppForRecipient, p: sp.getWhatsAppForPlatform }
      sp.getWhatsAppForRecipient = async () => whatsapp
      sp.getWhatsAppForPlatform = async () => whatsapp
      restoreWa = () => {
        Object.assign(whatsapp, originals)
        sp.getWhatsAppForRecipient = getters.r
        sp.getWhatsAppForPlatform = getters.p
      }
      wa = []
    })
    afterEach(() => restoreWa())

    it("a design run from dispatch to completion: the maker, staff and the customer each hear the right thing, once", async () => {
      const maker = await makePartner("maker")
      const stranger = await makePartner("stranger")
      const tpl = await makeTemplate("cut")
      const customer = await makeCustomer("run")
      const designName = `Kantha stole ${Date.now()}`
      const designId = await makeDesign(designName, customer.id)

      // Created without templates: approved, not sent. Nobody is told yet.
      const created = await api.post(`/admin/designs/${designId}/production-runs`, { assignments: [{ partner_id: maker.id, quantity: 3 }] }, adminHeaders)
      const runId = created.data.children[0].id as string
      expect(created.data.children[0].status).toBe("approved")
      // assign-partner is inert by design: it records the choice, tells nobody.
      const assigned = await v(api.post(`/admin/production-runs/${runId}/assign-partner`, { partner_id: maker.id }, adminHeaders))
      expect(assigned.status).toBe(200)
      await quiet()
      expect((await allRows()).filter((r) => r.receiver_id === maker.id || adminFeed(runId)(r))).toEqual([])
      expect(wa).toEqual([])

      // Sent to production: one bell + its phone push for the maker, one staff feed row.
      const sent = await v(api.post(`/admin/production-runs/${runId}/send-to-production`, { template_names: [tpl] }, adminHeaders))
      expect(sent.status).toBe(200)
      const bell = await rows(bellFor(maker.id, "production_run.sent_to_partner", runId), 2)
      expect(bell.map((r) => r.channel).sort()).toEqual(["feed", "push"])
      expect(bell.every((r) => r.data?.title === `New design: ${designName}`)).toBe(true)
      expect(bell.find((r) => r.channel === "feed").data.url).toBe(`/production-runs/${runId}`)
      expect(titles(await rows((r) => r.template === "admin-ui" && r.data?.title === "Production Run Dispatched"))).toHaveLength(1)
      // The customer's "production started" is queued, not sent yet (batched per customer).
      const notices = async (kind: string) =>
        ((await (getContainer().resolve(DESIGN_MODULE) as any).listDesignNotices({ design_id: designId })) as any[]).filter((n) => n.kind === kind)
      expect((await notices("production_started")).map((n) => n.sent_at)).toEqual([null])

      // Another partner cannot act on the run, and hears nothing.
      expect((await v(api.post(`/partners/production-runs/${runId}/accept`, {}, stranger.headers))).status).toBe(404)

      // The maker works it: each step is one staff feed row, nothing to the maker's inbox.
      for (const step of ["accept", "start", "finish"]) {
        expect((await v(api.post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers))).status).toBe(200)
      }
      expect(titles(await rows(adminFeed(runId), 3))).toEqual([
        `Run accepted: ${designName}`,
        `Run started: ${designName}`,
        `Run finished, review it: ${designName}`,
      ])

      // Completed: one more staff row and ONE email to the maker's admin.
      const done = await v(api.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 3 }, maker.headers))
      expect(done.data.production_run.status).toBe("completed")
      expect(await rows(emailTo(maker.email, "partner-production-run-completed"))).toHaveLength(1)
      expect(titles(await rows(adminFeed(runId), 4)).pop()).toBe(`Run completed: ${designName}`)
      expect(await notices("production_completed")).toHaveLength(1)
      // Completing twice is refused and mails nobody again.
      expect((await v(api.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 3 }, maker.headers))).status).toBe(400)
      await quiet()
      expect((await allRows()).filter(emailTo(maker.email, "partner-production-run-completed"))).toHaveLength(1)
      expect((await allRows()).filter(adminFeed(runId))).toHaveLength(4)
      expect(await notices("production_completed")).toHaveLength(1)

      // The stranger was never told anything, and no WhatsApp went out
      // (the run's WhatsApp comes from visual flows, which are not installed here).
      expect((await allRows()).filter((r) => r.receiver_id === stranger.id || r.to === stranger.email)).toEqual([])
      expect(wa).toEqual([])

      // The customer's mails go out once the queue is quiet: one of each, then nothing.
      expect((await flushDesignNotices(getContainer(), { now: new Date(Date.now() + 5 * 60_000) })).failed).toBe(0)
      for (const key of ["design-assigned", "design-production-started", "design-production-completed"]) {
        const mails = (await allRows()).filter(emailTo(customer.email, key))
        expect(mails).toHaveLength(1)
        expect(JSON.stringify(mails[0].data)).toContain(designName)
      }
      expect((await flushDesignNotices(getContainer(), { now: new Date(Date.now() + 10 * 60_000) })).emails).toBe(0)
    })

    it("when a run does not go to plan: decline tells nobody, cancel tells staff and the maker, a staff finish is feed only, a review decision is final and silent", async () => {
      const maker = await makePartner("maker2")
      const tpl = await makeTemplate("cut2")
      const customer = await makeCustomer("plan")
      const unique = Date.now()
      // Created WITH a template: sent to the maker at once.
      const sendRun = async (name: string) => {
        const designId = await makeDesign(name, customer.id)
        const r = await api.post(`/admin/designs/${designId}/production-runs`, { assignments: [{ partner_id: maker.id, quantity: 2, template_names: [tpl] }] }, adminHeaders)
        const runId = r.data.children[0].id as string
        await rows(bellFor(maker.id, "production_run.sent_to_partner", runId), 2)
        return { designId, runId, name }
      }
      const declined = await sendRun(`Declined shawl ${unique}`)
      const cancelled = await sendRun(`Cancelled shawl ${unique}`)
      const finished = await sendRun(`Finished shawl ${unique}`)
      await quiet()

      // Decline: the run waits for a new maker; no row of any kind is written.
      const before = (await allRows()).length
      const dec = await v(api.post(`/partners/production-runs/${declined.runId}/decline`, { reason: "capacity", notes: "Looms are full" }, maker.headers))
      expect(dec.data.production_run.status).toBe("awaiting_reassignment")
      await quiet()
      expect((await allRows()).length).toBe(before)

      // Cancel: one staff row and ONE email to the maker's admin.
      const can = await v(api.post(`/admin/production-runs/${cancelled.runId}/cancel`, { reason: "Buyer changed their mind" }, adminHeaders))
      expect(can.data.production_run.status).toBe("cancelled")
      expect(titles(await rows(adminFeed(cancelled.runId)))).toEqual([`Run cancelled: ${cancelled.name}`])
      expect(await rows(emailTo(maker.email, "partner-production-run-cancelled"))).toHaveLength(1)

      // A staff finish: the staff feed only — the maker is not emailed.
      for (const step of ["accept", "start"]) await api.post(`/partners/production-runs/${finished.runId}/${step}`, {}, maker.headers)
      expect((await v(api.post(`/admin/production-runs/${finished.runId}/finish`, { notes: "Checked at the workshop" }, adminHeaders))).status).toBe(200)
      expect(titles(await rows(adminFeed(finished.runId), 3)).pop()).toBe(`Run finished, review it: ${finished.name}`)
      expect((await v(api.post(`/admin/production-runs/${finished.runId}/finish`, {}, adminHeaders))).status).toBe(400)
      await quiet()
      expect((await allRows()).filter(adminFeed(finished.runId))).toHaveLength(3)
      expect((await allRows()).filter(emailTo(maker.email, "partner-production-run-completed"))).toHaveLength(0)
      // A staff complete does email the maker, once.
      expect((await v(api.post(`/admin/production-runs/${finished.runId}/complete`, { produced_quantity: 2 }, adminHeaders))).status).toBe(200)
      expect(await rows(emailTo(maker.email, "partner-production-run-completed"))).toHaveLength(1)
      await quiet()

      // Review: rejecting tells nobody; the decision is final.
      const quietBefore = (await allRows()).length
      const rej = await v(api.post("/admin/production-runs/approvals", { run_ids: [finished.runId], decision: "reject", reason: "Sample failed" }, adminHeaders))
      expect(rej.data.run_approvals.runs[0].outcome).toBe("rejected")
      const app = await v(api.post("/admin/production-runs/approvals", { run_ids: [finished.runId], decision: "approve" }, adminHeaders))
      expect(app.data.run_approvals.runs[0]).toMatchObject({ outcome: "skipped", reason: "Already rejected." })
      const run = (await api.get(`/admin/production-runs/${finished.runId}`, adminHeaders)).data.production_run
      expect(run.approval_decision).toBe("rejected")
      await quiet()
      expect((await allRows()).length).toBe(quietBefore)
      expect(wa).toEqual([])
    })

    // 🔴 Found by this spec: dispatch queues the customer's "production started"
    // notice and the mail goes out in a batch minutes later. A run CANCELLED in
    // between is still listed in that mail — flushDesignNotices
    // (src/lib/design-notices.ts) never re-reads the run, and cancelling drops
    // no pending notice. Seen: three runs sent, one cancelled, one declined →
    // the mail named all three.
    it.todo("a run cancelled before the customer's batch goes out is left out of the 'production started' email")

    it("a maker order: the maker hears once on the app, push and WhatsApp; one reminder however often the job runs; buyer and seller get their emails", async () => {
      const maker = await makePartner("dropship")
      const storeHeaders = { headers: { "x-publishable-api-key": seller.publishableKey } }
      const on = await v(api.post(`/partners/products/${seller.productId}/dropship`, { supplier_partner_id: maker.id, supplier_pay: { mode: "cut", cut_percent: 15 } }, { headers: seller.headers }))
      expect(on.status).toBe(200)

      const buyerEmail = `dbuyer-${seller.unique}-${Date.now()}@jaalyantra.test`
      const cart = (
        await api.post(
          "/store/carts",
          {
            region_id: seller.regionId,
            email: buyerEmail,
            items: [{ variant_id: seller.variantA.id, quantity: 1 }],
            shipping_address: { first_name: "Quilt", last_name: "Buyer", address_1: "4 Lal Chowk", city: "Srinagar", province: "JK", postal_code: "190002", country_code: "in", phone: "+919000000001" },
          },
          storeHeaders
        )
      ).data.cart
      const options = (await api.get(`/store/shipping-options?cart_id=${cart.id}`, storeHeaders)).data.shipping_options as any[]
      const courier = options.find((o) => o.provider_id === "delhivery_delhivery")
      expect(courier).toBeTruthy()
      await api.post(`/store/carts/${cart.id}/shipping-methods`, { option_id: courier.id }, storeHeaders)
      const pc = (await api.post("/store/payment-collections", { cart_id: cart.id }, storeHeaders)).data.payment_collection
      await markSystemSessionPaidOutOfBand(getContainer(), pc.id)
      const done = await api.post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
      expect(done.data.type).toBe("order")
      const orderId = done.data.order.id as string

      // The maker: one bell + push, one WhatsApp, recorded once on their thread.
      const alerts = await rows(bellFor(maker.id, "dropship.order_placed", orderId), 3)
      // Since #3099 the maker also gets the order by email.
      expect(alerts.map((r) => r.channel).sort()).toEqual(["email", "feed", "push"])
      expect(wa.map((m) => m.to)).toEqual([MAKER_PHONE])
      expect(await outbound()).toEqual([["dropship_order", `${orderId}:${maker.id}`]])
      // The buyer gets the order confirmation; the seller gets the order mail.
      expect(await rows(emailTo(buyerEmail, "order-placed"))).toHaveLength(1)
      expect(await rows(emailTo(seller.partnerEmail, "partner-order-placed"))).toHaveLength(1)
      // The seller is not told they have something to ship.
      expect((await allRows()).filter(bellFor(seller.partnerId, "dropship.order_placed", orderId))).toEqual([])

      // Not accepted after a day: ONE reminder (bell, push, WhatsApp), however often the job runs.
      const later = new Date(Date.now() + 25 * 3600_000)
      await remindMakersOfWaitingOrders(getContainer(), { now: later })
      await remindMakersOfWaitingOrders(getContainer(), { now: later })
      expect((await rows(bellFor(maker.id, "dropship.order_reminder", orderId), 2)).map((r) => r.channel).sort()).toEqual(["feed", "push"])
      expect(wa).toHaveLength(2)
      expect((await outbound()).map(([, ctx]) => ctx).sort()).toEqual([`${orderId}:${maker.id}`, `${orderId}:${maker.id}:reminder`])

      // Accepting tells nobody; booking the label tells the buyer, once.
      const before = (await allRows()).length
      expect((await v(api.post(`/partners/dropship-shipments/${orderId}/accept`, {}, maker.headers))).data.shipment.status).toBe("accepted")
      await quiet()
      expect((await allRows()).length).toBe(before)
      const label = await v(
        api.post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "delhivery", weight_grams: 900, dimensions_cm: { length: 40, width: 30, height: 5 } }, maker.headers)
      )
      expect(label.status).toBe(200)
      expect(await rows(emailTo(buyerEmail, "order-dropship-preparing"))).toHaveLength(1)
      expect(wa).toHaveLength(2)
    })
  })
})
