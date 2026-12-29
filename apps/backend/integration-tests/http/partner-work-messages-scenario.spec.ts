/**
 * A producer writes to, or reminds, the maker on work they share, and the maker
 * answers (founder 2026-12-29), through the real routes, each effect read back
 * as a row:
 *
 *   1. The story: request → job → stock order. Message, reminder, answer; the
 *      bell, the push twin, WhatsApp, the job's timeline, what staff see, and
 *      the same through the partner assistant's tools.
 *   2. The attacks: other partners' work, a finished job, double taps (one after
 *      the other and at the same moment), the daily limit, script and contact
 *      details in the text, a closed WhatsApp window, a paused job.
 *
 * Stand-ins: WhatsApp records instead of sending; PayU verification is injected.
 * Push has no APNs/FCM credentials in tests, so a registered phone reads as
 * "failed", which is the honest answer.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-work-messages-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { JYT_LINK_MODULE } from "../../src/modules/jyt_link"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { SOCIAL_PROVIDER_MODULE } from "../../src/modules/social-provider"
import { withReminderPause } from "../../src/workflows/production-runs/lib/reminder-pause"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"

jest.setTimeout(240 * 1000)

const PASSWORD = "supersecret"
const URL = "/partners/work-messages"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("producer ↔ maker messages about their work", () => {
    let wa: Array<{ type: string; to: string; payload: any; language?: string; components?: any[] }> = []
    /** What Meta answers a template send with, instead of taking it. */
    let refuseTemplate: string | null = null
    let restoreWa: () => void = () => undefined
    let phoneSeq = 0
    let admin: any
    let producer: any
    let maker: any
    let maker2: any
    let outsider: any
    let designId: string
    let request: any
    let openRequest: any
    let runId: string
    let parentRunId: string

    const svc = (key: string): any => getContainer().resolve(key)
    const attempt = (p: Promise<any>) => p.catch((e: any) => e.response)

    const partner = async (tag: string) => {
      const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const email = `wmsg-${unique}@jyt.test`
      const phone = `9190000${String(++phoneSeq).padStart(5, "0")}`
      await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      const res = await api.post(
        "/partners",
        { name: `Studio ${tag}`, handle: `wmsg-${unique}`, admin: { email, first_name: "Meera", last_name: tag } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const id = res.data.partner.id as string
      await svc(PARTNER_MODULE).updatePartners({ id, status: "active", whatsapp_number: phone, whatsapp_verified: true })
      const conversation = await svc(MESSAGING_MODULE).createMessagingConversations({
        partner_id: id,
        phone_number: phone,
        title: `Studio ${tag}`,
        status: "active",
      })
      const l2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      return { id, phone, name: `Studio ${tag}`, conversation_id: conversation.id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    const send = (who: any, body: Record<string, unknown>) => attempt(api.post(URL, body, who.headers))
    const reply = (who: any, id: string, body: Record<string, unknown>) => attempt(api.post(`${URL}/${id}/reply`, body, who.headers))
    const read = (who: any, about_type: string, about_id: string, more = "") =>
      attempt(api.get(`${URL}?about_type=${about_type}&about_id=${about_id}${more}`, who.headers))
    const job = (id = runId) => ({ about_type: "production_run", about_id: id })
    const saved = (filters: Record<string, unknown>) => svc(MESSAGING_MODULE).listPartnerWorkMessages(filters, { take: 500 })
    /** A run of the producer's own design with this maker, as a sent estimate job leaves it. */
    const freshJob = async (extra: Record<string, unknown> = {}) => {
      const run = await svc(PRODUCTION_RUNS_MODULE).createProductionRuns({
        design_id: designId,
        partner_id: maker.id,
        parent_run_id: parentRunId,
        quantity: 6,
        snapshot: {},
        captured_at: new Date(),
        status: "in_progress",
        ...extra,
      })
      return run.id as string
    }

    beforeAll(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      await ensureHouseStoreRegion(getContainer())
      producer = await partner("Producer")
      maker = await partner("Maker")
      maker2 = await partner("Second")
      outsider = await partner("Outsider")
      // A job's pieces travel between the two workshops.
      for (const p of [producer, maker, maker2]) {
        const loc = await svc(Modules.STOCK_LOCATION).createStockLocations({ name: `Workshop ${p.id.slice(-6)}` })
        await svc(ContainerRegistrationKeys.LINK).create([
          { [PARTNER_MODULE]: { partner_id: p.id }, [Modules.STOCK_LOCATION]: { stock_location_id: loc.id } },
        ])
      }
      const plans = svc(PARTNER_PLAN_MODULE)
      for (const p of [producer, outsider]) {
        const plan = await plans.createPartnerPlans({
          name: `Producer ${p.id}`,
          slug: `producer-${p.id.toLowerCase()}`,
          price: 2000,
          currency_code: "inr",
          features: { producer: true },
        })
        await plans.createPartnerSubscriptions({ partner_id: p.id, plan_id: plan.id, status: "active", current_period_start: new Date() })
      }
      for (const m of [maker, maker2]) {
        await createCapabilityRateWorkflow(getContainer()).run({
          input: {
            partner_id: m.id,
            technique: "stitching",
            unit: "piece",
            price_low: 800,
            price_high: 1000,
            setup_fee: 0,
            lead_days: 10,
            source: "partner_quoted",
            status: "confirmed",
          } as any,
        })
      }
      const design = async (name: string) =>
        (await api.post("/partners/designs", { name, description: "x", design_type: "Original", priority: "High" }, producer.headers)).data.design.id as string
      const ask = async (id: string) =>
        (
          await api.post(
            `/partners/designs/${id}/estimate-requests`,
            { maker_ids: [maker.id, maker2.id], facets: { technique: "stitching", quantity: 6 } },
            producer.headers
          )
        ).data.estimate_request
      openRequest = await ask(await design("Khadi <b>stole</b>"))

      // The other design: priced, accepted and paid, so the maker has the job.
      designId = await design("Matka <b>top</b>")
      request = await ask(designId)
      await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
      const [chosen] = await svc(DESIGN_INQUIRY_MODULE).listDesignInquiryResponses({ inquiry_id: request.id, partner_id: maker.id })
      const took = await attempt(
        api.post(
          `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
          { response_id: chosen.id, payment_mode: "full" },
          producer.headers
        )
      )
      expect([took.status, took.data?.message]).toEqual([201, undefined])
      const bills = svc(ORDER_INVENTORY_MODULE)
      const [pending] = await bills.listPurchaseBillPayments({ bill_id: took.data.bill.id, status: "pending" })
      await processPayuLinkWebhook(
        getContainer(),
        { status: "success", udf1: `pbill:${pending.id}`, txnid: `T-${pending.id}` },
        { verifyTransaction: (async (_t: string, _m?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })) as any }
      )
      const [line] = await bills.listPurchaseBillJobs({ bill_id: took.data.bill.id })
      runId = line.production_run_id
      const run = await svc(PRODUCTION_RUNS_MODULE).retrieveProductionRun(runId)
      expect(run.partner_id).toBe(maker.id)
      parentRunId = run.parent_run_id
    })

    beforeEach(() => {
      const sp = svc(SOCIAL_PROVIDER_MODULE)
      const whatsapp = sp.getWhatsApp(getContainer())
      const names = ["sendTextMessage", "sendInteractiveMessage", "sendTemplateMessage"] as const
      const originals = Object.fromEntries(names.map((n) => [n, whatsapp[n].bind(whatsapp)]))
      for (const n of names) {
        whatsapp[n] = async (to: string, payload: any, language?: string, components?: any[]) => {
          if (n === "sendTemplateMessage" && refuseTemplate) throw new Error(refuseTemplate)
          wa.push({ type: n, to, payload, language, components })
          return { messages: [{ id: `wamid.mock_${Date.now()}_${wa.length}` }] }
        }
      }
      const getters = { r: sp.getWhatsAppForRecipient, p: sp.getWhatsAppForPlatform }
      sp.getWhatsAppForRecipient = async () => whatsapp
      sp.getWhatsAppForPlatform = async () => whatsapp
      restoreWa = () => {
        Object.assign(whatsapp, originals)
        sp.getWhatsAppForRecipient = getters.r
        sp.getWhatsAppForPlatform = getters.p
      }
      wa = []
      refuseTemplate = null
    })
    afterEach(() => restoreWa())

    it("an estimate request: one named maker is reminded, until they answer", async () => {
      const about = { about_type: "design_inquiry", about_id: openRequest.id }
      const which = await send(producer, { ...about, kind: "reminder", text: "Could you send a price?" })
      expect(which.status).toBe(400)
      expect(which.data.message).toContain("maker_id")

      const r = await send(producer, { ...about, maker_id: maker.id, kind: "reminder", text: "Could you send a price?" })
      expect(r.status).toBe(201)
      expect(r.data.message).toMatchObject({ kind: "reminder", text: "Could you send a price?", mine: true, from: { name: "Studio Producer" } })
      // The other maker asked sees nothing of it, and has nothing to answer.
      expect((await read(maker2, "design_inquiry", openRequest.id)).data.messages).toEqual([])
      expect((await reply(maker2, r.data.message.id, { text: "Yes" })).status).toBe(404)
      const mine = (await read(maker, "design_inquiry", openRequest.id)).data
      expect(mine).toMatchObject({ role: "maker", other: { name: "Studio Producer" }, about: { label: "Khadi stole" } })
      expect(mine.messages).toHaveLength(1)
      expect(mine.messages[0]).toMatchObject({ mine: false, can_reply: true, delivery: null })

      await api.post(`/partners/inquiries/${openRequest.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
      const late = await send(producer, { ...about, maker_id: maker.id, kind: "reminder", text: "Any news?" })
      expect(late.status).toBe(400)
      expect(late.data.message).toContain("already answered")
      expect((await read(producer, "design_inquiry", openRequest.id, `&maker_id=${maker.id}`)).data).toMatchObject({
        can_message: { allowed: true },
        can_remind: { allowed: false },
      })
    })

    it("a job: message, reminder and answer reach the right side, with a record both and staff can read", async () => {
      // No phone, and the WhatsApp window is closed: the approved template goes.
      const first = await send(producer, { ...job(), text: "<script>steal()</script>Use the <b>blue</b> thread please" })
      expect(first.status).toBe(201)
      expect(first.data.message.text).toBe("Use the blue thread please")
      expect(first.data.delivery).toMatchObject({ in_app: "sent", phone: "no_phone", whatsapp: "sent" })
      expect(JSON.stringify(first.data)).not.toMatch(/delivered/i)
      expect(wa).toHaveLength(1)
      expect(wa[0]).toMatchObject({ type: "sendTemplateMessage", to: maker.phone, payload: "jyt_partner_work_message_v1", language: "hi" })
      expect(wa[0].components).toEqual([
        { type: "body", parameters: ["Meera", "Studio Producer", "Matka top", "Use the blue thread please"].map((text) => ({ type: "text", text })) },
        { type: "button", sub_type: "url", index: 0, parameters: [{ type: "text", text: `production-runs/${runId}` }] },
      ])
      wa = []

      const messageId = first.data.message.id
      const rows = (await svc(Modules.NOTIFICATION).listNotifications({ receiver_id: maker.id, trigger_type: "work_message.message" }, { take: 20 })) as any[]
      expect(rows.map((n) => n.channel).sort()).toEqual(["feed", "push"])
      expect(rows[0].data).toMatchObject({
        title: "Studio Producer sent a message: Matka top",
        description: "Use the blue thread please",
        url: `/production-runs/${runId}`,
        production_run_id: runId,
        work_message_id: messageId,
        reply_path: `${URL}/${messageId}/reply`,
      })
      expect(JSON.stringify(rows)).not.toMatch(/steal|<script/)

      // They wrote to JYT on WhatsApp today and have a phone: both are tried.
      // The id of the producer's own run stands for the maker's.
      await svc(MESSAGING_MODULE).createMessagingMessages({ conversation_id: maker.conversation_id, direction: "inbound", content: "hi", message_type: "text", status: "read" })
      await api.post("/partners/device-tokens", { token: `test-token-${maker.id}`, platform: "ios" }, maker.headers)
      const reminder = await send(producer, { ...job(parentRunId), kind: "reminder", text: "Has the work started?" })
      expect(reminder.status).toBe(201)
      expect(reminder.data.delivery).toMatchObject({ whatsapp: "sent", phone: "failed" })
      expect(wa).toHaveLength(1)
      expect(wa[0]).toMatchObject({ type: "sendTextMessage", to: maker.phone })
      for (const part of ["Studio Producer", "Matka top", "Has the work started?", `/production-runs/${runId}`]) expect(wa[0].payload).toContain(part)
      expect((await saved({ id: reminder.data.message.id }))[0].about_id).toBe(runId)

      // The answer goes to the producer, whose link opens the producer's own page.
      const answer = await reply(maker, reminder.data.message.id, { text: "कल शुरू होगा" })
      expect(answer.status).toBe(201)
      expect(answer.data.message).toMatchObject({ kind: "reply", reply_to_id: reminder.data.message.id, text: "कल शुरू होगा" })
      const heard = (await svc(Modules.NOTIFICATION).listNotifications({ receiver_id: producer.id, trigger_type: "work_message.reply" }, { take: 20 })) as any[]
      expect(heard.map((n) => n.channel).sort()).toEqual(["feed", "push"])
      expect(heard[0].data).toMatchObject({ title: "Studio Maker answered: Matka top", description: "कल शुरू होगा", url: `/production-runs/${parentRunId}` })
      expect(heard[0].data.production_run_id).toBeUndefined()

      const thread = (await read(producer, "production_run", parentRunId)).data
      expect(thread).toMatchObject({
        role: "producer",
        about: { id: runId, label: "Matka top" },
        other: { id: maker.id },
        can_message: { allowed: true },
        can_remind: { allowed: false },
        left_today: { messages: 4, reminders: 0 },
      })
      expect(thread.messages.map((m: any) => [m.kind, m.mine])).toEqual([["message", true], ["reminder", true], ["reply", false]])

      // Staff: the job's timeline and the staff list. A producer's reminder is
      // never counted as one of JYT's own.
      const timeline = (await api.get(`/admin/production-runs/${runId}/activities`, admin)).data.activities as any[]
      const kinds = timeline.filter((a) => a.payload?.work_message_id).map((a) => [a.activity_type, a.kind])
      expect(kinds.sort()).toEqual([["note", "maker_reply"], ["note", "producer_message"], ["note", "producer_reminder"]])
      const staff = (await api.get(`/admin/work-messages?about_type=production_run&about_id=${runId}`, admin)).data
      expect(staff.count).toBe(3)
      expect(staff.messages[0]).toMatchObject({ from: { name: "Studio Producer" }, to: { name: "Studio Maker" }, about_label: "Matka top" })
      expect((await attempt(api.get(`/admin/work-messages?about_type=production_run&about_id=${runId}`, producer.headers))).status).toBe(401)
    })

    it("a stock order: open to the two on it, and not before the maker has been given it", async () => {
      const order = (status: string, tag: string) =>
        svc(JYT_LINK_MODULE).createLinkMakerOrders({
          partner_id: producer.id,
          instance_audience: "test",
          reference_id: `restock-${tag}-${Date.now()}`,
          maker_partner_id: maker.id,
          status,
          purpose: tag === "buyer" ? "buyer_order" : "stock",
          ship_to: {},
          lines: [{ title: "Kantha quilt", quantity: 4 }],
          maker_pay: 6000,
          courier_estimate: 0,
          held_amount: 0,
        })
      const open = await order("accepted", "open")
      const sent = await send(producer, { about_type: "maker_order", about_id: open.id, kind: "reminder", text: "When will these ship?" })
      expect(sent.status).toBe(201)
      expect((await read(maker, "maker_order", open.id)).data.about.label).toContain("Kantha quilt × 4")
      expect((await reply(maker, sent.data.message.id, { text: "On Monday" })).status).toBe(201)
      expect((await send(outsider, { about_type: "maker_order", about_id: open.id, text: "Hi" })).status).toBe(404)

      const waiting = await order("awaiting_funds", "waiting")
      const early = await send(producer, { about_type: "maker_order", about_id: waiting.id, text: "Hi" })
      expect(early.status).toBe(400)
      expect(early.data.message).toContain("has not been given this order")
      expect((await read(maker, "maker_order", waiting.id)).status).toBe(404)
      const buyer = await order("accepted", "buyer")
      expect((await send(producer, { about_type: "maker_order", about_id: buyer.id, text: "Hi" })).status).toBe(404)
      const arrived = await order("delivered", "arrived")
      expect((await send(producer, { about_type: "maker_order", about_id: arrived.id, text: "Hi" })).status).toBe(400)
    })

    it("the assistant: not without a yes, then sent, and the limit is told in words", async () => {
      const id = await freshJob()
      const call = async (name: string, args: Record<string, unknown>) => {
        const out = await api.post(
          "/partners/mcp",
          { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
          { headers: { ...producer.headers.headers, accept: "application/json, text/event-stream" } }
        )
        return JSON.parse(out.data.result.content[0].text)
      }
      const args = { ...job(id), kind: "reminder", text: "Is it on track?" }
      await call("message_maker", args)
      expect(await saved({ about_id: id })).toHaveLength(0)
      const ok = await call("message_maker", { ...args, confirm: true })
      expect(ok.ok).toBe(true)
      expect(await saved({ about_id: id })).toHaveLength(1)
      const seen = await call("list_work_messages", job(id))
      expect(seen.data.messages).toHaveLength(1)
      const again = await call("message_maker", { ...args, text: "Any news today?", confirm: true })
      expect(again.ok).toBe(false)
      expect(JSON.stringify(again)).toContain("already reminded")
    })

    it("nobody reaches a partner they share no work with", async () => {
      const one = (await send(producer, { ...job(), text: "Is the fabric cut?" })).data.message
      for (const who of [outsider, maker2]) {
        expect((await send(who, { ...job(), text: "Hi" })).status).toBe(404)
        expect((await send(who, { ...job(parentRunId), text: "Hi" })).status).toBe(404)
        expect((await read(who, "production_run", runId)).status).toBe(404)
        expect((await reply(who, one.id, { text: "Hi" })).status).toBe(404)
      }
      expect((await send(outsider, { about_type: "design_inquiry", about_id: request.id, maker_id: maker.id, text: "Hi" })).status).toBe(404)
      // A maker who is not on this job, though they were asked on the request.
      expect((await send(producer, { ...job(), maker_id: maker2.id, text: "Hi" })).status).toBe(404)
      expect((await send(producer, { ...job("prod_run_nope"), text: "Hi" })).status).toBe(404)
      // The producer cannot answer their own message; the maker cannot write first.
      expect((await reply(producer, one.id, { text: "Hi" })).status).toBe(404)
      expect((await send(maker, { ...job(), text: "Hi" })).status).toBe(400)
      expect((await attempt(api.post(URL, { ...job(), text: "Hi" }))).status).toBe(401)
      // No recipient can be named from outside.
      expect((await send(producer, { ...job(), text: "Hi", to_partner_id: outsider.id })).status).toBe(400)
      expect(await saved({ to_partner_id: outsider.id })).toHaveLength(0)
      expect(await saved({ about_id: runId })).toHaveLength(1)
    })

    it("an ended, unsent or paused job", async () => {
      for (const [status, words] of [
        ["completed", "finished"],
        ["cancelled", "cancelled"],
        ["approved", "not been sent"],
      ]) {
        const id = await freshJob({ status })
        const r = await send(producer, { ...job(id), text: "Hi there" })
        expect([status, r.status]).toEqual([status, 400])
        expect(r.data.message).toContain(words)
        expect(await saved({ about_id: id })).toHaveLength(0)
      }
      const paused = await freshJob({ metadata: withReminderPause(null, { paused_at: new Date().toISOString(), by: "staff", reason: "Family leave" }) })
      expect((await send(producer, { ...job(paused), kind: "reminder", text: "Any news?" })).status).toBe(400)
      expect((await send(producer, { ...job(paused), text: "Get well soon" })).status).toBe(201)

      // A message from before the end can still be answered.
      const ended = await freshJob()
      const last = await send(producer, { ...job(ended), text: "How many are ready?" })
      await svc(PRODUCTION_RUNS_MODULE).updateProductionRuns({ id: ended, status: "completed" })
      expect((await reply(maker, last.data.message.id, { text: "All six" })).status).toBe(201)
    })

    it("a double tap is one message, one after the other and at the same moment", async () => {
      const id = await freshJob()
      const body = { ...job(id), text: "Is the fabric cut?" }
      const a = await send(producer, body)
      const b = await send(producer, body)
      expect([a.status, b.status]).toEqual([201, 200])
      expect(b.data).toMatchObject({ already_sent: true, message: { id: a.data.message.id } })

      const other = await freshJob()
      const taps = await Promise.all(Array.from({ length: 6 }, () => send(producer, { ...job(other), text: "Ready?", request_key: "tap-00000001" })))
      expect(taps.filter((t) => t.status === 201)).toHaveLength(1)
      expect(taps.filter((t) => t.status === 200)).toHaveLength(5)
      expect(await saved({ about_id: other })).toHaveLength(1)
      const bells = (await svc(Modules.NOTIFICATION).listNotifications({ receiver_id: maker.id, resource_id: other, channel: "feed" }, { take: 20 })) as any[]
      expect(bells).toHaveLength(1)
    })

    it("the daily limit holds, one by one and all at once, and leaves the maker's answers alone", async () => {
      const id = await freshJob()
      const taps = await Promise.all(Array.from({ length: 9 }, (_, i) => send(producer, { ...job(id), text: `Question number ${i}` })))
      expect(taps.filter((t) => t.status === 201)).toHaveLength(5)
      const refused = taps.filter((t) => t.status === 400)
      expect(refused).toHaveLength(4)
      expect(refused[0].data.message).toContain("Try again tomorrow")
      expect(await saved({ about_id: id })).toHaveLength(5)
      // A reminder has its own limit of one, whatever its words.
      expect((await send(producer, { ...job(id), kind: "reminder", text: "First" })).status).toBe(201)
      expect((await send(producer, { ...job(id), kind: "reminder", text: "Second" })).status).toBe(400)
      expect((await reply(maker, taps.find((t) => t.status === 201)!.data.message.id, { text: "Two are done" })).status).toBe(201)
      expect((await read(producer, "production_run", id)).data).toMatchObject({ can_message: { allowed: false }, left_today: { messages: 0, reminders: 0 } })
      // Yesterday's do not count.
      const pg: any = getContainer().resolve("__pg_connection__")
      await pg.raw(`update partner_work_message set created_at = now() - interval '25 hours' where about_id = ?`, [id])
      expect((await send(producer, { ...job(id), text: "A new day" })).status).toBe(201)
    })

    it("outside the WhatsApp window: one line, the maker's language, one per tap, and never claimed when Meta refuses", async () => {
      const id = await freshJob()
      await svc(MESSAGING_MODULE).updateMessagingConversations({ id: maker.conversation_id, metadata: { language: "en" } })
      // Whatever they wrote to JYT was more than a day ago.
      const pg: any = getContainer().resolve("__pg_connection__")
      await pg.raw(`update messaging_message set created_at = now() - interval '25 hours' where conversation_id = ? and direction = 'inbound'`, [maker.conversation_id])
      const body = { ...job(id), text: "Two things:\n\n1. Use blue.\n2. Photo please?", request_key: "tap-wa-000001" }
      const first = await send(producer, body)
      expect(first.data.delivery.whatsapp).toBe("sent")
      expect(first.data.message.text).toContain("\n")
      expect((await send(producer, body)).status).toBe(200)
      expect(wa).toHaveLength(1)
      expect(wa[0]).toMatchObject({ payload: "jyt_partner_work_message_v1", language: "en" })
      expect(wa[0].components![0].parameters[3].text).toBe("Two things: 1. Use blue. 2. Photo please?")

      // Not approved yet: the app still has it, and the sender is told the truth.
      refuseTemplate = 'WhatsApp API error: 404 - {"error":{"message":"(#132001) Template name does not exist in the translation","code":132001}}'
      const pending = await send(producer, { ...job(id), text: "Any update today?" })
      expect(pending.status).toBe(201)
      expect(pending.data.delivery).toMatchObject({ in_app: "sent", whatsapp: "template_not_ready" })
      expect(pending.data.delivery.summary).toContain("Not sent on WhatsApp")
      expect(pending.data.delivery.summary).not.toContain("Sent on WhatsApp")
      const thread = await svc(MESSAGING_MODULE).listMessagingMessages({ context_type: "work_message", context_id: pending.data.message.id })
      expect(thread).toEqual([])
      refuseTemplate = 'WhatsApp API error: 400 - {"error":{"message":"Undeliverable","code":131026}}'
      expect((await send(producer, { ...job(id), text: "Hello again" })).data.delivery.whatsapp).toBe("failed")

      // The template speaks to a maker: an answer to the producer never uses it.
      refuseTemplate = null
      wa = []
      const answer = await reply(maker, first.data.message.id, { text: "Yes, tomorrow" })
      expect(answer.data.delivery.whatsapp).toBe("window_closed")
      expect(wa).toEqual([])
    })

    it("text that may not go is refused and nothing is saved", async () => {
      const id = await freshJob()
      for (const text of [
        "Call me on 90000 00001",
        "कॉल ९००००००००१",
        "Pay at https://pay.example.com/x",
        "Pay to maker@okbank",
        "<script>x</script>",
        "   ",
        "a".repeat(501),
      ]) {
        const r = await send(producer, { ...job(id), text })
        expect([text.slice(0, 30), r.status]).toEqual([text.slice(0, 30), 400])
      }
      expect((await send(producer, { ...job(id), kind: "reply", text: "Hi" })).status).toBe(400)
      expect((await send(producer, { about_type: "order", about_id: id, text: "Hi" })).status).toBe(400)
      expect(await saved({ about_id: id })).toHaveLength(0)
      // An answer has the same rules.
      const ok = await send(producer, { ...job(id), text: "All fine?" })
      expect((await reply(maker, ok.data.message.id, { text: "Call 9000000001" })).status).toBe(400)
    })
  })
})
